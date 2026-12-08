/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { ESPCDF } from "@store";
import type { ESPCDFNode, ESPCDFProvisioningDevice } from "@store";
import {
  BLE_CONTROL_METADATA_KEY,
  PROVISION_TRANSPORT_BLE,
} from "@shared/utils/constants";
import {
  type BleMetadata,
  bleMetadataOf,
  bleRecord,
  parseBleRecord,
  writeBleMetadata,
} from "./metadata";

async function attempt<T>(run: () => Promise<T>): Promise<T | undefined> {
  try {
    return await run();
  } catch {
    return undefined;
  }
}

/** Session PoP on native `ESPDevice`; not exposed on SDK typings. */
export type ESPProvisioningDeviceRaw = {
  proofOfPossession?: string;
};

/**
 * Keeps JS `_raw` in sync after a successful native `setProofOfPossession`.
 */
export function mirrorSessionPopOnRaw(raw: unknown, sessionPop: string): void {
  const trimmed = sessionPop.trim();
  if (!trimmed || !raw || typeof raw !== "object") {
    return;
  }
  (raw as ESPProvisioningDeviceRaw).proofOfPossession = trimmed;
}

function sessionPop(device: ESPCDFProvisioningDevice): unknown {
  const raw = device._raw as ESPProvisioningDeviceRaw | undefined;
  return raw?.proofOfPossession;
}

function hasVersionInfo(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  return Object.keys(value).length > 0;
}

function sameMetadata(node: ESPCDFNode, info: BleMetadata): boolean {
  const saved = bleMetadataOf(node);
  return saved?.name === info.name && saved?.pop === info.pop;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * BLE name and PoP of a device in an open provisioning session.
 * A SoftAP session has no BLE advertisement name, so this returns `null`.
 * @param device - Provisioning device for the current session.
 * @returns The advertised name and PoP, or `null` when the transport is not BLE.
 */
export function bleMetadataFromSession(
  device: ESPCDFProvisioningDevice,
): BleMetadata | null {
  if (device.transport !== PROVISION_TRANSPORT_BLE) {
    return null;
  }
  return parseBleRecord({
    name: device.name,
    pop: sessionPop(device),
  });
}

/**
 * Whether the device advertises BLE control in its proto-ver capability.
 * @param device - Provisioning device with a cached proto-ver response.
 * @returns `true` or `false` from the capability, or `undefined` when the
 *   proto-ver could not be read.
 */
export async function supportsBleControl(
  device: ESPCDFProvisioningDevice,
): Promise<boolean | undefined> {
  const versionInfo = await attempt(() => device.getDeviceVersionInfo());
  if (!hasVersionInfo(versionInfo)) {
    return undefined;
  }
  return attempt(() => device.checkBleControlSupport());
}

/**
 * Saves `metadata.ble` to the cloud so later discovery can match the node.
 * A failed save is logged and does not fail provisioning. When the same name
 * and PoP are already stored, the cloud is not called.
 * @param node - Node returned by the provisioning flow.
 * @param info - Advertisement name and PoP of the provisioned device.
 */
export async function saveBleMetadata(
  node: ESPCDFNode,
  info: BleMetadata,
): Promise<void> {
  if (sameMetadata(node, info)) {
    return;
  }
  const metadata = {
    ...(node.metadata ?? {}),
    [BLE_CONTROL_METADATA_KEY]: bleRecord(info),
  };
  try {
    await node.updateMetadata(metadata);
  } catch (error) {
    console.warn(`[bleControl] failed to save ble metadata:`, errorText(error));
    return;
  }
  writeBleMetadata(node, info);
  const liveNode = ESPCDF.instance?.nodeStore?.nodesByIDMap?.[node.id];
  if (liveNode && liveNode !== node) {
    writeBleMetadata(liveNode, info);
  }
}
