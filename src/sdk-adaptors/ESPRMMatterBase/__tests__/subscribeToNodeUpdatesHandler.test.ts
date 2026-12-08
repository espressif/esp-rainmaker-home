/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { Platform } from "react-native";
import type { ESPNodeUpdateData } from "@espressif/rainmaker-base-sdk";
import type { ESPCDFNode } from "@store";
import { endUserSession } from "@shared/utils/userSession";
import { registerSubscribeRetryForUser } from "@shared/utils/matterSubscribeRetry";
import { transformToESPCDFUser } from "../transformers/transformToESPCDFUser";
import { setMatterNodeUpdateHandler } from "../matterControllerTransportHandler";

type UpdateCallback = (update: ESPNodeUpdateData) => void;

const mockCallbacks = new Map<string, Set<UpdateCallback>>();
const mockAddCallback = (nodeId: string, callback: UpdateCallback) => {
  let set = mockCallbacks.get(nodeId);
  if (!set) {
    set = new Set();
    mockCallbacks.set(nodeId, set);
  }
  set.add(callback);
};
const mockManager = {
  subscribeToAllNodes: jest.fn(
    async (nodes: { id: string }[], callback: UpdateCallback) => {
      nodes.forEach((node) => mockAddCallback(node.id, callback));
    },
  ),
  subscribeToNode: jest.fn(
    async (node: { id: string }, callback: UpdateCallback) => {
      mockAddCallback(node.id, callback);
    },
  ),
  unsubscribeFromNode: jest.fn(async () => {}),
};

jest.mock("react-native", () => ({ Platform: { OS: "android" } }));
jest.mock("@espressif/rainmaker-base-sdk", () => ({
  ESPRMBase: {
    get subscriptionManager() {
      return mockManager;
    },
  },
}));
jest.mock("@espressif/rainmaker-matter-sdk", () => ({
  ESPRMMatterBase: {},
  ESPRMMatterEventType: {},
  getClusterRegistryEntry: jest.fn(),
}));
jest.mock("@store", () => ({}));
jest.mock("@sdk-adaptors/ESPRMBase/transformers/transformToESPCDFUser", () => ({
  transformToESPCDFUser: () => ({ operations: {}, identifier: "ESPRMBase" }),
}));
jest.mock("@sdk-adaptors/ESPRMBase/transformers/transformToESPCDFNode", () => ({}));
jest.mock("@sdk-adaptors/ESPRMBase/utils/subscribableNodes", () => ({
  subscribableSdkNodes: (nodeList: { _raw: unknown }[]) =>
    nodeList.map((node) => node._raw),
}));
jest.mock("@native-adaptors/implementations/ESPMatterUtilityAdapter", () => ({}));
jest.mock("@shared/utils/constants", () => ({}));
jest.mock("@shared/utils/subscriptionHelper", () => ({
  mapNodeUpdateDataToEvent: (update: unknown) => update,
}));
jest.mock("@shared/utils/matterSubscribeRetry", () => ({
  registerSubscribeRetryForUser: jest.fn(),
}));
jest.mock("@shared/utils/matterAttributeRead", () => ({
  readAttributesForNodeId: jest.fn(),
  registerAttributeReadForUser: jest.fn(),
}));
jest.mock("@config/matter.identifiers", () => ({}));
jest.mock("@shared/utils/matterParamConstants", () => ({}));
jest.mock("@shared/utils/matterLocalReachability", () => ({
  isMatterNodeLocallyReachable: jest.fn(() => true),
}));
jest.mock("../matterControllerTransportHandler", () => ({
  setMatterNodeUpdateHandler: jest.fn(),
}));
jest.mock("../constants", () => ({
  ESPRMMatterBaseAdaptorIdentifier: "ESPRMMatterBase",
}));
jest.mock("../groupSync", () => ({}));
jest.mock("../transformers/matterChannelOrder", () => ({
  ensureMatterInChannelOrder: jest.fn(async () => {}),
}));
jest.mock("../transformers/matterSubscriptionRouting", () => ({
  rewriteMatterShadowPayload: jest.fn(() => undefined),
}));
jest.mock("../utils/addDeviceProvision", () => ({}));
jest.mock("../restoreMatterNodeId", () => ({}));

const esprmUser = {
  getUserInfo: jest.fn(async () => ({ userId: "u1", name: "", username: "" })),
} as unknown as Parameters<typeof transformToESPCDFUser>[0];

const nodeList = [
  { id: "n1", _raw: { id: "n1", metadata: { Matter: {} } } },
  { id: "n2", _raw: { id: "n2", metadata: {} } },
] as unknown as ESPCDFNode[];

const update = { nodeId: "n1", payload: {} } as ESPNodeUpdateData;

/** Calls every callback the manager holds for the node. */
const fire = (nodeId: string) => {
  mockCallbacks.get(nodeId)?.forEach((callback) => callback(update));
};

const subscribe = (
  user: ReturnType<typeof transformToESPCDFUser>,
  onNodeUpdate?: (update: Record<string, unknown>) => void,
) => user.operations.subscribeToNodeUpdates!({ nodeList, onNodeUpdate });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  mockCallbacks.clear();
  Platform.OS = "android";
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("ESPRMMatterBase subscribeToNodeUpdates handler", () => {
  it("keeps one callback per node and delivers to the latest onNodeUpdate", async () => {
    const user = transformToESPCDFUser(esprmUser);
    const a = jest.fn();
    const b = jest.fn();
    await subscribe(user, a);
    await subscribe(user, b);

    expect(mockCallbacks.get("n1")?.size).toBe(1);
    expect(mockCallbacks.get("n2")?.size).toBe(1);
    fire("n1");
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
  });

  it("delivers nothing after the session ends", async () => {
    const user = transformToESPCDFUser(esprmUser);
    const b = jest.fn();
    await subscribe(user, b);
    await endUserSession();

    fire("n1");
    expect(b).not.toHaveBeenCalled();
  });

  it("keeps the previous onNodeUpdate when a subscribe passes none", async () => {
    const user = transformToESPCDFUser(esprmUser);
    const b = jest.fn();
    await subscribe(user, b);
    await subscribe(user);

    fire("n1");
    expect(b).toHaveBeenCalledTimes(1);
  });

  it("gives setMatterNodeUpdateHandler the same handler on each subscribe", async () => {
    const user = transformToESPCDFUser(esprmUser);
    await subscribe(user, jest.fn());
    await subscribe(user, jest.fn());

    const setHandler = setMatterNodeUpdateHandler as jest.Mock;
    expect(setHandler).toHaveBeenCalledTimes(2);
    expect(setHandler.mock.calls[0][0]).toBe(setHandler.mock.calls[1][0]);
    expect(setHandler.mock.calls[0][0]).toBe(
      mockManager.subscribeToAllNodes.mock.calls[0][1],
    );
  });

  it("passes the same handler to subscribeToNode on a retry", async () => {
    const user = transformToESPCDFUser(esprmUser);
    const retry = (registerSubscribeRetryForUser as jest.Mock).mock.calls[0][1];
    await subscribe(user, jest.fn());
    await subscribe(user, jest.fn());
    await retry("n1");

    expect(mockManager.subscribeToNode).toHaveBeenCalledTimes(1);
    expect(mockManager.subscribeToNode.mock.calls[0][1]).toBe(
      mockManager.subscribeToAllNodes.mock.calls[1][1],
    );
    expect(mockCallbacks.get("n1")?.size).toBe(1);
  });

  it("passes the same handler in the iOS re-subscribe loop", async () => {
    Platform.OS = "ios";
    const user = transformToESPCDFUser(esprmUser);
    await subscribe(user, jest.fn());
    await subscribe(user, jest.fn());

    const calls = mockManager.subscribeToNode.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls.map(([node]) => node.id)).toEqual(["n1", "n1"]);
    expect(calls[0][1]).toBe(calls[1][1]);
    expect(calls[0][1]).toBe(mockManager.subscribeToAllNodes.mock.calls[0][1]);
    expect(mockCallbacks.get("n1")?.size).toBe(1);
  });
});
