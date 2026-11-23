/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { NativeModules } from "react-native";

/**
 * BLE control native module. The session is always Security 2. Native owns
 * the wire format: only JSON text crosses this bridge.
 */
/** RainMaker node id or advertised BLE name for an open native control session. */
export type BleControlSessionKey = string;

export interface ESPBleControlModuleInterface {
  isConnected(sessionKey: BleControlSessionKey): Promise<boolean>;
  connect(
    nodeId: string,
    advertisedBleName: string,
    pop?: string,
    username?: string,
  ): Promise<{ status: string }>;
  /** Sends params to the node. `payload` is JSON text; `options` is reserved. */
  sendData(
    sessionKey: BleControlSessionKey,
    payload: string,
    options: Record<string, unknown>,
  ): Promise<void>;
  /** Reads a whole document; resolves with its JSON text as the device sent it. */
  getData(
    sessionKey: BleControlSessionKey,
    payload: { type: "params" | "config" },
    options: { signed?: boolean },
  ): Promise<string>;
  /**
   * Moves the open provisioning GATT session to BLE control for `nodeId`.
   * Call after node association, before `getData` / `sendData`.
   */
  getSession(
    nodeId: string,
    deviceName: string,
  ): Promise<void>;
  /** Closes the session and aborts pending work for the node; resolves once the link is closed. */
  disconnect(sessionKey: BleControlSessionKey): Promise<void>;
}

const { ESPBleControlModule } = NativeModules;

export default ESPBleControlModule as ESPBleControlModuleInterface;
