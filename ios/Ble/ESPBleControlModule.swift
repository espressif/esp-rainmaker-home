/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import Foundation
import React
import ESPProvision
import CoreBluetooth

/// BLE control session for a provisioned node. Scans by BLE name, opens a GATT link
/// with Security 2, and sends protocomm data to handler endpoints.
/// Discovery and presence live in `ESPBleDiscoveryModule`.
///
/// All state is used on the main queue: React calls this module there, and every
/// library or CoreBluetooth callback hops onto it before it touches state.
@objc(ESPBleControlModule)
class ESPBleControlModule: NSObject, ESPDeviceConnectionDelegate {

  private struct BleNodeSession {
    let advertisedBleName: String
    let device: ESPDevice
    let bleDelegate: BlePeripheralDelegateProxy
  }

  private struct PendingConnect {
    let nodeId: String
    let advertisedBleName: String
    let resolve: RCTPromiseResolveBlock
    let reject: RCTPromiseRejectBlock
    /// Set once the scan finds the peripheral.
    var device: ESPDevice?
    /// Ends the connect with CONNECT_TIMEOUT while it is still pending.
    var timeout: DispatchWorkItem?
  }

  private static let setParamsEndpoint = "set_params"
  /// Same as Android `CONNECT_TIMEOUT_MS` (15 s): scan, GATT link and Security 2 session.
  private static let connectTimeoutSeconds: TimeInterval = 15
  /// Same as Android `REQUEST_TIMEOUT_MS` (10 s): one write, or one chunk of a read.
  private static let requestTimeoutSeconds: TimeInterval = 10

  @objc var methodQueue: DispatchQueue {
    return DispatchQueue.main
  }

  @objc static func requiresMainQueueSetup() -> Bool {
    return false
  }

  private var sessionsByNodeId: [String: BleNodeSession] = [:]
  /// Reject block of the sendData / getData waiting for the device, per node.
  private var pendingOpRejectByNodeId: [String: RCTPromiseRejectBlock] = [:]
  private var pendingConnect: PendingConnect?

  // MARK: - Bridge methods

  /// Takes the open provisioning GATT session for `deviceName` and stores it for
  /// `nodeId`, so `getData` / `sendData` can run without a second connect.
  @objc(getSession:deviceName:resolve:reject:)
  func getSession(
    nodeId: String,
    deviceName: String,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    if let session = sessionsByNodeId[nodeId], session.device.isSessionEstablished() {
      resolve(nil)
      return
    }
    if sessionsByNodeId[nodeId] != nil {
      endSession(nodeId: nodeId)
    }
    guard let prov = ESPProvModule.current else {
      reject("DEVICE_NOT_FOUND", "Provisioning module is unavailable", nil)
      return
    }
    let trimmedName = deviceName.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedName.isEmpty else {
      reject("INVALID_BLE_NAME", "BLE device name is required", nil)
      return
    }
    guard let device = prov.releaseBleDeviceForControl(named: trimmedName) else {
      reject(
        "DEVICE_NOT_FOUND",
        "No established provisioning session for \(trimmedName)",
        nil
      )
      return
    }
    registerAdoptedSession(nodeId: nodeId, advertisedBleName: trimmedName, device: device)
    resolve(nil)
  }

  private func registerAdoptedSession(
    nodeId: String,
    advertisedBleName: String,
    device: ESPDevice
  ) {
    let bleDelegate = BlePeripheralDelegateProxy(module: self, nodeId: nodeId, device: device)
    device.bleDelegate = bleDelegate
    sessionsByNodeId[nodeId] = BleNodeSession(
      advertisedBleName: advertisedBleName,
      device: device,
      bleDelegate: bleDelegate
    )
    ESPBleDiscoveryModule.onConnected(advertisedBleName: advertisedBleName)
  }

  @objc(isConnected:resolve:reject:)
  func isConnected(
    nodeId: String,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let (_, session) = resolveSessionKey(nodeId) else {
      resolve(false)
      return
    }
    resolve(session.device.isSessionEstablished())
  }

  /// Closes the node's session and aborts its pending work: a connect, write or
  /// read for this node is rejected with ABORTED.
  @objc(disconnect:resolve:reject:)
  func disconnect(
    nodeId: String,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let canonicalId = resolveSessionKey(nodeId)?.nodeId ?? nodeId
    if pendingConnect?.nodeId == canonicalId {
      finishPendingConnect(code: "ABORTED", message: "BLE control connect aborted")
    }
    failRequest(nodeId: canonicalId, code: "ABORTED", message: "BLE control operation aborted")
    endSession(nodeId: canonicalId)
    resolve(nil)
  }

  /// Scan-by-name via `searchESPDevices`, then GATT + Sec2 via `connectBleForLocalControl`.
  /// - Parameter username: Security 2 username, from the JS adaptor. Required.
  @objc(connect:advertisedBleName:pop:username:resolve:reject:)
  func connect(
    nodeId: String,
    advertisedBleName: String,
    pop: String?,
    username: String?,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    if let session = sessionsByNodeId[nodeId], session.device.isSessionEstablished() {
      resolve(["status": "success"])
      return
    }

    if pendingConnect != nil {
      reject("CONNECT_IN_PROGRESS", "Another BLE control connect is in progress", nil)
      return
    }

    let trimmedBleName = advertisedBleName.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedBleName.isEmpty else {
      reject("INVALID_BLE_NAME", "BLE device name is required", nil)
      return
    }

    let trimmedUsername = username?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard !trimmedUsername.isEmpty else {
      reject("INVALID_DATA", "BLE control username is required", nil)
      return
    }
    let resolvedPop = pop?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

    ESPBleDiscoveryModule.pauseForControlConnect()
    // Drop a leftover ESPProvision scan so its timer cannot complete this
    // connect as `espDeviceNotFound` (shared singleton with ESPProvModule).
    ESPProvisionManager.shared.stopESPDevicesSearch()

    // Set before the scan starts, so a second connect or a disconnect finds it.
    let timeout = DispatchWorkItem { [weak self] in
      guard let self = self, self.pendingConnect?.nodeId == nodeId else { return }
      self.finishPendingConnect(code: "CONNECT_TIMEOUT", message: "BLE control connect timed out")
    }
    pendingConnect = PendingConnect(
      nodeId: nodeId,
      advertisedBleName: trimmedBleName,
      resolve: resolve,
      reject: reject,
      device: nil,
      timeout: timeout
    )
    DispatchQueue.main.asyncAfter(
      deadline: .now() + ESPBleControlModule.connectTimeoutSeconds,
      execute: timeout
    )

    scanForDevice(advertisedBleName: trimmedBleName) { [weak self] device, error in
      guard let self = self, self.pendingConnect?.nodeId == nodeId else {
        device?.disconnect()
        return
      }
      if let error = error {
        self.finishPendingConnect(code: error, message: "BLE scan failed for \(trimmedBleName)")
        return
      }
      guard let device = device else {
        self.finishPendingConnect(code: "DEVICE_NOT_FOUND", message: "BLE device not found: \(trimmedBleName)")
        return
      }
      self.openSession(
        nodeId: nodeId,
        advertisedBleName: trimmedBleName,
        device: device,
        pop: resolvedPop,
        username: trimmedUsername
      )
    }
  }

  /// Sends params to the node.
  /// - Parameter payload: The params as JSON text, sent as it is.
  /// - Parameter options: Reserved; nothing is read from it yet.
  /// Resolves when the device has taken the write. The reply is not inspected.
  @objc(sendData:payload:options:resolve:reject:)
  func sendData(
    nodeId: String,
    payload: String,
    options: NSDictionary?,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let resolved = usableSession(sessionKey: nodeId, reject: reject) else { return }
    let canonicalId = resolved.nodeId
    pendingOpRejectByNodeId[canonicalId] = reject
    send(Data(payload.utf8), to: ESPBleControlModule.setParamsEndpoint, nodeId: canonicalId, session: resolved.session) { [weak self] _ in
      self?.pendingOpRejectByNodeId.removeValue(forKey: canonicalId)
      resolve(nil)
    }
  }

  /// Reads a whole document from the node, asking for it piece by piece.
  /// - Parameter payload: `{ type }`, where type is `params` or `config`.
  /// - Parameter options: `{ signed }`; when true the device returns the
  ///   signed form, used to report the node to the cloud. Absent means false.
  /// Resolves with the document's JSON text exactly as the device sent it,
  /// `""` when the device has none.
  @objc(getData:payload:options:resolve:reject:)
  func getData(
    nodeId: String,
    payload: NSDictionary,
    options: NSDictionary?,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let dataType = payload["type"] as? String ?? ""
    let signed = options?["signed"] as? Bool ?? false
    guard let type = BleControlDataType(name: dataType) else {
      reject("INVALID_DATA", "Unknown BLE control data type: \(dataType)", nil)
      return
    }
    guard let resolved = usableSession(sessionKey: nodeId, reject: reject) else { return }
    let canonicalId = resolved.nodeId
    pendingOpRejectByNodeId[canonicalId] = reject
    let reader = BleControlDocumentReader(
      dataType: type,
      timestampSeconds: signed ? Int64(Date().timeIntervalSince1970) : nil
    )
    readNextChunk(reader, type: type, session: resolved.session, nodeId: canonicalId, resolve: resolve, reject: reject)
  }

  // MARK: - Connect

  /// Finds the device advertising exactly `advertisedBleName`. The completion runs on the main queue
  /// with the device, or with the error code when the scan failed or found no such device.
  private func scanForDevice(
    advertisedBleName: String,
    completion: @escaping (ESPDevice?, String?) -> Void
  ) {
    ESPProvisionManager.shared.searchESPDevices(
      devicePrefix: advertisedBleName,
      transport: .ble,
      security: .secure2
    ) { devices, error in
      DispatchQueue.main.async {
        if let error = error {
          if case .espDeviceNotFound = error {
            completion(nil, "DEVICE_NOT_FOUND")
          } else {
            completion(nil, "SCAN_FAILED")
          }
          return
        }
        // The scan matches by prefix: pick the exact name, not the first prefix match.
        completion(devices?.first { $0.name == advertisedBleName }, nil)
      }
    }
  }

  /// Opens the GATT link and the Security 2 session to a device found by the scan.
  private func openSession(
    nodeId: String,
    advertisedBleName: String,
    device: ESPDevice,
    pop: String,
    username: String
  ) {
    device.security = .secure2
    device.username = username
    // Empty when there is no PoP: the library does not ask the delegate then.
    device.proofOfPossession = pop
    device.delegate = self

    let bleDelegate = BlePeripheralDelegateProxy(module: self, nodeId: nodeId, device: device)
    device.bleDelegate = bleDelegate
    pendingConnect?.device = device

    device.connectBleForLocalControl(delegate: self) { [weak self] status in
      DispatchQueue.main.async {
        // The connect was aborted or timed out, or a newer one replaced it.
        guard let self = self, self.pendingConnect?.device === device else {
          device.disconnect()
          return
        }
        switch status {
        case .connected:
          self.endSession(nodeId: nodeId)
          self.sessionsByNodeId[nodeId] = BleNodeSession(
            advertisedBleName: advertisedBleName,
            device: device,
            bleDelegate: bleDelegate
          )
          ESPBleDiscoveryModule.onConnected(advertisedBleName: advertisedBleName)
          self.finishPendingConnect(code: nil)
        case .failedToConnect(let sessionError):
          self.finishPendingConnect(
            code: Self.errorCode(forSessionError: sessionError),
            message: sessionError.description
          )
        case .disconnected:
          self.finishPendingConnect(
            code: "CONNECT_FAILED",
            message: "Failed to establish BLE control session"
          )
        }
      }
    }
  }

  /// Ends the pending connect. A non-nil code rejects it and closes the half-open link;
  /// nil resolves it. Either way discovery is told to resume.
  private func finishPendingConnect(code: String?, message: String? = nil) {
    guard let pending = pendingConnect else { return }
    pendingConnect = nil
    pending.timeout?.cancel()
    ESPBleDiscoveryModule.resumeAfterControlConnect()

    if let code = code {
      pending.device?.disconnect()
      ESPProvisionManager.shared.stopESPDevicesSearch()
      pending.reject(code, message ?? "BLE control connect failed", nil)
    } else {
      pending.resolve(["status": "success"])
    }
  }

  /// Sec2 / session-init failures → SESSION_INIT_FAILED; link failures → CONNECT_FAILED.
  private static func errorCode(forSessionError error: ESPSessionError) -> String {
    switch error {
    case .sessionInitError, .securityMismatch, .noPOP, .noUsername, .encryptionError:
      return "SESSION_INIT_FAILED"
    default:
      return "CONNECT_FAILED"
    }
  }

  // MARK: - Send and read

  /// Map key may be a RainMaker node id or the session's advertised BLE name.
  private func resolveSessionKey(_ sessionKey: String) -> (nodeId: String, session: BleNodeSession)? {
    if let session = sessionsByNodeId[sessionKey] {
      return (sessionKey, session)
    }
    let trimmed = sessionKey.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return nil }
    for (nodeId, session) in sessionsByNodeId where session.advertisedBleName == trimmed {
      return (nodeId, session)
    }
    return nil
  }

  /// Returns the session, or rejects and returns nil when the node has no usable session.
  private func usableSession(
    sessionKey: String,
    reject: RCTPromiseRejectBlock
  ) -> (nodeId: String, session: BleNodeSession)? {
    guard let resolved = resolveSessionKey(sessionKey) else {
      reject("DEVICE_NOT_FOUND", "No BLE control session for \(sessionKey)", nil)
      return nil
    }
    guard resolved.session.device.isSessionEstablished() else {
      endSession(nodeId: resolved.nodeId)
      reject("SEND_FAILED", "BLE link is down for \(sessionKey)", nil)
      return nil
    }
    return resolved
  }

  private func readNextChunk(
    _ reader: BleControlDocumentReader,
    type: BleControlDataType,
    session: BleNodeSession,
    nodeId: String,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    send(reader.nextRequest(), to: type.endpoint, nodeId: nodeId, session: session) { [weak self] reply in
      do {
        if let text = try reader.accept(reply) {
          self?.pendingOpRejectByNodeId.removeValue(forKey: nodeId)
          resolve(text)
        } else {
          self?.readNextChunk(reader, type: type, session: session, nodeId: nodeId, resolve: resolve, reject: reject)
        }
      } catch let error as BleControlReadError {
        self?.pendingOpRejectByNodeId.removeValue(forKey: nodeId)
        reject("READ_FAILED", error.message, nil)
      } catch {
        self?.pendingOpRejectByNodeId.removeValue(forKey: nodeId)
        reject("READ_FAILED", error.localizedDescription, nil)
      }
    }
  }

  /// Sends `data` and gives the reply to `onReply` on the main queue. The request has a time
  /// limit; a failure or timeout ends the session and rejects the waiting promise with SEND_FAILED.
  private func send(
    _ data: Data,
    to path: String,
    nodeId: String,
    session: BleNodeSession,
    onReply: @escaping (Data) -> Void
  ) {
    let timeout = DispatchWorkItem { [weak self] in
      guard let self = self, self.pendingOpRejectByNodeId[nodeId] != nil else { return }
      self.failRequest(nodeId: nodeId, code: "SEND_FAILED", message: "BLE request to node \(nodeId) timed out")
      self.endSession(nodeId: nodeId)
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + ESPBleControlModule.requestTimeoutSeconds, execute: timeout)

    session.device.sendData(path: path, data: data) { [weak self] response, error in
      DispatchQueue.main.async {
        timeout.cancel()
        // Nothing waits for this request any more: it was aborted or timed out.
        guard let self = self, self.pendingOpRejectByNodeId[nodeId] != nil else { return }
        if let error = error {
          self.failRequest(nodeId: nodeId, code: "SEND_FAILED", message: error.localizedDescription)
          self.endSession(nodeId: nodeId)
          return
        }
        onReply(response ?? Data())
      }
    }
  }

  /// Rejects the sendData / getData waiting for this node, if any.
  private func failRequest(nodeId: String, code: String, message: String) {
    guard let reject = pendingOpRejectByNodeId.removeValue(forKey: nodeId) else { return }
    reject(code, message, nil)
  }

  // MARK: - Session bookkeeping

  /// Forgets the session, closes its device and tells discovery the device may advertise again.
  private func endSession(nodeId: String) {
    guard let session = sessionsByNodeId.removeValue(forKey: nodeId) else { return }
    session.device.disconnect()
    ESPBleDiscoveryModule.onDisconnected(advertisedBleName: session.advertisedBleName)
  }

  fileprivate func handlePeripheralDisconnected(nodeId: String, device: ESPDevice) {
    if pendingConnect?.device === device {
      finishPendingConnect(code: "CONNECT_FAILED", message: "BLE peripheral disconnected during connect")
    }
    // A late callback for a device that was already replaced must not end the newer session.
    guard sessionsByNodeId[nodeId]?.device === device else { return }
    failRequest(nodeId: nodeId, code: "SEND_FAILED", message: "BLE link dropped during the request")
    endSession(nodeId: nodeId)
  }

  fileprivate func handlePeripheralFailedToConnect(device: ESPDevice) {
    if pendingConnect?.device === device {
      finishPendingConnect(code: "CONNECT_FAILED", message: "BLE peripheral failed to connect")
    }
  }

  // MARK: - ESPDeviceConnectionDelegate

  /// The library asks only when no PoP is set; the PoP is on the device already.
  func getProofOfPossesion(forDevice: ESPDevice, completionHandler: @escaping (String) -> Void) {
    completionHandler(forDevice.proofOfPossession ?? "")
  }

  /// The username is on the device already.
  func getUsername(forDevice: ESPDevice, completionHandler: @escaping (String?) -> Void) {
    completionHandler(forDevice.username)
  }
}

/// Forwards CoreBluetooth link events for one device to the module, on the main queue.
private final class BlePeripheralDelegateProxy: NSObject, ESPBLEDelegate {
  private weak var module: ESPBleControlModule?
  private weak var device: ESPDevice?
  private let nodeId: String

  init(module: ESPBleControlModule, nodeId: String, device: ESPDevice) {
    self.module = module
    self.nodeId = nodeId
    self.device = device
  }

  /// Nothing to do: the connect result arrives through the `connectBleForLocalControl` completion.
  func peripheralConnected() {}

  func peripheralDisconnected(peripheral: CBPeripheral, error: Error?) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self, let device = self.device else { return }
      self.module?.handlePeripheralDisconnected(nodeId: self.nodeId, device: device)
    }
  }

  func peripheralFailedToConnect(peripheral: CBPeripheral?, error: Error?) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self, let device = self.device else { return }
      self.module?.handlePeripheralFailedToConnect(device: device)
    }
  }
}
