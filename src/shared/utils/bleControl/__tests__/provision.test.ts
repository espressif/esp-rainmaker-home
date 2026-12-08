/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  bleMetadataFromSession,
  saveBleMetadata,
} from "@shared/utils/bleControl";

jest.mock("@shared/utils/constants", () => ({
  BLE_CONTROL_METADATA_KEY: "ble",
  PROVISION_TRANSPORT_BLE: "ble",
}));
jest.mock("@store", () => ({
  ESPCDF: { instance: undefined },
}));

type ProvisioningDevice = Parameters<typeof bleMetadataFromSession>[0];
type Node = Parameters<typeof saveBleMetadata>[0];

describe("bleMetadataFromSession", () => {
  it("should return the BLE name and PoP of a device provisioned over BLE", () => {
    const device = {
      name: "PROV_abc",
      transport: "ble",
      _raw: { proofOfPossession: "secret" },
    } as unknown as ProvisioningDevice;

    expect(bleMetadataFromSession(device)).toEqual({
      name: "PROV_abc",
      pop: "secret",
    });
  });

  it("should leave the PoP out when the device has none", () => {
    const device = {
      name: "PROV_abc",
      transport: "ble",
      _raw: { proofOfPossession: "" },
    } as unknown as ProvisioningDevice;

    expect(bleMetadataFromSession(device)).toEqual({ name: "PROV_abc" });
  });

  it("should return null for a device provisioned over SoftAP", () => {
    const device = {
      name: "PROV_abc",
      transport: "softap",
      _raw: { proofOfPossession: "secret" },
    } as unknown as ProvisioningDevice;

    expect(bleMetadataFromSession(device)).toBeNull();
  });
});

describe("saveBleMetadata", () => {
  it("should save the name and PoP under ble and keep the other metadata", async () => {
    const updateMetadata = jest.fn().mockResolvedValue(undefined);
    const node = {
      id: "node-1",
      metadata: { other: 1 },
      updateMetadata,
      emitPropertyChange: jest.fn(),
    } as unknown as Node;

    await saveBleMetadata(node, { name: "PROV_abc", pop: "secret" });

    expect(updateMetadata).toHaveBeenCalledWith({
      other: 1,
      ble: { name: "PROV_abc", pop: "secret" },
    });
    expect(node.metadata?.ble).toEqual({ name: "PROV_abc", pop: "secret" });
  });

  it("should not call the cloud when the same name and PoP are already saved", async () => {
    const updateMetadata = jest.fn();
    const node = {
      id: "node-1",
      metadata: { ble: { name: "PROV_abc", pop: "secret" } },
      updateMetadata,
    } as unknown as Node;

    await saveBleMetadata(node, { name: "PROV_abc", pop: "secret" });

    expect(updateMetadata).not.toHaveBeenCalled();
  });

  it("should leave the node unchanged when the cloud update fails", async () => {
    const updateMetadata = jest.fn().mockRejectedValue(new Error("offline"));
    const node = {
      id: "node-1",
      metadata: { other: 1 },
      updateMetadata,
    } as unknown as Node;

    await saveBleMetadata(node, { name: "PROV_abc", pop: "secret" });

    expect(node.metadata).toEqual({ other: 1 });
  });
});