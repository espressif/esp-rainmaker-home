/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Router } from "expo-router";

/** Route param consumed by {@link useProvision} for BLE-only onboarding. */
export const BLE_CONTROL_FLOW_PARAM = "bleControlFlow";

/** Later Wi-Fi join for an already-associated BLE-only node (device details). */
export const BLE_WIFI_LATER_PROVISION_PARAM = "bleWifiLaterProvision";
export const BLE_WIFI_LATER_PROVISION_NODE_ID_PARAM = "laterProvisionNodeId";

/**
 * Navigates to the Provision screen for BLE-only onboarding (skip Wi-Fi).
 */
export function navigateToBleProvision(
  router: Pick<Router, "push">,
  pop?: string
): void {
  router.push({
    pathname: "/(provision)/Provision",
    params: {
      [BLE_CONTROL_FLOW_PARAM]: "true",
      ...(pop ? { popCode: pop } : {}),
    },
  });
}

/**
 * Navigates to the Wi-Fi credential screen (standard provisioning).
 */
export function navigateToWifiProvision(
  router: Pick<Router, "push">,
  params?: Record<string, string>
): void {
  router.push({
    pathname: "/(provision)/Wifi",
    params,
  });
}

/**
 * Opens the Wi-Fi credential screen to join a network on an already-associated
 * BLE-only node. Requires `nodeStore.connectedDevice` to already hold a live
 * BLE provision session.
 */
export function navigateToBleWifiLaterProvision(
  router: Pick<Router, "push">,
  nodeId: string
): void {
  router.push({
    pathname: "/(provision)/Wifi",
    params: {
      [BLE_WIFI_LATER_PROVISION_PARAM]: "true",
      [BLE_WIFI_LATER_PROVISION_NODE_ID_PARAM]: nodeId,
    },
  });
}
