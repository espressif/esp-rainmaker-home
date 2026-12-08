/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { summarizeNodeResults } from "../device";

jest.mock("../constants", () => ({ SUCESS: "success" }));
jest.mock("@store", () => ({
  ESPCDF: { instance: undefined },
  ESPCDFNodeTransport: { LOCAL: "local" },
}));
jest.mock("@shared/runtimeStyle/assets", () => ({ resolveDeviceIcon: jest.fn() }));
jest.mock("@shared/utils/bleControl", () => ({ isBleOnlyNode: () => false }));
jest.mock("@shared/state/mqttTransportUiState", () => ({
  mqttTransportUiState: { connected: true },
}));
jest.mock("@shared/state/networkConnectivityUiState", () => ({
  networkConnectivityState: { isConnectedToNetwork: true },
}));
jest.mock("@/config/devices.config", () => ({ DEVICE_TYPE_LIST: [] }));
jest.mock("@config/features.config", () => ({ getFeatures: () => ({}) }));
jest.mock("../deviceDisplayName", () => ({ getDeviceDisplayName: jest.fn() }));

describe("summarizeNodeResults", () => {
  it("confirms only nodes whose row reports success", () => {
    const summary = summarizeNodeResults(
      [
        { node_id: "a", status: "success" },
        { node_id: "b", status: "failure" },
      ],
      ["a", "b", "c"],
    );
    expect(summary.succeededIds).toEqual(["a"]);
    expect(summary.failedIds).toEqual(["b", "c"]);
  });

  it("confirms every node for a plain success response", () => {
    const summary = summarizeNodeResults({ status: "success" }, ["a", "b"]);
    expect(summary.succeededIds).toEqual(["a", "b"]);
    expect(summary.failedIds).toEqual([]);
  });

  it("fails every node for a plain failure response", () => {
    const summary = summarizeNodeResults({ status: "failure" }, ["a"]);
    expect(summary.failedIds).toEqual(["a"]);
  });
});
