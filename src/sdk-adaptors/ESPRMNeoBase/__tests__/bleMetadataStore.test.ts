/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  applyNeoNodeMetadataUpdate,
  hydrateNeoBleMetadata,
  loadNeoBleMetadata,
  removeNeoBleMetadata,
} from "../utils/helpers/bleMetadataStore";

/**
 * Neo keeps a node's `metadata.ble` (BLE name and PoP) on the phone, since
 * Neo has no node-metadata API.
 */

const mockStorage = new Map<string, string>();
jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStorage.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockStorage.delete(key);
    }),
  },
}));
jest.mock("@store", () => ({ ESPCDF: { instance: undefined } }));
jest.mock("@shared/utils/constants", () => ({ BLE_CONTROL_METADATA_KEY: "ble" }));

function cdfNode(id: string, metadata: Record<string, unknown> = {}) {
  return {
    id,
    metadata,
    _raw: { nodeId: id } as Record<string, unknown>,
    emitPropertyChange: jest.fn(),
  };
}

describe("Neo BLE metadata store", () => {
  beforeEach(() => mockStorage.clear());

  it("saves metadata.ble and reads it back", async () => {
    const saved = await applyNeoNodeMetadataUpdate("n1", {
      ble: { name: "PROV_1A2B3C", pop: "abcd1234" },
    });

    expect(saved).toBe(true);
    expect(await loadNeoBleMetadata("n1")).toEqual({
      name: "PROV_1A2B3C",
      pop: "abcd1234",
    });
  });

  it("refuses an update with other keys and saves nothing", async () => {
    const saved = await applyNeoNodeMetadataUpdate("n1", {
      ble: { name: "PROV_1A2B3C" },
      deviceName: "Lamp",
    });

    expect(saved).toBe(false);
    expect(await loadNeoBleMetadata("n1")).toBeNull();
  });

  it("clears the saved record when the update has no valid ble", async () => {
    await applyNeoNodeMetadataUpdate("n1", { ble: { name: "PROV_1A2B3C" } });

    await applyNeoNodeMetadataUpdate("n1", {});

    expect(await loadNeoBleMetadata("n1")).toBeNull();
  });

  it("forgets the record when the node is removed", async () => {
    await applyNeoNodeMetadataUpdate("n1", { ble: { name: "PROV_1A2B3C" } });

    await removeNeoBleMetadata("n1");

    expect(await loadNeoBleMetadata("n1")).toBeNull();
  });

  it("puts the saved record on the CDF node and its SDK node", async () => {
    await applyNeoNodeMetadataUpdate("n1", {
      ble: { name: "PROV_1A2B3C", pop: "abcd1234" },
    });
    const node = cdfNode("n1");

    await hydrateNeoBleMetadata(node as never);

    expect(node.metadata).toEqual({
      ble: { name: "PROV_1A2B3C", pop: "abcd1234" },
    });
    expect((node._raw.metadata as Record<string, unknown>).ble).toEqual({
      name: "PROV_1A2B3C",
      pop: "abcd1234",
    });
    expect(node.emitPropertyChange).toHaveBeenCalledTimes(1);
  });

  it("leaves a node without a saved record untouched", async () => {
    const node = cdfNode("n2");

    await hydrateNeoBleMetadata(node as never);

    expect(node.metadata).toEqual({});
    expect(node.emitPropertyChange).not.toHaveBeenCalled();
  });

  it("ignores an unreadable saved record", async () => {
    mockStorage.set("rmneo.bleMetadata.n1", "{not json");

    expect(await loadNeoBleMetadata("n1")).toBeNull();
  });
});
