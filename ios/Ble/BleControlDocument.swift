/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import Foundation

/// A document read the device answered with something unusable.
struct BleControlReadError: Error {
  let message: String
}

/// Which document a read asks for. The raw values are the firmware's `DataType`.
enum BleControlDataType: UInt64 {
  case params = 0
  case config = 1

  /// The type for the bridge name `params` or `config`, or nil.
  init?(name: String) {
    switch name {
    case "params": self = .params
    case "config": self = .config
    default: return nil
    }
  }

  var endpoint: String {
    switch self {
    case .params: return "get_params"
    case .config: return "get_config"
    }
  }
}

/// One piece of a document, as the device sent it.
struct BleControlChunk {
  var status: Int = 0
  var offset: Int = 0
  var payload = Data()
  var totalLen: Int = 0
}

/// Encodes and decodes the `esp_rmaker_prov_local_ctrl` protobuf messages used
/// to read a document: `RMakerLocalCtrlPayload` with `CmdGetData` (field 10)
/// and `RespGetData` (field 11).
enum BleControlMessages {
  private static let messageTypeRespGetData = 1

  /// - Parameter timestampSeconds: Asks for a signed document when present.
  static func encodeGetData(
    dataType: BleControlDataType,
    offset: Int,
    timestampSeconds: Int64?
  ) -> Data {
    var command = Data()
    if dataType.rawValue != 0 {
      command.append(0x08)
      appendVarint(dataType.rawValue, to: &command)
    }
    if offset != 0 {
      command.append(0x10)
      appendVarint(UInt64(offset), to: &command)
    }
    if let timestampSeconds = timestampSeconds {
      if timestampSeconds != 0 {
        command.append(0x18)
        appendVarint(UInt64(bitPattern: timestampSeconds), to: &command)
      }
      command.append(contentsOf: [0x20, 0x01])
    }

    var message = Data()
    // Field 1 (msg) is TypeCmdGetData = 0, the default, so it is not written.
    message.append(0x52)
    appendVarint(UInt64(command.count), to: &message)
    message.append(command)
    return message
  }

  /// - Throws: `BleControlReadError` when the bytes are not a `RespGetData`.
  static func parseGetDataResponse(_ bytes: Data) throws -> BleControlChunk {
    var messageType = 0
    var response: Data?
    try readFields(bytes) { field, varint, data in
      switch field {
      case 1: messageType = Int(truncatingIfNeeded: varint)
      case 11: response = data
      default: break
      }
    }
    guard messageType == messageTypeRespGetData, let responseBytes = response else {
      throw BleControlReadError(message: "Unexpected BLE control response type")
    }

    var chunk = BleControlChunk()
    var buffer: Data?
    try readFields(responseBytes) { field, varint, data in
      switch field {
      case 1: chunk.status = Int(truncatingIfNeeded: varint)
      case 2: buffer = data
      default: break
      }
    }
    if let buffer = buffer {
      try readFields(buffer) { field, varint, data in
        switch field {
        case 1: chunk.offset = Int(truncatingIfNeeded: varint)
        case 2: chunk.payload = data ?? Data()
        case 3: chunk.totalLen = Int(truncatingIfNeeded: varint)
        default: break
        }
      }
    }
    return chunk
  }

  private static func appendVarint(_ value: UInt64, to data: inout Data) {
    var rest = value
    while rest & ~0x7F != 0 {
      data.append(UInt8(rest & 0x7F) | 0x80)
      rest >>= 7
    }
    data.append(UInt8(rest))
  }

  /// Calls `onField` with the varint value or the bytes of every field.
  private static func readFields(
    _ data: Data,
    onField: (_ field: Int, _ varint: UInt64, _ data: Data?) -> Void
  ) throws {
    let bytes = [UInt8](data)
    var position = 0
    let malformed = BleControlReadError(message: "Malformed BLE control response")

    func readVarint() throws -> UInt64 {
      var result: UInt64 = 0
      var shift: UInt64 = 0
      while true {
        guard position < bytes.count, shift <= 63 else { throw malformed }
        let byte = bytes[position]
        position += 1
        result |= UInt64(byte & 0x7F) << shift
        if byte & 0x80 == 0 { return result }
        shift += 7
      }
    }

    func skip(_ count: Int) throws {
      guard count >= 0, count <= bytes.count - position else { throw malformed }
      position += count
    }

    while position < bytes.count {
      let tag = try readVarint()
      let field = Int(truncatingIfNeeded: tag >> 3)
      switch tag & 0x07 {
      case 0:
        onField(field, try readVarint(), nil)
      case 2:
        let length = Int(truncatingIfNeeded: try readVarint())
        let start = position
        try skip(length)
        onField(field, 0, Data(bytes[start..<(start + length)]))
      case 1:
        try skip(8)
      case 5:
        try skip(4)
      default:
        throw malformed
      }
    }
  }
}

/// Reads one document piece by piece. Ask for `nextRequest()`, send it to the
/// document's endpoint, and give the reply to `accept(_:)`; repeat until
/// `accept(_:)` returns the text.
final class BleControlDocumentReader {
  /// Largest params or config document accepted from a device.
  static let maxDocumentBytes = 1024 * 1024
  private static let statusSuccess = 0

  private let dataType: BleControlDataType
  private let timestampSeconds: Int64?
  private let maxDocumentBytes: Int
  private var received = Data()
  private var offset = 0

  /// - Parameter timestampSeconds: Asks for a signed document when present.
  ///   Only the first request carries it.
  init(
    dataType: BleControlDataType,
    timestampSeconds: Int64?,
    maxDocumentBytes: Int = BleControlDocumentReader.maxDocumentBytes
  ) {
    self.dataType = dataType
    self.timestampSeconds = timestampSeconds
    self.maxDocumentBytes = maxDocumentBytes
  }

  func nextRequest() -> Data {
    return BleControlMessages.encodeGetData(
      dataType: dataType,
      offset: offset,
      timestampSeconds: offset == 0 ? timestampSeconds : nil
    )
  }

  /// - Returns: The document text when it is complete, `""` when the device
  ///   reports an empty one, or nil when another request is needed.
  /// - Throws: `BleControlReadError` when the device reports a failure,
  ///   answers a different offset, makes no progress, sends more than it
  ///   announced, or announces more than the limit.
  func accept(_ response: Data) throws -> String? {
    let endpoint = dataType.endpoint
    let chunk = try BleControlMessages.parseGetDataResponse(response)

    guard chunk.status == BleControlDocumentReader.statusSuccess else {
      throw BleControlReadError(
        message: "Device rejected the read of \(endpoint) over BLE (status \(chunk.status))"
      )
    }
    guard chunk.offset == offset else {
      throw BleControlReadError(
        message: "Device answered offset \(chunk.offset), expected \(offset) on \(endpoint)"
      )
    }
    if chunk.totalLen == 0 {
      // No announced length: what has arrived is the whole document.
      received.append(chunk.payload)
      return try text()
    }
    guard chunk.totalLen <= maxDocumentBytes else {
      throw BleControlReadError(
        message: "Device announced \(chunk.totalLen) bytes on \(endpoint), above the \(maxDocumentBytes) byte limit"
      )
    }
    guard !chunk.payload.isEmpty else {
      // Without progress the read would never end.
      throw BleControlReadError(
        message: "Device returned an empty chunk at offset \(offset) of \(chunk.totalLen) on \(endpoint)"
      )
    }

    received.append(chunk.payload)
    offset += chunk.payload.count
    guard offset <= chunk.totalLen else {
      throw BleControlReadError(
        message: "Read of \(endpoint) overran: got \(offset) bytes, expected \(chunk.totalLen)"
      )
    }
    return offset == chunk.totalLen ? try text() : nil
  }

  private func text() throws -> String {
    guard let text = String(data: received, encoding: .utf8) else {
      throw BleControlReadError(message: "Device sent text that is not UTF-8 on \(dataType.endpoint)")
    }
    return text
  }
}
