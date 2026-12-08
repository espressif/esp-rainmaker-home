/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { ESPRMNode } from "@espressif/rainmaker-base-sdk";
import type {
  ESPCDFNode,
  ESPCDFSnapshotNode,
} from "@espressif/rainmaker-base-cdf";
import { getFeatures } from "@config/features.config";
import { bleMetadataOf } from "@shared/utils/bleControl";
import { transformToESPCDFNode } from "@sdk-adaptors/ESPRMBase/transformers/transformToESPCDFNode";

/**
 * The CDF snapshot's `restoreNode`: builds a live node for a saved node that
 * can be controlled over BLE, with the SDK's own node constructor and the
 * adaptor's normal transform. Its controls then go straight to the SDK, which
 * routes to BLE, instead of waiting for the first cloud sync.
 *
 * The node has no transports of its own; BLE discovery adds `ble` when the
 * device is seen. Cloud reporting is unchanged: the SDK reports when online.
 * @param saved - Node as saved in the CDF snapshot.
 * @returns A live node, or `undefined` to keep the default restore.
 */
export function restoreBleNodeFromSnapshot(
  saved: ESPCDFSnapshotNode,
): ESPCDFNode | undefined {
  if (!getFeatures().bleControl) return undefined;
  if (!saved.nodeConfig || !bleMetadataOf(saved)) {
    return undefined;
  }
  const sdkNode = new ESPRMNode({
    id: saved.id,
    type: saved.type,
    isPrimaryUser: saved.isPrimaryUser,
    connectivityStatus: saved.connectivityStatus,
    nodeConfig: {
      configVersion: saved.nodeConfig.configVersion,
      attributes: saved.nodeConfig.attributes,
      info: saved.nodeConfig.info,
      devices: saved.devices.map((device) => ({
        ...device,
        params: device.params.map((param) => ({
          ...param,
          deviceName: device.name,
        })),
      })),
      services: saved.services.map((service) => ({
        ...service,
        params: service.params.map((param) => ({
          ...param,
          serviceName: service.name,
        })),
      })),
    },
    tags: saved.tags,
    role: saved.role,
    metadata: saved.metadata,
    transportOrder: saved.transportOrder ?? [],
    availableTransports: {},
  } as unknown as ConstructorParameters<typeof ESPRMNode>[0]);
  return transformToESPCDFNode(sdkNode);
}
