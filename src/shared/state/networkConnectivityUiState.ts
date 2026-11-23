/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { makeAutoObservable } from "mobx";
import {
  addNetworkStateListener,
  getNetworkStateAsync,
  type NetworkState,
} from "expo-network";

/**
 * In-memory phone internet flag for this app process.
 * Seeded from the first `expo-network` snapshot, then updated on path changes.
 * Observable so Classic reachability UI (cloud vs BLE) re-renders on path change.
 */
class NetworkConnectivityState {
  isConnectedToNetwork = false;

  constructor() {
    makeAutoObservable(this);
  }
}

export const networkConnectivityState = new NetworkConnectivityState();

type NetworkConnectivityListener = (connected: boolean) => void;
const networkConnectivityListeners = new Set<NetworkConnectivityListener>();

/**
 * Subscribe to phone internet changes. Used to flush deferred BLE proxy reports.
 */
export function subscribeNetworkConnectivity(
  listener: NetworkConnectivityListener,
): () => void {
  networkConnectivityListeners.add(listener);
  return () => {
    networkConnectivityListeners.delete(listener);
  };
}

function notifyNetworkConnectivity(connected: boolean): void {
  networkConnectivityListeners.forEach((listener) => {
    listener(connected);
  });
}

let networkStateSubscription: { remove: () => void } | null = null;

function isPathConnected(state: NetworkState): boolean {
  const hasPath = state.isConnected === true;
  const internetDown = state.isInternetReachable === false;
  return hasPath && !internetDown;
}

function setConnectedToNetwork(connected: boolean): void {
  if (networkConnectivityState.isConnectedToNetwork === connected) {
    return;
  }
  networkConnectivityState.isConnectedToNetwork = connected;
  notifyNetworkConnectivity(connected);
}

function applyNetworkState(state: NetworkState): void {
  setConnectedToNetwork(isPathConnected(state));
}

/**
 * Starts phone network monitoring and seeds {@link networkConnectivityState}.
 * Started once from `initializeApp()` (`src/integrations/index.ts`).
 */
export async function startNetworkConnectivityMonitor(): Promise<void> {
  if (networkStateSubscription) {
    return;
  }

  try {
    const state = await getNetworkStateAsync();
    const connected = isPathConnected(state);
    setConnectedToNetwork(connected);
  } catch {
    // Keep the current flag; the next network event updates it.
  }

  networkStateSubscription = addNetworkStateListener((state) => {
    applyNetworkState(state);
  });
}
