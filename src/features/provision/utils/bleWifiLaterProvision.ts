/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { observable, runInAction } from "mobx";
import { getFeatures } from "@config/features.config";
import {
  parseRMakerCapabilities,
  RMAKER_CAP,
} from "@features/provision/utils/rmakerCapabilities";
import {
  startBleDiscovery,
  stopBleDiscovery,
} from "@integrations/bleDiscovery";
import ESPBleControlAdapter from "@native-adaptors/implementations/ESPBleControlAdapter";
import { bleControlUsername, bleMetadataOf } from "@shared/utils/bleControl";
import { BLE_TRANSPORT_KEY } from "@shared/utils/constants";
import type { ESPCDF, ESPCDFNode, ESPCDFProvisioningDevice } from "@store";

/** ESP-IDF Security 2. */
const BLE_SECURITY_2 = 2;

/**
 * Nodes that completed later Wi-Fi join this session (cloud may lag).
 * The set is observable, so Settings re-renders when it changes.
 */
const wifiConfiguredNodeIds = observable.set<string>();

/**
 * Hide Configure Wi-Fi immediately after a successful later-Wi-Fi join.
 */
export function markNodeWifiConfigured(nodeId: string): void {
  if (nodeId) {
    runInAction(() => {
      wifiConfiguredNodeIds.add(nodeId);
    });
  }
}

/**
 * True when this BLE-only node should still offer Configure Wi-Fi.
 * Hidden after a successful join, and once the node is cloud-connected.
 */
export function nodeSupportsLaterWifiProvisioning(node: ESPCDFNode): boolean {
  if (!getFeatures().bleOnlyProvisioning) {
    return false;
  }
  if (!bleMetadataOf(node)) {
    return false;
  }
  if (wifiConfiguredNodeIds.has(node.id)) {
    return false;
  }
  if (node.connectivityStatus?.isConnected) {
    return false;
  }
  return true;
}

function deviceSupportsWifiProvision(
  versionInfo: Record<string, unknown> | null | undefined,
  provCapabilities: string[],
): boolean {
  const parsed = parseRMakerCapabilities(versionInfo, provCapabilities);
  if (parsed.hasWifiScan || parsed.hasWifiProv) {
    return true;
  }
  return (
    provCapabilities.includes(RMAKER_CAP.WIFI_SCAN) ||
    provCapabilities.includes(RMAKER_CAP.WIFI_PROV)
  );
}

async function teardownConnectedDevice(store: ESPCDF): Promise<void> {
  const previous = store.nodeStore.connectedDevice;
  if (!previous) {
    return;
  }
  try {
    await previous.disconnect();
  } catch {
    // Best-effort; the new connect below supersedes it.
  }
  store.nodeStore.connectedDevice = null;
}

type PrepareFailureReason = "missing_data" | "connect" | "session" | "capability";

export type PrepareBleWifiLaterProvisionResult =
  | { ok: true; device: ESPCDFProvisioningDevice }
  | { ok: false; reason: PrepareFailureReason };

/**
 * Stops BLE presence scan and closes the node's BLE control session
 * (the node advertises only while no session is open). Opens a Sec2 provision
 * session to the node's advertised name and stores it on
 * `nodeStore.connectedDevice`. Caller navigates to the Wi-Fi screen on success.
 */
export async function prepareBleWifiLaterProvision(
  store: ESPCDF,
  node: ESPCDFNode,
): Promise<PrepareBleWifiLaterProvisionResult> {
  const meta = bleMetadataOf(node);
  const user = store.userStore.user;
  if (!meta || !user?.createProvisioningDevice) {
    return { ok: false, reason: "missing_data" };
  }

  stopBleDiscovery();
  // The node accepts one BLE connection and stops advertising while the
  // local control session is open, so the provision scan cannot find it.
  try {
    await ESPBleControlAdapter.disconnect?.(node.id);
  } catch {
    // Best-effort; a missing node fails the scan below with "connect".
  }
  await teardownConnectedDevice(store);

  try {
    const device = await user.createProvisioningDevice(
      meta.name,
      BLE_TRANSPORT_KEY,
      BLE_SECURITY_2,
      meta.pop ?? "",
      "",
      bleControlUsername(),
    );
    if (!device?.name) {
      startBleDiscovery(store);
      return { ok: false, reason: "connect" };
    }

    /** Closes the half-open session and resumes discovery. */
    const fail = async (
      reason: PrepareFailureReason,
    ): Promise<PrepareBleWifiLaterProvisionResult> => {
      try {
        await device.disconnect();
      } catch {
        // Best-effort; the session may already be closed.
      }
      startBleDiscovery(store);
      return { ok: false, reason };
    };

    const connected = await device.connect();
    if (!connected) {
      return fail("connect");
    }

    if (meta.pop) {
      await device.setProofOfPossession(meta.pop);
    }
    const sessionOk = await device.initializeSession();
    if (sessionOk === false) {
      return fail("session");
    }

    const versionInfo = await device.getDeviceVersionInfo();
    const provCapabilities = await device.getDeviceCapabilities();
    if (!deviceSupportsWifiProvision(versionInfo, provCapabilities ?? [])) {
      return fail("capability");
    }

    store.nodeStore.connectedDevice = device;
    return { ok: true, device };
  } catch {
    // Any SDK/native failure above is reported as a connect failure.
    await teardownConnectedDevice(store);
    startBleDiscovery(store);
    return { ok: false, reason: "connect" };
  }
}
