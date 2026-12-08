/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ESPCDFNode } from "@store";
import { BLE_CONTROL_METADATA_KEY } from "@shared/utils/constants";

/**
 * BLE advertisement name and optional proof of possession (PoP).
 * Stored on the node under `metadata.ble`.
 */
export type BleMetadata = {
  name: string;
  pop?: string;
};

type MetadataHolder = {
  metadata?: Record<string, unknown> | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Parses a `metadata.ble` value.
 * @param raw - The `metadata.ble` field, unchecked.
 * @returns The name and optional PoP, or `null` when `raw` has no name.
 */
export function parseBleRecord(raw: unknown): BleMetadata | null {
  if (!isRecord(raw)) {
    return null;
  }
  const name = text(raw.name);
  if (!name) {
    return null;
  }
  const pop = text(raw.pop);
  return pop ? { name, pop } : { name };
}

/**
 * Builds the object stored under `metadata.ble`. An empty PoP is omitted.
 * @param info - Advertisement name and optional PoP.
 * @returns The record written to node metadata and to the cloud.
 */
export function bleRecord(info: BleMetadata): BleMetadata {
  return info.pop ? { name: info.name, pop: info.pop } : { name: info.name };
}

/**
 * Reads `metadata.ble` from a node, a snapshot, or any object that carries `metadata`.
 * @param source - Object whose `metadata` may hold a `ble` record.
 * @returns The parsed BLE metadata, or `null` when it is missing or has no name.
 */
export function bleMetadataOf(
  source: MetadataHolder | null | undefined,
): BleMetadata | null {
  const metadata = source?.metadata;
  if (!isRecord(metadata)) {
    return null;
  }
  return parseBleRecord(metadata[BLE_CONTROL_METADATA_KEY]);
}

function putBle(holder: MetadataHolder, info: BleMetadata): void {
  const metadata = isRecord(holder.metadata) ? holder.metadata : {};
  metadata[BLE_CONTROL_METADATA_KEY] = bleRecord(info);
  holder.metadata = metadata;
}

/**
 * Writes `metadata.ble` on the CDF node and on its SDK raw node, and emits
 * `metadataChanged` so the node's listeners hear it.
 * Memory only; this does not call the cloud.
 * @param node - Node to update.
 * @param info - Advertisement name and optional PoP.
 */
export function writeBleMetadata(node: ESPCDFNode, info: BleMetadata): void {
  const oldMetadata = node.metadata;
  const metadata = {
    ...(isRecord(oldMetadata) ? oldMetadata : {}),
    [BLE_CONTROL_METADATA_KEY]: bleRecord(info),
  };
  node.metadata = metadata;
  if (node._raw) {
    putBle(node._raw, info);
  }
  node.emitPropertyChange({
    type: "metadataChanged",
    metadata,
    oldMetadata,
    entity: node,
  });
}

/**
 * True when the node has `metadata.ble` and is not connected to the cloud.
 * Schedule and scene writes for these nodes go over GATT instead of a
 * multi-node cloud call.
 * @param node - Node to test. A missing node is not BLE-only.
 * @returns `true` when multi-node cloud writes should skip this node.
 */
export function isBleOnlyNode(node: ESPCDFNode | undefined): boolean {
  if (!node || node.connectivityStatus?.isConnected) {
    return false;
  }
  return bleMetadataOf(node) != null;
}
