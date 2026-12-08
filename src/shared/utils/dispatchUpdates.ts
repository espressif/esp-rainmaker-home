/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Multi-node scene/schedule writes through CDF entities. BLE-only nodes use the
 * service param per node; others batch through {@link ESPCDFUser.setMultipleNodesParams}.
 */

import { isBleOnlyNode } from "@shared/utils/bleControl";
import type { NodeResultRow, NodeResultsResponse } from "@shared/utils/device";
import {
  NODE_CMD_STATUS_FAILURE,
  NODE_CMD_STATUS_SUCCESS,
} from "@shared/utils/constants";
import {
  ESPCDF,
  type ESPCDFNode,
  type ESPCDFServiceParam,
  type ESPSDKAdaptorAPIResponse,
} from "@store";

/**
 * One node in a {@link dispatchUpdate} batch: id plus the service/param envelope
 * the adaptors already build for `setMultipleNodesParams` (scenes, schedules, etc.).
 */
export type NodeUpdatePayload = {
  nodeId: string;
  payload: Record<string, unknown>;
};

/** Normalized per-node command outcome. */
type NodeRow = { node_id: string; status: string };

/** Result of a small parser: value or a short error message. */
type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Resolves the live {@link ESPCDFNode} for an id from the CDF node store.
 * @param nodeId - RainMaker node id.
 * @returns The node instance, or `undefined` when the store has no match.
 */
const getNode = (nodeId: string): ESPCDFNode | undefined => {
  const store = ESPCDF.instance?.nodeStore;
  return store?.getNodeById?.(nodeId) ?? store?.nodesByIDMap?.[nodeId];
};

/**
 * Returns the logged-in CDF user used for cloud multi-node writes.
 * @returns Active {@link ESPCDFUser}, or `undefined` when no session is loaded.
 */
const activeUser = () => ESPCDF.instance?.userStore?.user;

/**
 * Locates a service list param on a CDF node (e.g. Scenes or Schedules).
 * @param node - Target CDF node.
 * @param serviceType - RainMaker service type string.
 * @param paramType - RainMaker param type string.
 * @returns Matching param entity, or `undefined`.
 */
const findServiceParam = (
  node: ESPCDFNode,
  serviceType: string,
  paramType: string,
): ESPCDFServiceParam | undefined =>
  node.services
    ?.find((service) => service.type === serviceType)
    ?.params?.find((entry) => entry.type === paramType);

/**
 * Normalizes a scenes or schedules list value from node state or cloud shape.
 * @param value - Raw param value (array or wrapped object).
 * @returns The list entries, or `undefined` when the shape is not recognized.
 */
export function normalizeScheduleSceneParamList(
  value: unknown,
): unknown[] | undefined {
  if (Array.isArray(value)) {
    return value;
  }
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  if (Array.isArray(record.Scenes)) {
    return record.Scenes;
  }
  if (Array.isArray(record.Schedules)) {
    return record.Schedules;
  }
  return undefined;
}

/**
 * Extracts the list-operation payload from one `setMultipleNodesParams` row.
 * Shape: `{ Schedule: [{ Schedules: <value> }] }` (scenes use the same nesting).
 * @param payload - Single-node batch payload from scene/schedule transformers.
 * @returns Parsed inner value, or an error when the envelope is invalid.
 */
const parseServiceParamValue = (
  payload: Record<string, unknown>,
): Parsed<unknown> => {
  const [serviceName] = Object.keys(payload ?? {});
  if (!serviceName) {
    return { ok: false, error: "payload has no service key" };
  }
  const wrapped = payload[serviceName];
  if (!Array.isArray(wrapped) || wrapped.length === 0) {
    return { ok: false, error: `service ${serviceName} has no param rows` };
  }
  const paramRow = wrapped[0];
  if (!paramRow || typeof paramRow !== "object") {
    return { ok: false, error: "first param row is not an object" };
  }
  const [paramName] = Object.keys(paramRow as object);
  if (!paramName) {
    return { ok: false, error: "param row has no param name" };
  }
  return { ok: true, value: (paramRow as Record<string, unknown>)[paramName] };
};

/**
 * Unwraps the row array from a multi-node write response.
 * @param response - Adaptor or SDK response (rows or `{ data: rows }`).
 * @returns The row list, possibly empty.
 */
const extractResultRows = (response: NodeResultsResponse): NodeResultRow[] =>
  Array.isArray(response) ? response : (response?.data ?? []);

/**
 * Coerces one adaptor row into the module's command-status shape.
 * @param row - Row from cloud or BLE path.
 * @returns Row with `node_id` and `status` (defaults to success).
 */
const normalizeRow = (row: NodeResultRow): NodeRow => ({
  node_id: row.node_id ?? "",
  status: row.status ?? NODE_CMD_STATUS_SUCCESS,
});

/**
 * Builds normalized rows for the nodes that were part of one write.
 * When the response carries no rows, every `nodeId` is treated as success.
 * @param response - Raw write response.
 * @param nodeIds - Node ids that were targeted.
 * @returns One {@link NodeRow} per row or per id when the body was empty.
 */
const toNodeRows = (
  response: unknown,
  nodeIds: readonly string[],
): NodeRow[] => {
  const rows = extractResultRows(response as NodeResultsResponse);
  if (rows.length === 0) {
    return successRows(nodeIds);
  }
  return rows.map(normalizeRow);
};

/**
 * Marks every listed node as succeeded (used when the adaptor omits row bodies).
 * @param nodeIds - Target node ids.
 * @returns Success rows for each id.
 */
const successRows = (nodeIds: readonly string[]): NodeRow[] =>
  nodeIds.map((node_id) => ({ node_id, status: NODE_CMD_STATUS_SUCCESS }));

/**
 * Marks every listed node as failed.
 * @param nodeIds - Target node ids.
 * @returns Failure rows for each id.
 */
const failureRows = (nodeIds: readonly string[]): NodeRow[] =>
  nodeIds.map((node_id) => ({ node_id, status: NODE_CMD_STATUS_FAILURE }));

/**
 * Whether updates for this node should use BLE service-param writes.
 * @param nodeId - RainMaker node id.
 * @returns `true` when {@link isBleOnlyNode} applies to the live CDF node.
 */
const usesBleRoute = (nodeId: string): boolean =>
  isBleOnlyNode(getNode(nodeId));

/**
 * Splits batch items into BLE and cloud buckets by routing rule.
 * @param items - Multi-node update payload from scene/schedule operations.
 * @returns `ble` items (per-node param) and `cloud` items (one batch call).
 */
const partitionByRoute = (
  items: readonly NodeUpdatePayload[],
): { ble: NodeUpdatePayload[]; cloud: NodeUpdatePayload[] } => ({
  ble: items.filter((item) => usesBleRoute(item.nodeId)),
  cloud: items.filter((item) => !usesBleRoute(item.nodeId)),
});

/**
 * Calls `setValue` on a CDF service param (operations wrapper or entity method).
 * @param param - Service param entity on the node.
 * @param value - New list or operation value.
 * @returns Whatever the param's `setValue` returns.
 * @throws When no `setValue` implementation exists.
 */
const invokeSetValue = (param: ESPCDFServiceParam, value: unknown) => {
  if (typeof param.operations?.setValue === "function") {
    return param.operations.setValue(value);
  }
  if (typeof param.setValue === "function") {
    return param.setValue(value);
  }
  throw new Error("Service param setValue unavailable");
};

/**
 * Sets one CDF service param via `setValue` (BLE, local, or cloud per transports on `_raw`).
 * @param nodeId - RainMaker node id.
 * @param serviceType - Service type (e.g. Schedule, Scenes).
 * @param paramType - Param type on that service.
 * @param value - Value to write (usually the list operation envelope).
 * @returns Adaptor/SDK result from `setValue`.
 * @throws When the node or param is missing, or `setValue` is unavailable.
 */
export async function updateServiceParam(
  nodeId: string,
  serviceType: string,
  paramType: string,
  value: unknown,
): Promise<unknown> {
  const node = getNode(nodeId);
  if (!node) {
    throw new Error(`CDF node ${nodeId} not found`);
  }
  const param = findServiceParam(node, serviceType, paramType);
  if (!param) {
    throw new Error(
      `Service param ${paramType} on ${serviceType} missing for node ${nodeId}`,
    );
  }
  return invokeSetValue(param, value);
}

/**
 * Sends cloud-routed nodes in a single `setMultipleNodesParams` call.
 * @param items - Rows for nodes that are not BLE-only.
 * @returns Per-node status rows; all failed when there is no user or the call throws.
 */
const writeCloudBatch = async (
  items: readonly NodeUpdatePayload[],
): Promise<NodeRow[]> => {
  const nodeIds = items.map((item) => item.nodeId);
  const user = activeUser();
  if (!user) {
    return failureRows(nodeIds);
  }
  try {
    const response = await user.setMultipleNodesParams([...items]);
    return toNodeRows(response, nodeIds);
  } catch {
    return failureRows(nodeIds);
  }
};

/**
 * Applies one BLE-routed node update through {@link updateServiceParam}.
 * @param item - Single-node batch row.
 * @param serviceType - Service type written on the node.
 * @param paramType - Param type written on the node.
 * @returns One success or failure row for `item.nodeId`.
 */
const writeBleNode = async (
  item: NodeUpdatePayload,
  serviceType: string,
  paramType: string,
): Promise<NodeRow[]> => {
  const { nodeId } = item;
  const parsed = parseServiceParamValue(item.payload);
  if (!parsed.ok) {
    return failureRows([nodeId]);
  }
  try {
    const response = await updateServiceParam(
      nodeId,
      serviceType,
      paramType,
      parsed.value,
    );
    return toNodeRows(response, [nodeId]);
  } catch {
    return failureRows([nodeId]);
  }
};

/**
 * Dispatches scene/schedule (or similar) multi-node updates.
 * BLE-only nodes write in parallel via service params; other nodes use one cloud batch.
 * @param payload - One row per target node (cloud batch envelope per row).
 * @param serviceType - Service type shared by every row (e.g. Schedule).
 * @param paramType - Param type shared by every row (e.g. Schedules).
 * @returns Flat list of `{ node_id, status }` rows. Empty `payload` returns `[]`.
 *   Blank `serviceType` or `paramType` marks every node failed.
 */
export async function dispatchUpdate(
  payload: NodeUpdatePayload[],
  serviceType: string,
  paramType: string,
): Promise<ESPSDKAdaptorAPIResponse> {
  if (payload.length === 0) {
    return [] as unknown as ESPSDKAdaptorAPIResponse;
  }
  if (!serviceType.trim() || !paramType.trim()) {
    return failureRows(payload.map((item) => item.nodeId)) as unknown as ESPSDKAdaptorAPIResponse;
  }

  const { ble, cloud } = partitionByRoute(payload);

  const tasks: Promise<NodeRow[]>[] = [
    ...(cloud.length > 0 ? [writeCloudBatch(cloud)] : []),
    ...ble.map((item) => writeBleNode(item, serviceType, paramType)),
  ];

  const rows = (await Promise.all(tasks)).flat();
  return rows as unknown as ESPSDKAdaptorAPIResponse;
}