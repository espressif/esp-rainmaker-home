/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ESPCDFNode, ESPCDFUser } from "@store";
import { isParamWritable } from "../device";
import { applyBleNodeTimezone } from "../timezone";

jest.mock("@store", () => ({
  ESPCDF: { instance: undefined },
  ESPCDFServiceType: { TIME: "esp.service.time" },
  ESPCDFServiceParamType: { TIME: { TIMEZONE: "esp.param.tz" } },
}));
jest.mock("@config/features.config", () => ({ getFeatures: () => ({}) }));
jest.mock("../matterNodeType", () => ({ isPureMatterNode: () => false }));
jest.mock("../constants", () => ({
  ESPRM_TIMESTAMP_PARAM_TYPE: "esp.param.timestamp",
  READ_PERMISSION: "read",
  WRITE_PERMISSION: "write",
}));
jest.mock("../common", () => ({ delay: () => Promise.resolve() }));

const user = {
  getCustomData: async () => ({ timeZone: { value: "Asia/Kolkata" } }),
} as unknown as ESPCDFUser;

function nodeWithTimestamp(timestampProperties: string[]): ESPCDFNode {
  return {
    id: "node-1",
    services: [
      {
        name: "Time",
        type: "esp.service.time",
        params: [
          { name: "TZ", type: "esp.param.tz", properties: ["read", "write"] },
          {
            name: "Timestamp",
            type: "esp.param.timestamp",
            properties: timestampProperties,
          },
        ],
      },
    ],
  } as unknown as ESPCDFNode;
}

describe("isParamWritable", () => {
  it("needs write permission", () => {
    expect(isParamWritable(undefined)).toBe(false);
    expect(isParamWritable({ properties: ["read"] } as never)).toBe(false);
    expect(isParamWritable({ properties: ["read", "write"] } as never)).toBe(
      true,
    );
  });
});

describe("applyBleNodeTimezone timestamp", () => {
  it("sends the timestamp when it is writable", async () => {
    const setParams = jest.fn().mockResolvedValue(undefined);
    await applyBleNodeTimezone(
      user,
      "node-1",
      nodeWithTimestamp(["read", "write"]),
      setParams,
    );
    const payload = setParams.mock.calls[0][0];
    expect(payload.Time.TZ).toBe("Asia/Kolkata");
    expect(typeof payload.Time.Timestamp).toBe("number");
  });

  it("leaves out a read-only timestamp", async () => {
    const setParams = jest.fn().mockResolvedValue(undefined);
    await applyBleNodeTimezone(
      user,
      "node-1",
      nodeWithTimestamp(["read"]),
      setParams,
    );
    expect(setParams).toHaveBeenCalledWith({ Time: { TZ: "Asia/Kolkata" } });
  });
});
