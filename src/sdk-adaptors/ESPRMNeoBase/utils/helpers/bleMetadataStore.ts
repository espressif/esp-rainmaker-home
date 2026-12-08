/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Neo has no node-metadata API, so a Neo node's `metadata.ble` (BLE name and
 * PoP, written at provisioning) is kept on this phone. The shape is the same
 * as classic's cloud `metadata.ble`, so discovery and provisioning code is
 * shared. Only the phone that provisioned the node can control it over BLE.
 *
 * Stored in AsyncStorage, which is not encrypted. Classic keeps the same
 * name and PoP in plain cloud metadata.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ESPCDFNode } from "@store";
import { BLE_CONTROL_METADATA_KEY } from "@shared/utils/constants";
import {
  type BleMetadata,
  bleMetadataOf,
  bleRecord,
  parseBleRecord,
  writeBleMetadata,
} from "@shared/utils/bleControl/metadata";

const STORAGE_KEY_PREFIX = "rmneo.bleMetadata.";

const storageKey = (nodeId: string): string => `${STORAGE_KEY_PREFIX}${nodeId}`;

/**
 * Reads the node's saved BLE name and PoP.
 * @param nodeId - Node id.
 * @returns The saved record, or `null` when none is saved or it is unreadable.
 */
export async function loadNeoBleMetadata(
  nodeId: string,
): Promise<BleMetadata | null> {
  try {
    const text = await AsyncStorage.getItem(storageKey(nodeId));
    return text ? parseBleRecord(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}

/**
 * Saves the node's BLE name and PoP.
 * @param nodeId - Node id.
 * @param info - Name and optional PoP.
 */
export async function saveNeoBleMetadata(
  nodeId: string,
  info: BleMetadata,
): Promise<void> {
  await AsyncStorage.setItem(storageKey(nodeId), JSON.stringify(bleRecord(info)));
}

/**
 * Forgets the node's BLE name and PoP, for example when the node is deleted.
 * @param nodeId - Node id.
 */
export async function removeNeoBleMetadata(nodeId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(storageKey(nodeId));
  } catch {
    // Nothing saved, or storage unavailable: nothing to forget.
  }
}

/**
 * `updateMetadata` for a Neo node: saves or clears `metadata.ble` on the
 * phone. Any other key is not supported (Neo has no node-metadata API).
 * @param nodeId - Node id.
 * @param metadata - Full metadata to save, as classic callers pass it.
 * @returns `true` when the update only touched `ble` and was saved; `false`
 *   when it holds other keys and nothing was saved.
 */
export async function applyNeoNodeMetadataUpdate(
  nodeId: string,
  metadata: Record<string, unknown> | null | undefined,
): Promise<boolean> {
  const keys = Object.keys(metadata ?? {});
  if (keys.some((key) => key !== BLE_CONTROL_METADATA_KEY)) {
    return false;
  }
  const info = parseBleRecord(metadata?.[BLE_CONTROL_METADATA_KEY]);
  if (info) {
    await saveNeoBleMetadata(nodeId, info);
  } else {
    await removeNeoBleMetadata(nodeId);
  }
  return true;
}

/**
 * Puts the node's saved BLE name and PoP on the CDF node (and its SDK node),
 * so BLE discovery can match it. Does nothing when none is saved or the node
 * already has the same values.
 * @param node - CDF node just built from a Neo node.
 */
export async function hydrateNeoBleMetadata(node: ESPCDFNode): Promise<void> {
  const info = await loadNeoBleMetadata(node.id);
  if (!info) {
    return;
  }
  const current = bleMetadataOf(node);
  if (current?.name === info.name && current?.pop === info.pop) {
    return;
  }
  writeBleMetadata(node, info);
}
