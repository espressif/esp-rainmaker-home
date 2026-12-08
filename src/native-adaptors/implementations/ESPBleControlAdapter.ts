/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BleControlErrorCode,
  type BleControlGetDataOptions,
  type BleControlGetDataPayload,
  type BleControlPayload,
  type BleControlSendOptions,
  type ESPBleControlAdapterInterface,
} from "@espressif/rainmaker-base-sdk";
import ESPBleControlModule, {
  type BleControlSessionKey,
} from "../interfaces/ESPBleControlInterface";
import { bleControlUsername } from "@shared/utils/bleControl/username";

/**
 * Calls a required native method, or throws with an SDK `code` when it is missing.
 * @param method - Native bridge method from {@link ESPBleControlModule}.
 * @param code - Closest {@link BleControlErrorCode} for the failed call.
 * @param args - Arguments forwarded to `method`.
 */
function callNativeMethod<TArgs extends unknown[], TResult>(
  method: ((...args: TArgs) => TResult) | undefined,
  code: BleControlErrorCode,
  ...args: TArgs
): TResult {
  if (!method) {
    throw Object.assign(new Error("ESPBleControlModule unavailable"), { code });
  }
  return method(...args);
}

/**
 * Bridges {@link ESPBleControlModule} to the SDK. It only forwards calls: the
 * SDK decides when to connect, in which order requests run and what to do on
 * failure, and the native modules keep discovery informed about open sessions.
 */
export const ESPBleControlAdapter: ESPBleControlAdapterInterface = {
  /**
   * Checks if the node has an active BLE control session.
   * @param nodeId - The unique identifier of the node.
   * @returns - Resolves to `true` if the session is established, `false` otherwise.
   */
  async isConnected(nodeId: string): Promise<boolean> {
    if (!ESPBleControlModule?.isConnected) {
      return false;
    }
    try {
      return await ESPBleControlModule.isConnected(nodeId);
    } catch (error) {
      console.error("[ESPBleControlAdapter][isConnected]", nodeId, String(error));
      return false;
    }
  },

  /**
   * Scans for the node by BLE name and establishes a Security 2 session.
   * @param nodeId - The unique identifier of the node.
   * @param advertisedBleName - The BLE advertised name of the node.
   * @param [pop] - The PoP from the node's `ble` transport entry.
   * @param [username] - Security 2 username; absent or blank means `extra.bleControl.defaultUsername` (default `wifiprov`).
   * @returns - Resolves with the connection status on success.
   * @throws {Error} - Throws an error if the native module is unavailable or the connection fails.
   */
  async connect(
    nodeId: string,
    advertisedBleName: string,
    pop?: string,
    username?: string,
  ): Promise<{ status: string }> {
    return callNativeMethod(
      ESPBleControlModule?.connect,
      BleControlErrorCode.CONNECT_FAILED,
      nodeId,
      advertisedBleName,
      // Always a string, so the bridge cannot shift the username into the pop slot.
      pop?.trim() ?? "",
      username?.trim() || bleControlUsername(),
    );
  },

  /**
   * Sends params to the node over the BLE control session.
   * @param nodeId - RainMaker node id, or advertised BLE name of an open session.
   * @param payload - The params, as an object or as JSON text. The native module takes JSON text.
   * @param [options] - Reserved; nothing is read from it yet.
   * @throws {Error} - Throws an error if the native module is unavailable or the send fails.
   */
  async sendData(
    nodeId: string,
    payload: BleControlPayload,
    options?: BleControlSendOptions,
  ): Promise<void> {
    await callNativeMethod(
      ESPBleControlModule?.sendData,
      BleControlErrorCode.SEND_FAILED,
      nodeId,
      typeof payload === "string" ? payload : JSON.stringify(payload),
      options ?? {},
    );
  },

  /**
   * Reads a whole document from the node. Native asks for it piece by piece.
   * @param nodeId - RainMaker node id, or advertised BLE name of an open session.
   * @param payload - Which document: `{ type: "params" | "config" }`.
   * @param [options] - `signed: true` for the signed form used to report the node to the cloud.
   * @returns - Resolves with the document's JSON text exactly as the device sent it.
   * @throws {Error} - Throws an error if the native module is unavailable or the read fails.
   */
  async getData(
    nodeId: string,
    payload: BleControlGetDataPayload,
    options?: BleControlGetDataOptions,
  ): Promise<string> {
    return callNativeMethod(
      ESPBleControlModule?.getData,
      BleControlErrorCode.READ_FAILED,
      nodeId,
      payload,
      options ?? {},
    );
  },

  /**
   * Closes the node's session and aborts its pending work. Resolves once native has closed the link.
   * @param nodeId - The unique identifier of the node.
   */
  async disconnect(nodeId: string): Promise<void> {
    if (!ESPBleControlModule?.disconnect) {
      return;
    }
    await ESPBleControlModule.disconnect(nodeId);
  },
};

/**
 * Registers the open provisioning session as the BLE control session for the node.
 * @param nodeId - RainMaker node id.
 * @param deviceName - Advertised provisioning BLE name.
 */
export async function getSession(
  nodeId: string,
  deviceName: string,
): Promise<void> {
  await callNativeMethod(
    ESPBleControlModule?.getSession,
    BleControlErrorCode.DEVICE_NOT_FOUND,
    nodeId,
    deviceName,
  );
}

export type { BleControlSessionKey };

/** Open BLE control session: `getData` / `sendData` without repeating the session key. */
export interface BleControlSession {
  readonly sessionKey: BleControlSessionKey;
  isConnected(): Promise<boolean>;
  getData(
    payload: BleControlGetDataPayload,
    options?: BleControlGetDataOptions,
  ): Promise<string>;
  sendData(payload: BleControlPayload, options?: BleControlSendOptions): Promise<void>;
  disconnect(): Promise<void>;
}

/**
 * Binds {@link ESPBleControlAdapter} calls to one session key (node id or advertised BLE name).
 * The session must already be open ({@link connect} or {@link getSession}).
 */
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
