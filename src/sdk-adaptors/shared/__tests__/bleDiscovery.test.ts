/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  onBleDiscoveryHomeRefresh,
  setBleDiscoverySdk,
  startBleDiscovery,
  stopBleDiscovery,
  type BleDiscoverySdk,
} from "../bleDiscovery";

const mockHandleNodeTransportUpdate = jest.fn();
const mockHandleNodeParamsChanged = jest.fn();
const mockReadOnFound = jest.fn();
const mockStartSdk = jest.fn();
const mockStopSdk = jest.fn();
const mockSetNodes = jest.fn();
const mockSetListener = jest.fn();
const mockFeatures = { bleControl: true };
let transportListener:
  | ((change: {
      nodeId: string;
      action: "add" | "remove";
      transport?: {
        type: "ble";
        metadata: { name: string; pop?: string };
      };
    }) => void)
  | null = null;

jest.mock("mobx", () => ({ reaction: jest.fn(() => jest.fn()) }));
jest.mock("@store", () => ({
  ESPCDF: { instance: undefined },
  handleNodeTransportUpdate: (...args: unknown[]) =>
    mockHandleNodeTransportUpdate(...args),
  handleNodeParamsChanged: (...args: unknown[]) =>
    mockHandleNodeParamsChanged(...args),
}));
jest.mock("@config/features.config", () => ({
  getFeatures: () => mockFeatures,
}));
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    expoConfig: {
      extra: {
        bleDiscovery: { namePrefix: "PROV_", radarIntervalMs: 5000 },
      },
    },
  },
}));
jest.mock("@shared/utils/constants", () => ({ BLE_TRANSPORT_KEY: "ble" }));
jest.mock("@native-adaptors/implementations/ESPBleControlAdapter", () => ({
  __esModule: true,
  default: { disconnect: jest.fn() },
}));
jest.mock("@shared/utils/bleControl", () => ({
  bleMetadataOf: (node: { metadata?: { ble?: unknown } }) =>
    node.metadata?.ble ?? null,
}));
jest.mock("@shared/utils/userSession", () => ({ onSessionEnd: jest.fn() }));

/** The SDK binding an adaptor registers; the same for classic and Neo. */
const fakeSdk: BleDiscoverySdk = {
  setBleDiscoveryNodes: (...args) => mockSetNodes(...args),
  setBleTransportChangeListener: (listener) => {
    mockSetListener(listener);
    transportListener = listener as typeof transportListener;
  },
  startBleDiscovery: (...args) => mockStartSdk(...args),
  stopBleDiscovery: () => mockStopSdk(),
  readNodeOnFound: (...args) => mockReadOnFound(...args),
};

type TestNode = { id: string; metadata?: { ble?: { name: string; pop?: string } } };

const bleNode = (id: string, name: string, pop?: string): TestNode => ({
  id,
  metadata: { ble: { name, ...(pop ? { pop } : {}) } },
});

function makeStore(nodes: TestNode[]) {
  return {
    nodes,
    getNodesForCurrentHome() {
      return this.nodes;
    },
    nodeStore: {
      getNodeById: (id: string) =>
        nodes.some((node) => node.id === id) ? { _raw: { id } } : undefined,
    },
    userStore: { user: { id: "user-1" } },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const start = (store: ReturnType<typeof makeStore>) =>
  startBleDiscovery(store as never);

describe("BLE discovery controller (SDK lifecycle)", () => {
  beforeEach(() => {
    mockHandleNodeTransportUpdate.mockReset();
    mockHandleNodeParamsChanged.mockReset();
    mockReadOnFound.mockReset();
    mockReadOnFound.mockResolvedValue(null);
    jest.spyOn(console, "warn").mockImplementation(() => {});
    mockStartSdk.mockReset();
    mockStopSdk.mockReset();
    mockSetNodes.mockReset();
    mockSetListener.mockReset();
    transportListener = null;
    mockFeatures.bleControl = true;
    setBleDiscoverySdk(fakeSdk);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    stopBleDiscovery();
  });

  it("pushes the catalog and starts the SDK monitor with settings", () => {
    start(makeStore([bleNode("n1", "PROV_A", "pop")]));

    expect(mockSetNodes).toHaveBeenCalledWith([
      { nodeId: "n1", name: "PROV_A", pop: "pop" },
    ]);
    expect(mockStartSdk).toHaveBeenCalledWith({
      namePrefix: "PROV_",
      radarIntervalMs: 5000,
    });
  });

  it("tells the home screen to refresh cards on found and lost", () => {
    const refresh = jest.fn();
    const unsubscribe = onBleDiscoveryHomeRefresh(refresh);
    start(makeStore([bleNode("n1", "PROV_A")]));

    transportListener?.({
      nodeId: "n1",
      action: "add",
      transport: { type: "ble", metadata: { name: "PROV_A" } },
    });
    transportListener?.({ nodeId: "n1", action: "remove" });

    expect(refresh).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("applies SDK transport changes to the CDF store", () => {
    const store = makeStore([bleNode("n1", "PROV_A")]);
    start(store);

    transportListener?.({
      nodeId: "n1",
      action: "add",
      transport: { type: "ble", metadata: { name: "PROV_A" } },
    });
    expect(mockHandleNodeTransportUpdate).toHaveBeenCalledWith(
      store,
      "n1",
      { type: "ble", metadata: { name: "PROV_A" } },
      "add",
    );

    transportListener?.({ nodeId: "n1", action: "remove" });
    expect(mockHandleNodeTransportUpdate).toHaveBeenCalledWith(
      store,
      "n1",
      { type: "ble", metadata: {} },
      "remove",
    );
  });

  it("reads a found node once over BLE and stores its params", async () => {
    const store = makeStore([bleNode("n1", "PROV_A")]);
    const found = { type: "ble" as const, metadata: { name: "PROV_A" } };
    mockReadOnFound.mockResolvedValue({ Light: { Power: true } });
    start(store);

    transportListener?.({ nodeId: "n1", action: "add", transport: found });
    await flush();

    expect(mockReadOnFound).toHaveBeenCalledTimes(1);
    expect(mockReadOnFound).toHaveBeenCalledWith({ id: "n1" }, found);
    expect(mockHandleNodeParamsChanged).toHaveBeenCalledWith(store, "n1", {
      Light: { Power: true },
    });
  });

  it("does not read when the node is lost", async () => {
    start(makeStore([bleNode("n1", "PROV_A")]));

    transportListener?.({ nodeId: "n1", action: "remove" });
    await flush();

    expect(mockReadOnFound).not.toHaveBeenCalled();
  });

  it("keeps the store as it is when the read fails", async () => {
    mockReadOnFound.mockRejectedValue(new Error("connect failed"));
    start(makeStore([bleNode("n1", "PROV_A")]));

    transportListener?.({
      nodeId: "n1",
      action: "add",
      transport: { type: "ble", metadata: { name: "PROV_A" } },
    });
    await flush();

    expect(mockHandleNodeParamsChanged).not.toHaveBeenCalled();
  });

  it("does nothing when the feature flag is off", () => {
    mockFeatures.bleControl = false;
    start(makeStore([]));
    expect(mockStartSdk).not.toHaveBeenCalled();
  });

  it("stops the SDK monitor on stop", () => {
    start(makeStore([]));
    stopBleDiscovery();
    expect(mockStopSdk).toHaveBeenCalled();
    expect(mockSetListener).toHaveBeenCalledWith(null);
  });

  it("does nothing when no SDK is registered", () => {
    setBleDiscoverySdk(null);

    start(makeStore([bleNode("node-1", "PROV_1")]));

    expect(mockStartSdk).not.toHaveBeenCalled();
    expect(mockSetNodes).not.toHaveBeenCalled();
  });

  it("stops discovery on the old SDK when another SDK is registered", () => {
    start(makeStore([bleNode("node-1", "PROV_1")]));
    const otherStop = jest.fn();

    setBleDiscoverySdk({ ...fakeSdk, stopBleDiscovery: otherStop });

    expect(mockStopSdk).toHaveBeenCalledTimes(1);
    expect(otherStop).not.toHaveBeenCalled();
  });
});
