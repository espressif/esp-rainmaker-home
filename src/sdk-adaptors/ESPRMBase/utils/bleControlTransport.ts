/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ESPBleControlTransport,
  ESPRMNode,
  ESPTransportConfig,
  ESPTransportMode,
  retryPendingBleControlCloudReports,
  setBleDiscoveryNodes,
  setBleTransportChangeListener,
  startBleDiscovery,
  stopBleDiscovery,
} from "@espressif/rainmaker-base-sdk";
import type { BleDiscoverySdk } from "@sdk-adaptors/shared/bleDiscovery";
import { subscribeNetworkConnectivity } from "@shared/state/networkConnectivityUiState";

/**
 * The SDK's BLE control transport for a node, for the few callers that talk
 * to a node over BLE outside normal routing (the read when a node is found
 * and the cloud report). The SDK owns connecting, request order and write merging.
 * @param raw - SDK node.
 * @returns A transport, or `null` when BLE discovery has not found the node.
 */
export function bleControlTransportFor(
  raw: ESPRMNode | undefined,
): ESPBleControlTransport | null {
  const config = raw?.availableTransports?.[ESPTransportMode.ble];
  return config ? new ESPBleControlTransport(config) : null;
}

/**
 * Asks the SDK to report the node's params to the cloud. The SDK delays and
 * collapses reports, and keeps one that fails for a later retry.
 * @param raw - SDK node whose params were read or changed over BLE.
 * @param [transport] - Transport to report through; defaults to the node's `ble` entry.
 */
export function scheduleBleCloudReport(
  raw: ESPRMNode | undefined,
  transport: ESPBleControlTransport | null = bleControlTransportFor(raw),
): void {
  if (!raw?.id || !transport) {
    return;
  }
  // The transformers keep the live SDK node as `_raw`. A plain object without
  // the ESPRMNode prototype has no `proxy` getter; give it the prototype.
  const node =
    typeof raw.proxy?.report === "function"
      ? raw
      : (Object.assign(Object.create(ESPRMNode.prototype), raw) as ESPRMNode);
  transport.scheduleCloudReport(node);
}

/**
 * Reads the node's params over BLE once and asks the SDK to report them to
 * the cloud. Called when BLE discovery finds the node.
 * @param raw - SDK node that BLE discovery just found.
 * @param found - The `ble` transport entry from the Found event.
 * @returns The params `{ device: { param: value } }`, or `null` when there is no node.
 * @throws {Error} - When the BLE connect or the read fails.
 */
export async function readBleNodeOnFound(
  raw: ESPRMNode | undefined,
  found: ESPTransportConfig,
): Promise<Record<string, unknown> | null> {
  if (!raw?.id) {
    return null;
  }
  const transport = new ESPBleControlTransport(found);
  const params = await transport.getParams({ node_id: raw.id }, raw);
  scheduleBleCloudReport(raw, transport);
  return params;
}

let stopSyncCloudOnReconnect: (() => void) | null = null;

/**
 * Subscribes to network connectivity and retries pending BLE→cloud param reports
 * when the phone is back online. Safe to call more than once.
 */
export function syncCloud(): void {
  if (stopSyncCloudOnReconnect) {
    return;
  }
  stopSyncCloudOnReconnect = subscribeNetworkConnectivity((connected) => {
    if (connected) {
      retryPendingBleControlCloudReports();
    }
  });
}

/** The classic SDK's BLE discovery, for the shared discovery controller. */
export const classicBleDiscoverySdk: BleDiscoverySdk = {
  setBleDiscoveryNodes,
  setBleTransportChangeListener: (listener) =>
    setBleTransportChangeListener(listener as never),
  startBleDiscovery,
  stopBleDiscovery,
  readNodeOnFound: (raw, found) =>
    readBleNodeOnFound(raw as ESPRMNode | undefined, found as ESPTransportConfig),
};
