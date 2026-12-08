/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BleControlErrorCode,
  type ESPBleControlAdapterInterface,
} from "@espressif/rainmaker-base-sdk";

import { rejectWebUnsupported } from "@native-adaptors/utils/webPlatform";
import type { BleControlSessionKey } from "../interfaces/ESPBleControlInterface";
import type { BleControlSession } from "./ESPBleControlAdapter";

export const ESPBleControlAdapter: ESPBleControlAdapterInterface = {
  isConnected: async () => false,
  connect: async () =>
    rejectWebUnsupported("BLE control", BleControlErrorCode.CONNECT_FAILED),
  sendData: async () =>
    rejectWebUnsupported("BLE control", BleControlErrorCode.SEND_FAILED),
  getData: async () =>
    rejectWebUnsupported("BLE control", BleControlErrorCode.READ_FAILED),
  disconnect: async () => undefined,
};

/** BLE control is native only: there is no provisioning session to take over on web. */
export async function getSession(
  _nodeId: string,
  _deviceName: string,
): Promise<void> {
  return rejectWebUnsupported("BLE control", BleControlErrorCode.DEVICE_NOT_FOUND);
}

export type { BleControlSessionKey, BleControlSession };

/** Same shape as native; every call goes to the web stub above. */
export function getBleControlSession(sessionKey: BleControlSessionKey): BleControlSession {
  return {
    sessionKey,
    isConnected: () => ESPBleControlAdapter.isConnected(sessionKey),
    getData: (payload, options) =>
      ESPBleControlAdapter.getData(sessionKey, payload, options),
    sendData: (payload, options) =>
      ESPBleControlAdapter.sendData(sessionKey, payload, options),
    disconnect: () => ESPBleControlAdapter.disconnect(sessionKey),
  };
}

export default ESPBleControlAdapter;
