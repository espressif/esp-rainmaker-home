/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import Foundation

/// Decides which advertised BLE names are Found and Lost.
///
/// A scan is judged in passes: a name is Found the first time it is seen and
/// Lost when a whole pass ends without seeing it. A name with an open control
/// session does not advertise, so it is never Lost while connected.
struct BleRadar {
  var namePrefix: String

  private(set) var found = Set<String>()
  private(set) var connected = Set<String>()
  private var seenThisPass = Set<String>()

  init(namePrefix: String) {
    self.namePrefix = namePrefix
  }

  /// - Returns: `true` when this is the first sighting of `name` (report Found).
  mutating func onAdvertisement(_ name: String) -> Bool {
    guard name.hasPrefix(namePrefix) else { return false }
    seenThisPass.insert(name)
    return found.insert(name).inserted
  }

  /// - Returns: the names to report Lost.
  mutating func onPassEnd() -> Set<String> {
    let lost = found.subtracting(seenThisPass).subtracting(connected)
    found.subtract(lost)
    seenThisPass.removeAll()
    return lost
  }

  mutating func restartPass() {
    seenThisPass.removeAll()
  }

  /// - Returns: `true` when discovery had not reported `name` yet (report Found).
  mutating func onConnected(_ name: String) -> Bool {
    connected.insert(name)
    return found.insert(name).inserted
  }

  mutating func onDisconnected(_ name: String) {
    connected.remove(name)
  }

  /// - Returns: the names to report Lost (every name that was found).
  mutating func onBluetoothOff() -> Set<String> {
    let lost = found
    reset()
    return lost
  }

  mutating func reset() {
    found.removeAll()
    seenThisPass.removeAll()
    connected.removeAll()
  }
}
