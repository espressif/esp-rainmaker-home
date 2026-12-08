/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  BleDiscoveryEvent,
  BleDiscoverySettings,
  ESPBleDiscoveryAdapterInterface,
} from "@espressif/rainmaker-base-sdk";

/** Web has no BLE discovery: starting it does nothing. */
export const ESPBleDiscoveryAdapter: ESPBleDiscoveryAdapterInterface = {
  startMonitor(
    _settings: BleDiscoverySettings,
    _onEvent: (event: BleDiscoveryEvent) => void,
  ): void {
    // no-op
  },
  stopMonitor(): void {
    // no-op
  },
};

export default ESPBleDiscoveryAdapter;
