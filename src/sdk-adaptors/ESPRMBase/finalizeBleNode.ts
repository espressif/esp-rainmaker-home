/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ESPCDFNode, ESPCDFUser } from "@store";
import { pollUntilReady } from "@shared/utils/common";
import {
  applyBleNodeTimezone,
  markProvisionTimezoneFailed,
} from "@shared/utils/timezone";
import type { BleControlSession } from "@native-adaptors/implementations/ESPBleControlAdapter";

const LOG_PREFIX = "[finalizeBleNode]";

/**
 * Cloud `getNodeDetails` for a just-associated node. The app reported the node
 * config through the cloud proxy just before, so the first call normally
 * returns it; later attempts only cover cloud lag. Same limits as
 * {@link finalizeProvisionedNode} / on-network provision.
 */
async function waitForNode(
  getNodeDetails: (id: string) => Promise<ESPCDFNode | null | undefined>,
  nodeId: string
): Promise<ESPCDFNode | null> {
  // `pollUntilReady` logs each attempt and each failed call.
  const result = await pollUntilReady(
    async () => (await getNodeDetails(nodeId)) ?? null,
    {
      maxAttempts: 8,
      intervalMs: 2000,
      label: "Waiting for node after BLE-only provision",
    }
  );
  if (!result.success || !result.data) {
    console.error(
      `${LOG_PREFIX} Node not available after ${result.attempts} attempts - nodeId=${nodeId}`
    );
    return null;
  }
  return result.data;
}

/**
 * Post-BLE-only-provision tail: poll cloud for the node (no MQTT wait), then
 * apply timezone over the open BLE control session. Matches iOS: BLE setup
 * already finished; timezone is best-effort. Call after proxy so config exists.
 */
export async function finalizeBleNode(
  user: ESPCDFUser,
  nodeId: string,
  bleSession: BleControlSession,
  getNodeDetails: (id: string) => Promise<ESPCDFNode | null | undefined>
): Promise<ESPCDFNode | null> {
  let node = await waitForNode(getNodeDetails, nodeId);
  if (!node) {
    return null;
  }

  try {
    const tzResult = await applyBleNodeTimezone(user, nodeId, node, (payload) =>
      bleSession.sendData(payload)
    );
    node = tzResult.node;
    if (!tzResult.timezoneApplied) {
      console.warn(
        `${LOG_PREFIX} BLE timezone set did not succeed; nodeId=`,
        nodeId
      );
    }
  } catch (tzError) {
    markProvisionTimezoneFailed(nodeId);
    console.error(`${LOG_PREFIX} Timezone setup failed (non-blocking):`, tzError);
  }

  return node;
}
