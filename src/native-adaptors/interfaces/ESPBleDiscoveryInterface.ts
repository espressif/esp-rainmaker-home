/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { NativeModules } from "react-native";

/** Settings for the native BLE discovery scan (the prefix radar). */
export type BleDiscoveryMonitorSettings = {
  /** Advertised names must start with this to be considered. */
  namePrefix: string;
  /** Length of one radar pass, in milliseconds. */
  radarIntervalMs: number;
};

/** Payload of {@link BLE_DISCOVERY_UPDATE_EVENT}: a device was seen for the first time. */
export type BleDiscoveryFoundPayload = {
  /** Full advertised name. */
  name: string;
  serviceType: string;
  rssi?: number;
};

/** Payload of {@link BLE_DISCOVERY_LOST_EVENT}: a found device was not seen for a whole pass. */
export type BleDiscoveryLostPayload = {
  /** Full advertised name. */
  name: string;
  serviceType: string;
};

/**
 * Native BLE discovery. It knows advertised names only: no node ids, no PoPs.
 * Found and Lost arrive as events.
 */
export interface ESPBleDiscoveryModuleInterface {
  startMonitor(settings: BleDiscoveryMonitorSettings): void;
  stopMonitor(): void;
}

const { ESPBleDiscoveryModule } = NativeModules;

export default ESPBleDiscoveryModule as ESPBleDiscoveryModuleInterface;
