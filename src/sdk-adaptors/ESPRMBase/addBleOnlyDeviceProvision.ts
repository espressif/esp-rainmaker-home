/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ESPCDFUser,
  ESPCDFNode,
  GroupStoreCallbacks,
  AddBleOnlyDeviceParams,
} from "@store";
import {
  ESPCDF,
  ESPCDFBleControlProgressMessages,
  ESPCDFOnNetworkProgressMessages,
  ESPCDFProvisionResponseStatus,
  handleNodeTransportUpdate,
} from "@store";
import {
  buildNodeProxyBody,
  ChallengeResponseHelper,
  Endpoint,
  ESPRMNode,
  ESPTransportMode,
  StatusMessage,
} from "@espressif/rainmaker-base-sdk";
import { base64ToUint8Array, uint8ArrayToBase64 } from "@shared/utils/common";
import {
  BLE_CONTROL_METADATA_KEY,
  PROVISION_SETUP_PROGRESS_MESSAGES,
} from "@shared/utils/constants";
import { bleMetadataOf, writeBleMetadata } from "@shared/utils/bleControl";
import ESPProvModule from "@native-adaptors/interfaces/ESPProvInterface";
import {
  getSession,
  getBleControlSession,
  type BleControlSession,
} from "@native-adaptors/implementations/ESPBleControlAdapter";
import { finalizeBleNode } from "./finalizeBleNode";

const LOG_PREFIX = "[addBleOnlyDeviceProvision]";

type ProvisioningDevice = AddBleOnlyDeviceParams["provisioningDevice"];
type OnProgress = AddBleOnlyDeviceParams["onProgress"];
type SendData = (endpoint: string, data: string) => Promise<string>;

/** Progress text and errors for each signed payload sent to the cloud proxy. */
const SIGNED_REPORTS = {
  config: {
    documentType: "config" as const,
    fetching: ESPCDFBleControlProgressMessages.FETCHING_CONFIG,
    reporting: ESPCDFBleControlProgressMessages.REPORTING_CONFIG,
    readError: "Failed to read device configuration over BLE",
    invalidError: "Invalid configuration response from device",
  },
  initparams: {
    documentType: "params" as const,
    fetching: ESPCDFBleControlProgressMessages.FETCHING_PARAMS,
    reporting: ESPCDFBleControlProgressMessages.REPORTING_PARAMS,
    readError: "Failed to read device parameters over BLE",
    invalidError: "Invalid parameters response from device",
  },
} as const;

/**
 * Maps the node to the user with challenge-response: the cloud issues a
 * challenge, the node signs it over the provisioning session, and the app
 * sends the signed answer back to the cloud.
 * @returns Node id confirmed by the cloud
 */
async function associateNode(
  ops: ProvisioningDevice["operations"],
  sendData: SendData,
  groupId: string | undefined,
  onProgress: OnProgress
): Promise<string> {
  onProgress?.({
    status: ESPCDFProvisionResponseStatus.ON_PROGRESS,
    description: ESPCDFOnNetworkProgressMessages.INITIATING_NODE_ASSOCIATION,
  });
  const mappingResponse = await ops.initiateUserNodeMapping(
    groupId ? { group_id: groupId } : {}
  );
  const challenge = mappingResponse?.challenge;
  const requestId = mappingResponse?.request_id;
  if (!challenge || !requestId) {
    throw new Error("Cloud did not return a challenge / request id");
  }

  onProgress?.({
    status: ESPCDFProvisionResponseStatus.ON_PROGRESS,
    description: ESPCDFOnNetworkProgressMessages.SENDING_CHALLENGE_TO_DEVICE,
  });
  const challengePayload =
    ChallengeResponseHelper.createChallengeRequest(challenge);
  const responseStr = await sendData(
    Endpoint.CHALLENGE_RESPONSE,
    uint8ArrayToBase64(challengePayload)
  );
  const deviceResponse = ChallengeResponseHelper.parseAndValidateDeviceResponse(
    base64ToUint8Array(responseStr)
  );
  if (
    !deviceResponse.success ||
    !deviceResponse.nodeId ||
    !deviceResponse.signedChallenge
  ) {
    throw new Error(deviceResponse.error || "Invalid challenge response from device");
  }

  onProgress?.({
    status: ESPCDFProvisionResponseStatus.ON_PROGRESS,
    description: ESPCDFOnNetworkProgressMessages.VERIFYING_NODE_ASSOCIATION,
  });
  const verifyBody: Record<string, string> = {
    request_id: requestId,
    challenge_response: deviceResponse.signedChallenge,
    node_id: deviceResponse.nodeId,
  };
  if (groupId) {
    verifyBody.group_id = groupId;
  }
  const verificationResponse = await ops.verifyUserNodeMapping(
    verifyBody as Parameters<typeof ops.verifyUserNodeMapping>[0]
  );
  if (
    !verificationResponse ||
    verificationResponse.status !== StatusMessage.SUCCESS
  ) {
    throw new Error("Node association verification failed");
  }

  const nodeId = deviceResponse.nodeId;
  onProgress?.({
    status: ESPCDFProvisionResponseStatus.SUCCEED,
    description: ESPCDFOnNetworkProgressMessages.USER_NODE_MAPPING_SUCCEED,
    data: { nodeId },
  });
  return nodeId;
}

/**
 * PoP of the open provisioning session. Native iOS writes
 * `device.proofOfPossession` (the Sec2 session PoP) into metadata, so read the
 * same string from the native module first, not the route popCode.
 * @returns Native session PoP, else the JS device PoP, else the caller's PoP
 */
async function readSessionPop(
  provisioningDevice: ProvisioningDevice,
  pop: string | undefined
): Promise<string> {
  let nativePop = "";
  try {
    nativePop = (await ESPProvModule.getProofOfPossession(provisioningDevice.name)).trim();
  } catch {
    // Older native builds have no getter; fall back below.
  }
  const devicePop = String(
    (provisioningDevice._raw as { proofOfPossession?: string } | undefined)
      ?.proofOfPossession ?? "",
  ).trim();
  return nativePop || devicePop || (pop ?? "").trim();
}

/**
 * Reads one node-signed payload over BLE control and posts it to the cloud
 * proxy (`user/nodes/{nodeId}/proxy/<kind>`).
 */
async function reportSignedPayload(
  bleSession: BleControlSession,
  sdkNode: ESPRMNode,
  kind: keyof typeof SIGNED_REPORTS,
  onProgress: OnProgress
): Promise<void> {
  const report = SIGNED_REPORTS[kind];
  onProgress?.({
    status: ESPCDFProvisionResponseStatus.ON_PROGRESS,
    description: report.fetching,
  });
  const raw = await bleSession.getData(
    { type: report.documentType },
    { signed: true },
  );
  if (!raw) {
    throw new Error(report.readError);
  }
  const body = buildNodeProxyBody(raw);
  if (!body) {
    throw new Error(report.invalidError);
  }
  onProgress?.({
    status: ESPCDFProvisionResponseStatus.ON_PROGRESS,
    description: report.reporting,
  });
  await sdkNode.proxy.report(kind, body.node_payload, body.signature);
}

/**
 * Sends the node's signed config and params to the cloud, then stores the BLE
 * name and PoP in `metadata.ble`.
 */
async function reportNodeToCloud(
  nodeId: string,
  deviceName: string,
  pop: string,
  bleSession: BleControlSession,
  onProgress: OnProgress
): Promise<void> {
  // Proxy by node id (same as native). Do not wait on getNodeDetails — a
  // just-associated BLE-only node may have no cloud config yet.
  const sdkNode = new ESPRMNode({
    id: nodeId,
    transportOrder: [],
    availableTransports: {},
  });
  await reportSignedPayload(bleSession, sdkNode, "config", onProgress);
  await reportSignedPayload(bleSession, sdkNode, "initparams", onProgress);

  onProgress?.({
    status: ESPCDFProvisionResponseStatus.ON_PROGRESS,
    description: ESPCDFBleControlProgressMessages.UPDATING_METADATA,
  });
  await sdkNode.updateMetadata({
    [BLE_CONTROL_METADATA_KEY]: { name: deviceName, pop },
  });
}

/**
 * Adds the `ble` transport for the node, which is still in BLE range
 * after provisioning.
 */
function addBleTransport(nodeId: string, deviceName: string, pop: string): void {
  const metadata: Record<string, string> = { name: deviceName };
  if (pop) {
    metadata.pop = pop;
  }
  handleNodeTransportUpdate(
    ESPCDF.instance,
    nodeId,
    { type: ESPTransportMode.ble, metadata },
    "add",
  );
}

/**
 * BLE-only add-device flow: chal-resp mapping (no Wi-Fi), cloud proxy sync,
 * metadata, timezone over the provisioning session.
 */
export async function addBleOnlyDeviceProvision(
  user: ESPCDFUser,
  params: AddBleOnlyDeviceParams,
  callbacks: GroupStoreCallbacks
): Promise<ESPCDFNode | null> {
  const { provisioningDevice, groupId, pop, onProgress } = params;
  const ops = provisioningDevice.operations;
  const deviceName = provisioningDevice.name;
  const sendData: SendData = (endpoint, data) => ops.sendData(endpoint, data);

  const nodeId = await associateNode(ops, sendData, groupId, onProgress);
  const sessionPop = await readSessionPop(provisioningDevice, pop);

  await getSession(nodeId, deviceName);
  const bleSession = getBleControlSession(deviceName);
  await reportNodeToCloud(nodeId, deviceName, sessionPop, bleSession, onProgress);

  onProgress?.({
    status: ESPCDFProvisionResponseStatus.SUCCEED,
    description: ESPCDFBleControlProgressMessages.SETUP_COMPLETE,
    data: { nodeId },
  });
  onProgress?.({
    status: ESPCDFProvisionResponseStatus.ON_PROGRESS,
    description: PROVISION_SETUP_PROGRESS_MESSAGES.UPDATING_NODE_TIMEZONE,
  });

  const node = await finalizeBleNode(
    user,
    nodeId,
    bleSession,
    (id) => user.getNodeDetails(id)
  );
  if (!node) {
    console.error(
      `${LOG_PREFIX} Node not available after BLE-only provision; nodeId=${nodeId}`
    );
    return null;
  }

  // Cloud metadata may come back without the PoP; keep the one this session used.
  if (sessionPop && !bleMetadataOf(node)?.pop) {
    writeBleMetadata(node, { name: deviceName, pop: sessionPop });
  }

  try {
    await bleSession.disconnect();
  } catch (disconnectError) {
    console.error(
      `${LOG_PREFIX} BLE control disconnect failed; nodeId=${nodeId}`,
      disconnectError
    );
  }

  callbacks.addNodesToGroup(groupId, [node]);
  if (deviceName) {
    addBleTransport(nodeId, deviceName, sessionPop);
  }
  return node;
}