/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { bleMetadataOf, writeBleMetadata } from "@shared/utils/bleControl";

jest.mock("@shared/utils/constants", () => ({
  BLE_CONTROL_METADATA_KEY: "ble",
  PROVISION_TRANSPORT_BLE: "ble",
}));
jest.mock("@store", () => ({
  ESPCDF: { instance: undefined },
}));

type Node = Parameters<typeof writeBleMetadata>[0];

describe("bleMetadataOf", () => {
  it("reads metadata.ble", () => {
    expect(
      bleMetadataOf({ metadata: { ble: { name: "PROV_abc", pop: "secret" } } }),
    ).toEqual({ name: "PROV_abc", pop: "secret" });
  });

  it("returns null when metadata.ble holds no name", () => {
    expect(bleMetadataOf({ metadata: { ble: { pop: "p" } } })).toBeNull();
    expect(bleMetadataOf({ metadata: { ble: {} } })).toBeNull();
    expect(bleMetadataOf(null)).toBeNull();
    expect(bleMetadataOf({})).toBeNull();
  });
});

describe("writeBleMetadata", () => {
  it("writes metadata.ble on the node and its raw node and emits metadataChanged", () => {
    const raw: { metadata?: Record<string, unknown> } = { metadata: { other: 1 } };
    const emitPropertyChange = jest.fn();
    const node = {
      id: "node-1",
      metadata: { other: 1 },
      _raw: raw,
      emitPropertyChange,
    } as unknown as Node;

    writeBleMetadata(node, { name: "PROV_abc", pop: "secret" });

    const expected = { other: 1, ble: { name: "PROV_abc", pop: "secret" } };
    expect(node.metadata).toEqual(expected);
    expect(raw.metadata).toEqual(expected);
    expect(emitPropertyChange).toHaveBeenCalledWith({
      type: "metadataChanged",
      metadata: expected,
      oldMetadata: { other: 1 },
      entity: node,
    });
  });
});
