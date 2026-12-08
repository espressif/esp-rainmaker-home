/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import CoreBluetooth
import Foundation
import React
import UIKit

private let kBleServiceType = "ble"
private let kDefaultRadarIntervalSeconds: TimeInterval = 5
/// CoreBluetooth reports this RSSI when it has no reading.
private let kRssiUnavailable = 127

/// Scans for BLE devices whose advertised name starts with a prefix and reports
/// them Found and Lost. `BleRadar` makes every Found/Lost decision; this class
/// only wires CoreBluetooth, app lifecycle and the pass timer to it.
@objc(ESPBleDiscoveryModule)
class ESPBleDiscoveryModule: RCTEventEmitter {

  /// Guards all state below except `passTimer`. CoreBluetooth calls back on it.
  private let stateQueue = DispatchQueue(label: "ESPBleDiscoveryModule.state")
  /// Created on the first `startMonitor`, so Bluetooth is not touched before monitoring is wanted.
  private lazy var centralManager = CBCentralManager(delegate: self, queue: stateQueue)
  private var radar = BleRadar(namePrefix: "")
  private var radarInterval = kDefaultRadarIntervalSeconds
  private var isMonitoring = false
  private var isPausedForControlConnect = false
  private var isForeground = true
  private var isScanning = false
  /// Identifies the running pass timer, so a stale timer tick is ignored.
  private var passGeneration = 0
  /// Main thread only.
  private var passTimer: Timer?
  private var lifecycleObservers: [NSObjectProtocol] = []

  /// Same-process handle for `ESPBleControlModule`.
  private static weak var sharedInstance: ESPBleDiscoveryModule?

  override init() {
    super.init(disabledObservation: ())
    ESPBleDiscoveryModule.sharedInstance = self
    observeAppLifecycle()
  }

  deinit {
    removeLifecycleObservers()
  }

  /// React Native is discarding this instance (for example on a JS reload).
  override func invalidate() {
    super.invalidate()
    removeLifecycleObservers()
    stopMonitor()
  }

  // MARK: - Called by ESPBleControlModule

  /// Stops the scan so `ESPProvisionManager.createESPDevice` can own CoreBluetooth.
  /// Synchronous, so the control connect can scan immediately. Do not call on `stateQueue`.
  static func pauseForControlConnect() {
    guard let instance = sharedInstance else { return }
    instance.stateQueue.sync {
      instance.isPausedForControlConnect = true
      instance.applyScanStateLocked()
    }
  }

  /// Starts a fresh pass after a control connect finished or failed.
  static func resumeAfterControlConnect() {
    sharedInstance?.onStateQueue { module in
      module.isPausedForControlConnect = false
      module.applyScanStateLocked()
    }
  }

  /// A control session is open: the device stops advertising and must not be Lost.
  static func onConnected(advertisedBleName: String) {
    sharedInstance?.onStateQueue { module in
      guard module.isMonitoring else { return }
      if module.radar.onConnected(advertisedBleName) {
        module.emitFound(name: advertisedBleName, rssi: nil)
      }
    }
  }

  /// A control session ended: judge the device again with a fresh pass.
  static func onDisconnected(advertisedBleName: String) {
    sharedInstance?.onStateQueue { module in
      guard module.isMonitoring else { return }
      module.radar.onDisconnected(advertisedBleName)
      module.applyScanStateLocked()
    }
  }

  // MARK: - React Native bridge

  override public static func moduleName() -> String {
    return "ESPBleDiscoveryModule"
  }

  public override static func requiresMainQueueSetup() -> Bool {
    return false
  }

  override func supportedEvents() -> [String]! {
    return ["BleDiscoveryUpdate", "BleDiscoveryLost"]
  }

  /// - Parameter settings: `{ namePrefix: string, radarIntervalMs?: number }`.
  @objc(startMonitor:)
  func startMonitor(_ settings: NSDictionary) {
    guard let namePrefix = settings["namePrefix"] as? String, !namePrefix.isEmpty else {
      NSLog("[ESPBleDiscoveryModule] startMonitor ignored: namePrefix is empty")
      return
    }
    let radarInterval = ESPBleDiscoveryModule.radarInterval(fromMs: settings["radarIntervalMs"])

    onStateQueue { module in
      module.radar.namePrefix = namePrefix
      module.radarInterval = radarInterval
      module.isMonitoring = true
      module.applyScanStateLocked()
    }
  }

  @objc(stopMonitor)
  func stopMonitor() {
    onStateQueue { module in
      module.isMonitoring = false
      module.applyScanStateLocked()
      module.radar.reset()
    }
  }

  /// A whole number of milliseconds greater than 0; anything else uses the default.
  private static func radarInterval(fromMs value: Any?) -> TimeInterval {
    guard let number = value as? NSNumber,
          CFGetTypeID(number) != CFBooleanGetTypeID() else {
      return kDefaultRadarIntervalSeconds
    }
    let milliseconds = number.doubleValue
    guard milliseconds > 0, milliseconds == milliseconds.rounded() else {
      return kDefaultRadarIntervalSeconds
    }
    return milliseconds / 1000
  }

  // MARK: - Scan and pass timer (on stateQueue)

  private func onStateQueue(_ work: @escaping (ESPBleDiscoveryModule) -> Void) {
    stateQueue.async { [weak self] in
      guard let self = self else { return }
      work(self)
    }
  }

  private var wantsScan: Bool {
    return isMonitoring && !isPausedForControlConnect && isForeground
  }

  /// Starts a fresh, full pass when a scan is wanted and Bluetooth is on; otherwise
  /// stops the scan and the pass timer. The found set is kept either way. The state
  /// callback calls this again when Bluetooth comes back.
  private func applyScanStateLocked() {
    guard wantsScan, centralManager.state == .poweredOn else {
      stopScanLocked()
      stopPassTimerLocked()
      return
    }
    startScanIfPossibleLocked()
    restartPassLocked()
  }

  /// Does nothing while Bluetooth is not powered on.
  private func startScanIfPossibleLocked() {
    guard !isScanning, centralManager.state == .poweredOn else { return }
    isScanning = true
    // Duplicates are needed: without them a device that keeps advertising is
    // delivered once per scan, and would look Lost after its first pass.
    centralManager.scanForPeripherals(withServices: nil, options: [
      CBCentralManagerScanOptionAllowDuplicatesKey: true,
    ])
  }

  private func stopScanLocked() {
    guard isScanning else { return }
    isScanning = false
    if centralManager.state == .poweredOn {
      centralManager.stopScan()
    }
  }

  private func restartPassLocked() {
    radar.restartPass()
    passGeneration += 1
    let generation = passGeneration
    let interval = radarInterval
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }
      self.passTimer?.invalidate()
      self.passTimer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] timer in
        guard let self = self else {
          timer.invalidate()
          return
        }
        self.onStateQueue { module in
          module.endPassLocked(generation: generation)
        }
      }
    }
  }

  private func stopPassTimerLocked() {
    passGeneration += 1
    DispatchQueue.main.async { [weak self] in
      self?.passTimer?.invalidate()
      self?.passTimer = nil
    }
  }

  private func endPassLocked(generation: Int) {
    guard generation == passGeneration else { return }
    guard isScanning else {
      // Nothing was looked for in this pass, so nothing is Lost.
      startScanIfPossibleLocked()
      radar.restartPass()
      return
    }
    emitLost(radar.onPassEnd())
  }

  // MARK: - App lifecycle

  private func observeAppLifecycle() {
    lifecycleObservers = [
      observe(UIApplication.didEnterBackgroundNotification, isForeground: false),
      observe(UIApplication.willEnterForegroundNotification, isForeground: true),
    ]
    // The app may already be in the background when this module is created.
    DispatchQueue.main.async { [weak self] in
      let isForeground = UIApplication.shared.applicationState != .background
      self?.setForeground(isForeground)
    }
  }

  private func removeLifecycleObservers() {
    for observer in lifecycleObservers {
      NotificationCenter.default.removeObserver(observer)
    }
    lifecycleObservers = []
  }

  private func observe(_ name: Notification.Name, isForeground: Bool) -> NSObjectProtocol {
    return NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
      self?.setForeground(isForeground)
    }
  }

  private func setForeground(_ isForeground: Bool) {
    onStateQueue { module in
      module.isForeground = isForeground
      module.applyScanStateLocked()
    }
  }

  // MARK: - Events

  private func emitFound(name: String, rssi: Int?) {
    var body: [String: Any] = ["name": name, "serviceType": kBleServiceType]
    if let rssi = rssi, rssi != kRssiUnavailable {
      body["rssi"] = rssi
    }
    emit("BleDiscoveryUpdate", body: body)
  }

  private func emitLost(_ names: Set<String>) {
    for name in names {
      emit("BleDiscoveryLost", body: ["name": name, "serviceType": kBleServiceType])
    }
  }

  private func emit(_ eventName: String, body: [String: Any]) {
    DispatchQueue.main.async { [weak self] in
      self?.sendEvent(withName: eventName, body: body)
    }
  }
}

extension ESPBleDiscoveryModule: CBCentralManagerDelegate {
  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    applyScanStateLocked()

    switch central.state {
    case .poweredOff, .resetting:
      emitLost(radar.onBluetoothOff())
    case .unauthorized:
      NSLog("[ESPBleDiscoveryModule] Bluetooth permission missing; not scanning")
    default:
      break
    }
  }

  func centralManager(
    _ central: CBCentralManager,
    didDiscover peripheral: CBPeripheral,
    advertisementData: [String: Any],
    rssi RSSI: NSNumber
  ) {
    guard isScanning else { return }
    // Only the advertised name: `peripheral.name` is cached and can be stale
    // after a device is renamed.
    guard let name = advertisementData[CBAdvertisementDataLocalNameKey] as? String else { return }
    if radar.onAdvertisement(name) {
      emitFound(name: name, rssi: RSSI.intValue)
    }
  }
}
