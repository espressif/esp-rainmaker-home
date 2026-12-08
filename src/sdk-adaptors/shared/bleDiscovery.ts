/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import Constants from "expo-constants";
import { reaction, type IReactionDisposer } from "mobx";
import {
  ESPCDF,
  handleNodeParamsChanged,
  handleNodeTransportUpdate,
} from "@store";
import { getFeatures } from "@config/features.config";
import { BLE_TRANSPORT_KEY } from "@shared/utils/constants";
import ESPBleControlAdapter from "@native-adaptors/implementations/ESPBleControlAdapter";
import { bleMetadataOf } from "@shared/utils/bleControl";
import { onSessionEnd } from "@shared/utils/userSession";

/** A node the SDK matches Found names against. Same shape in both SDKs. */
export interface BleDiscoveryNodeInfo {
  nodeId: string;
  name: string;
  pop?: string;
}

/** The `ble` transport entry a Found event carries. */
export interface BleFoundTransport {
  type: "ble";
  metadata: { name: string; pop?: string };
}

/** A Found or Lost change from the SDK. Same shape in both SDKs. */
export interface BleDiscoveryChange {
  nodeId: string;
  action: "add" | "remove";
  transport?: BleFoundTransport;
}

/**
 * The active SDK's BLE discovery functions. Each SDK adaptor registers its
 * own at startup ({@link setBleDiscoverySdk}); the SDK owns name matching.
 */
export interface BleDiscoverySdk {
  setBleDiscoveryNodes(nodes: BleDiscoveryNodeInfo[]): void;
  setBleTransportChangeListener(
    listener: ((change: BleDiscoveryChange) => void) | null,
  ): void;
  startBleDiscovery(settings: { namePrefix: string; radarIntervalMs: number }): void;
  stopBleDiscovery(): void;
  /**
   * Reads a found node's params over BLE once.
   * @returns The params, or `null` when there is no node.
   */
  readNodeOnFound(
    raw: unknown,
    found: BleFoundTransport,
  ): Promise<Record<string, unknown> | null>;
}

let registeredSdk: BleDiscoverySdk | null = null;

/**
 * Registers the active SDK's discovery functions. Called by the SDK adaptor
 * when BLE control is on; `null` when it is off.
 * @param sdk - The SDK binding, or `null`.
 */
export function setBleDiscoverySdk(sdk: BleDiscoverySdk | null): void {
  if (registeredSdk && registeredSdk !== sdk) {
    stopBleDiscovery();
  }
  registeredSdk = sdk;
}

function isBleDiscoveryEnabled(): boolean {
  return getFeatures().bleControl && registeredSdk !== null;
}

/**
 * Prefix radar settings baked from `BLE_NAME_PREFIX` and `BLE_RADAR_INTERVAL_MS`.
 * A missing extra keeps the same defaults `app.config.ts` writes.
 */
function getBleDiscoverySettings(): { namePrefix: string; radarIntervalMs: number } {
  const extra = Constants.expoConfig?.extra?.bleDiscovery as
    | { namePrefix?: unknown; radarIntervalMs?: unknown }
    | undefined;
  const namePrefix =
    typeof extra?.namePrefix === "string" && extra.namePrefix.trim() !== ""
      ? extra.namePrefix.trim()
      : "PROV_";
  const radarIntervalMs =
    typeof extra?.radarIntervalMs === "number" &&
    Number.isSafeInteger(extra.radarIntervalMs) &&
    extra.radarIntervalMs > 0
      ? extra.radarIntervalMs
      : 5000;
  return { namePrefix, radarIntervalMs };
}

/** Catalog the SDK matches Found names against (from `metadata.ble`). */
function bleDiscoveryCatalog(store: ESPCDF): BleDiscoveryNodeInfo[] {
  const nodes: BleDiscoveryNodeInfo[] = [];
  for (const node of store.getNodesForCurrentHome()) {
    const info = bleMetadataOf(node);
    if (info) {
      nodes.push({
        nodeId: node.id,
        name: info.name,
        ...(info.pop ? { pop: info.pop } : {}),
      });
    }
  }
  return nodes;
}

/** Changes whenever a BLE node is added, removed, renamed or gets a new PoP. */
function bleNodesSignature(store: ESPCDF): string {
  return bleDiscoveryCatalog(store)
    .map((n) => `${n.nodeId}:${n.name}:${n.pop ?? ""}`)
    .sort()
    .join(",");
}

/** Nodes whose read on found is still running. */
const readsInFlight = new Set<string>();

/** Home listens so its device cards re-render on every found or lost. */
type HomeRefreshListener = () => void;
const homeRefreshListeners = new Set<HomeRefreshListener>();

/**
 * Subscribes to BLE discovery changes that should refresh home device cards.
 * @param listener - Called after a node is found, lost, or its params are stored.
 * @returns Unsubscribe.
 */
export function onBleDiscoveryHomeRefresh(listener: HomeRefreshListener): () => void {
  homeRefreshListeners.add(listener);
  return () => {
    homeRefreshListeners.delete(listener);
  };
}

function notifyHomeDeviceCards(): void {
  for (const listener of homeRefreshListeners) {
    listener();
  }
}

/**
 * Reads a node's params over BLE once, right after discovery finds it, and
 * puts them in the store. There is no BLE poll: later values come from the
 * cloud or from the next time the node is found.
 * @param store - Store the node belongs to.
 * @param nodeId - Node that BLE discovery just found.
 * @param found - The `ble` transport entry from the Found event.
 */
async function readFoundNode(
  store: ESPCDF,
  nodeId: string,
  found: BleFoundTransport,
): Promise<void> {
  const sdk = activeSdk;
  if (!sdk || readsInFlight.has(nodeId)) {
    return;
  }
  readsInFlight.add(nodeId);
  try {
    const raw = store.nodeStore.getNodeById(nodeId)?._raw;
    const params = await sdk.readNodeOnFound(raw, found);
    // Discovery may have stopped (logout, provisioning) while reading.
    if (params && activeStore === store) {
      handleNodeParamsChanged(store, nodeId, params);
      notifyHomeDeviceCards();
    }
  } catch (error) {
    console.warn(
      "[bleDiscovery] read on found failed",
      nodeId,
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    readsInFlight.delete(nodeId);
  }
}

function applyTransportChange(
  store: ESPCDF,
  change: BleDiscoveryChange,
): void {
  if (change.action === "add" && change.transport) {
    handleNodeTransportUpdate(
      store,
      change.nodeId,
      {
        type: BLE_TRANSPORT_KEY,
        metadata: change.transport.metadata,
      },
      "add",
    );
    void readFoundNode(store, change.nodeId, change.transport);
    notifyHomeDeviceCards();
    return;
  }
  handleNodeTransportUpdate(
    store,
    change.nodeId,
    { type: BLE_TRANSPORT_KEY, metadata: {} },
    "remove",
  );
  notifyHomeDeviceCards();
}

let nodeReaction: IReactionDisposer | null = null;
let activeStore: ESPCDF | null = null;
let activeUser: ESPCDF["userStore"]["user"] | undefined;
/** The SDK discovery was started with; stopped through the same one. */
let activeSdk: BleDiscoverySdk | null = null;

/**
 * Stops BLE discovery and clears SDK-owned transports via the SDK service.
 * Call when entering provisioning so the monitor does not compete with ESPProvModule.
 */
const stopBleDiscovery = (): void => {
  if (nodeReaction) {
    nodeReaction();
    nodeReaction = null;
  }
  activeStore = null;
  activeUser = undefined;
  const sdk = activeSdk ?? registeredSdk;
  activeSdk = null;
  if (!sdk) {
    return;
  }
  sdk.setBleTransportChangeListener(null);
  try {
    sdk.stopBleDiscovery();
  } catch (error) {
    // Adapter missing or never started.
    if(__DEV__) {
      console.error("Error stopping BLE discovery:", error);
    }
  }
};

/**
 * Starts BLE control presence monitoring for the current home.
 * Lifecycle only: the SDK owns name→node matching (D8). Idempotent.
 */
const startBleDiscovery = (store: ESPCDF): void => {
  const sdk = registeredSdk;
  if (!isBleDiscoveryEnabled() || !sdk) {
    return;
  }
  if (
    activeStore &&
    (activeStore !== store || activeUser !== store.userStore.user || activeSdk !== sdk)
  ) {
    stopBleDiscovery();
  }

  activeStore = store;
  activeUser = store.userStore.user;
  activeSdk = sdk;

  sdk.setBleTransportChangeListener((change) => {
    if (activeStore) {
      applyTransportChange(activeStore, change);
    }
  });
  sdk.setBleDiscoveryNodes(bleDiscoveryCatalog(store));

  if (!nodeReaction) {
    nodeReaction = reaction(
      () => bleNodesSignature(store),
      () => {
        activeSdk?.setBleDiscoveryNodes(bleDiscoveryCatalog(store));
      },
      { fireImmediately: false },
    );
  }

  sdk.startBleDiscovery(getBleDiscoverySettings());
};

/**
 * Session end: stops discovery and closes every BLE control session.
 */
const endBleControlSession = async (): Promise<void> => {
  const store = activeStore ?? ESPCDF.instance;
  stopBleDiscovery();
  const nodes = store?.nodeStore?.nodesList ?? [];
  await Promise.allSettled(
    nodes
      .filter((node) => bleMetadataOf(node))
      .map((node) => ESPBleControlAdapter.disconnect?.(node.id)),
  );
};

onSessionEnd(endBleControlSession);

export { startBleDiscovery, stopBleDiscovery };
