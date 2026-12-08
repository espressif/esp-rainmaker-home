/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ESPCDFSnapshotNode } from "@espressif/rainmaker-base-cdf";
import { restoreBleNodeFromSnapshot } from "../restoreSnapshotNode";

// The SDK node keeps what it was given, which is what the SDK builds its params from.
jest.mock("@espressif/rainmaker-base-sdk", () => ({
  ESPRMNode: class {
    constructor(data: object) {
      Object.assign(this, data);
    }
  },
}));
jest.mock("@shared/utils/constants", () => ({
  BLE_CONTROL_METADATA_KEY: "ble",
  PROVISION_TRANSPORT_BLE: "ble",
}));
jest.mock("@store", () => ({
  ESPCDF: { instance: undefined },
}));
jest.mock("@config/features.config", () => ({
  getFeatures: () => ({ bleControl: true }),
}));
// Return the SDK node so the test can read what the SDK was given.
jest.mock("@sdk-adaptors/ESPRMBase/transformers/transformToESPCDFNode", () => ({
  transformToESPCDFNode: (node: unknown) => node,
}));

const param = { name: "Power", value: true, dataType: "bool", properties: ["read", "write"] };

const saved = {
  id: "node-1",
  type: "Switch",
  isPrimaryUser: true,
  connectivityStatus: { isConnected: false },
  nodeConfig: { configVersion: "2020-03-20", attributes: [], info: {} },
  devices: [{ name: "Light", type: "esp.device.light", params: [param] }],
  services: [{ name: "Schedule", type: "esp.service.schedule", params: [param] }],
  metadata: { ble: { name: "PROV_123" } },
  tags: [],
} as unknown as ESPCDFSnapshotNode;

describe("restoreBleNodeFromSnapshot", () => {
  it("gives each device param its device name and each service param its service name", () => {
    const node = restoreBleNodeFromSnapshot(saved) as unknown as {
      nodeConfig: {
        devices: { params: { deviceName?: string }[] }[];
        services: { params: { serviceName?: string }[] }[];
      };
    };

    expect(node.nodeConfig.devices[0].params[0].deviceName).toBe("Light");
    expect(node.nodeConfig.services[0].params[0].serviceName).toBe("Schedule");
  });
});
