/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */


import {
    ESPCDFCreateGroupRequest,
    ESPCDFGroup,
    ESPCDFUser,
    ESPCDFUserInfo,
    ESPCDFGroupSharingRequest,
    ESPCDFProvisioningDevice,
    ESPCDFAPIDataResponse,
    ESPCDFPaginatedAPIResponse,
    ESPCDFNode,
    ESPCDFUserOperation,
    ESPCDFAPIResponse,
    ESPCDFSubscribeToNodeUpdatesRequestParams,
    ESPCDFAssumeRoleRequest,
    ESPCDFAssumeRoleResponse,
} from "@store";
import { mirrorSessionPopOnRaw } from "@shared/utils/bleControl/provision";
import { mapNodeUpdateDataToEvent } from "@shared/utils/subscriptionHelper";
import { getSessionId, isSessionActive } from "@shared/utils/userSession";
import { ESPRMUser, ESPSecurity, ESPTransport, ESPRMEventType, UserCustomDataRequest, ESPGroupSharingRequest, ESPRMGroup, ESPRMBase, ESPNodeUpdateData, ESPSessionEndedData } from "@espressif/rainmaker-base-sdk";
import { ESPRMBaseAdaptorIdentifier } from "../constants";
import { syncHomeWithNodes as esprmSyncHomeWithNodes, setCurrentHome as esprmSetCurrentHome, createHome as esprmCreateHome } from "../groupSync";
import { addDeviceProvision } from "../addDeviceProvision";
import { addOnNetworkDeviceProvision } from "../addOnNetworkDeviceProvision";
import { subscribableSdkNodes } from "../utils/subscribableNodes";
import { addBleOnlyDeviceProvision } from "../addBleOnlyDeviceProvision";
import { transformToESPCDFGroup } from "./transformToESPCDFGroup";
import { transformToESPCDFGroupSharingRequest } from "./transformToESPCDFGroupSharingRequest";
import { transformToESPCDFProvisioningDevice } from "./transformToESPCDFProvisioningDevice";
import { transformToESPCDFNode } from "./transformToESPCDFNode";

/**
 * Transforms ESPRMUser from the RainMaker SDK to ESPCDFUser format.
 *
 * This utility converts the SDK user object to the CDF user format with:
 * - User info (id, name, email, nickname, phone)
 * - Operations wrapper that delegates to ESPRMUser methods
 * - Raw reference to the original ESPRMUser
 * @param esprmUser - The ESPRMUser instance from the SDK
 * @param identifier - The adaptor identifier
 * @param cdfContext - Optional CDF context for operations
 * @returns ESPCDFUser instance with all required operations
 */
export function transformToESPCDFUser(
    esprmUser: ESPRMUser | null,
): ESPCDFUser {
    if (!esprmUser) {
        throw new Error("ESPRMUser is required for transformation");
    }

    const getUserInfoFromESPRMUser = async (
        withCustomData = false,
    ): Promise<ESPCDFUserInfo & { customData?: Record<string, any> }> => {
        try {
            // Try to get user info via the SDK method
            const userInfo = await esprmUser.getUserInfo(withCustomData);
            return {
                id: userInfo.userId,
                name: userInfo.name || '',
                email: userInfo.username || '',
                nickname: userInfo.name || undefined,
                phone: userInfo.phoneNumber || undefined,
                ...(userInfo.customData && { customData: userInfo.customData }),
            }
        } catch (error) {
            throw error;
        }
    };

    /**
     * Custom data carried by the initial `GET user2?custom_data=true`, consumed by
     * the first `getCustomData()` call so login does not also issue
     * `GET user/custom_data`. Later calls go to the network as before.
     */
    let initialCustomData: Promise<Record<string, any> | undefined> | null = null;

    // Initial user info: the id comes from the stored id token so it is known
    // before the profile call answers (the CDF keys its disk snapshot by it);
    // the rest is populated asynchronously. Read the static off the instance's
    // own class: the Matter SDK is loaded through the base SDK's CommonJS entry
    // while app code gets the ESM entry, so `ESPRMUser` here can be a different
    // copy of the class from the one that constructed `esprmUser`.
    const initialUserInfo: ESPCDFUserInfo = {
        id: (esprmUser.constructor as typeof ESPRMUser).userId ?? '',
        name: '',
        email: '',
    };

    const subscribedNodeIdList: string[] = [];
    const sessionId = getSessionId();
    let latestOnNodeUpdate: ESPCDFSubscribeToNodeUpdatesRequestParams["onNodeUpdate"];

    /**
     * One handler for the life of this transformer, so a repeat subscribe adds
     * no second callback to the channels' per-node sets.
     */
    const handleNodeUpdate = (update: ESPNodeUpdateData) => {
        // Every `endUserSession` caller logs out or creates a new transformer,
        // so updates that arrive after the session ends have no reader.
        if (!isSessionActive(sessionId)) return;
        latestOnNodeUpdate?.(mapNodeUpdateDataToEvent(update));
    };

    // Create operations object that wraps ESPRMUser methods
    const operations: ESPCDFUserOperation = {
        async getUserInfo(): Promise<ESPCDFAPIDataResponse<ESPCDFUserInfo>> {
            const userInfo = await getUserInfoFromESPRMUser();
            return {
                status: "success",
                description: "User info fetched successfully",
                data: userInfo,
            };
        },

        async updateUserInfo(userInfo: ESPCDFUserInfo): Promise<ESPCDFAPIResponse> {
            // ESPRMUser doesn't have a direct updateUserInfo method
            // We'll update name if provided
            if (userInfo.name) {
                return await esprmUser.updateName(userInfo.name);
            }
            // Note: Other fields might need separate SDK methods if available
            return {
                status: "success",
                description: "User info updated successfully",
            };
        },

        async getCustomData(): Promise<any> {
            if (initialCustomData) {
                const pending = initialCustomData;
                initialCustomData = null;
                const customData = await pending;
                if (customData) return customData;
            }
            return await esprmUser.getCustomData();
        },

        async setCustomData(customData: UserCustomDataRequest): Promise<void> {
            // ESPRMUser might have custom data methods
            const rawUser = esprmUser;
            await rawUser.setCustomData(customData);
        },

        async changePassword(oldPassword: string, newPassword: string): Promise<ESPCDFAPIResponse> {
            return await esprmUser.changePassword(oldPassword, newPassword);
        },

        async updateName(name: string): Promise<ESPCDFAPIResponse> {
            return await esprmUser.updateName(name);
        },

        async requestAccountDeletion(): Promise<ESPCDFAPIResponse> {
            return await esprmUser.requestAccountDeletion();
        },

        async confirmAccountDeletion(code: string): Promise<ESPCDFAPIResponse> {
            return await esprmUser.confirmAccountDeletion(code);
        },

        async registerForNotification(platform: string, deviceToken: string): Promise<ESPCDFAPIDataResponse> {
            const response = await esprmUser.createPlatformEndpoint({
                platform: platform,
                deviceToken: deviceToken,
            });
            return {
                status: "success",
                description: "Notification endpoint created successfully",
                data: response,
            };
        },

        async unregisterForNotification(deviceToken: string): Promise<ESPCDFAPIResponse> {
            return await esprmUser.deleteEndpoint(deviceToken, "");
        },

        async getIssuedGroupSharingRequests(): Promise<ESPCDFPaginatedAPIResponse<ESPCDFGroupSharingRequest[]>> {
            const response = await esprmUser.getIssuedGroupSharingRequests();

            // Transform sharedRequests object (keyed by status) to unified entities
            let transformedSharedRequests: ESPCDFGroupSharingRequest[] = [];
            if (response?.sharedRequests) {
                transformedSharedRequests = response.sharedRequests.map((req: ESPGroupSharingRequest) =>
                    transformToESPCDFGroupSharingRequest(req)
                );
            }

            // Transform fetchNext if it exists
            let transformedFetchNext: (() => Promise<any>) | undefined;
            if (response?.fetchNext) {
                transformedFetchNext = async () => {
                    const nextResponse = await response.fetchNext?.();
                    let nextTransformedSharedRequests: ESPCDFGroupSharingRequest[] = [];
                    if (nextResponse?.sharedRequests) {
                        nextTransformedSharedRequests = nextResponse.sharedRequests.map((req: ESPGroupSharingRequest) =>
                            transformToESPCDFGroupSharingRequest(req)
                        );
                    }
                    return {
                        status: "success",
                        description: "Issued group sharing requests fetched successfully",
                        data: nextTransformedSharedRequests,
                        pagination: {
                            fetchNext: nextResponse?.fetchNext,
                            hasNext: nextResponse?.hasNext || false,
                        }
                    };
                };
            }

            return {
                status: "success",
                description: "Issued group sharing requests fetched successfully",
                data: transformedSharedRequests,
                pagination: {
                    fetchNext: transformedFetchNext,
                    hasNext: response?.hasNext || false,
                }
            };
        },

        async getReceivedGroupSharingRequests(): Promise<ESPCDFPaginatedAPIResponse<ESPCDFGroupSharingRequest[]>> {
            const response = await esprmUser.getReceivedGroupSharingRequests();

            // Transform sharedRequests object (keyed by status) to unified entities
            let transformedSharedRequests: ESPCDFGroupSharingRequest[] = [];
            if (response?.sharedRequests) {
                transformedSharedRequests = response.sharedRequests.map((req: ESPGroupSharingRequest) =>
                    transformToESPCDFGroupSharingRequest(req)
                );
            }

            // Transform fetchNext if it exists
            let transformedFetchNext: (() => Promise<any>) | undefined;
            if (response?.fetchNext) {
                transformedFetchNext = async () => {
                    const nextResponse = await response.fetchNext?.();
                    let nextTransformedSharedRequests: ESPCDFGroupSharingRequest[] = [];
                    if (nextResponse?.sharedRequests) {
                        nextTransformedSharedRequests = nextResponse.sharedRequests.map((req: ESPGroupSharingRequest) =>
                            transformToESPCDFGroupSharingRequest(req)
                        );
                    }
                    return {
                        status: "success",
                        description: "Received group sharing requests fetched successfully",
                        data: nextTransformedSharedRequests,
                        pagination: {
                            fetchNext: nextResponse?.fetchNext,
                            hasNext: nextResponse?.hasNext || false,
                        }
                    };
                };
            }

            return {
                status: "success",
                description: "Received group sharing requests fetched successfully",
                data: transformedSharedRequests,
                pagination: {
                    fetchNext: transformedFetchNext,
                    hasNext: response?.hasNext || false,
                }
            };
        },

        async logout(): Promise<void> {
            await esprmUser.logout();
        },
        async setTimeZone(timezone: string): Promise<ESPCDFAPIResponse> {
            return await esprmUser.setTimeZone(timezone);
        },
        async createGroup(data: ESPCDFCreateGroupRequest): Promise<ESPCDFGroup> {
            const group = await esprmUser.createGroup(data);
            return transformToESPCDFGroup(group, esprmUser, ESPRMBaseAdaptorIdentifier);
        },
        async searchESPBLEDevices(customerId: number): Promise<ESPCDFProvisioningDevice[]> {
            const devices = await esprmUser.searchESPBLEDevices(customerId);
            return devices.map((device: any) => transformToESPCDFProvisioningDevice(device));
        },
        async searchESPDevices(devicePrefix: string, transport: string): Promise<ESPCDFProvisioningDevice[]> {
            const devices = await esprmUser.searchESPDevices(devicePrefix, transport as ESPTransport);
            return devices.map((device: any) => transformToESPCDFProvisioningDevice(device));
        },
        async createProvisioningDevice(
            name: string,
            transport: string,
            security?: number,
            proofOfPossession?: string,
            softAPPassword?: string,
            username?: string
        ): Promise<ESPCDFProvisioningDevice> {
            const espDevice = await esprmUser.createESPDevice(
                name,
                transport as ESPTransport,
                security as ESPSecurity,
                proofOfPossession,
                softAPPassword,
                username
            );
            const cdfDevice = transformToESPCDFProvisioningDevice(espDevice);
            if (proofOfPossession?.trim()) {
                mirrorSessionPopOnRaw(cdfDevice._raw, proofOfPossession);
            }
            return cdfDevice;
        },
        async getGroupById(groupId: string, options: Record<string, any>): Promise<any> {
            const getGroupByIdRequest = {
                id: groupId,
                withNodeDetails: options.withNodeDetails || false,
                withSubGroups: options.withSubGroups || false,
            };
            return await esprmUser.getGroupById(getGroupByIdRequest);
        },
        async subscribeToEvent(event: string, callback: (event: any) => void): Promise<void> {
            esprmUser.subscribe(event as ESPRMEventType, callback);
        },
        async unsubscribeFromEvent(event: string, callback: (event: any) => void): Promise<void> {
            esprmUser.unsubscribe(event as ESPRMEventType, callback);
        },
        async setMultipleNodesParams(payload: { nodeId: string; payload: any }[]): Promise<any> {
            return await esprmUser.setMultipleNodesParams(payload);
        },
        async getGroups(): Promise<ESPCDFPaginatedAPIResponse<ESPCDFGroup[]>> {
            const getGroupsParams = { withNodeList: true, withSubGroups: true };
            const groupsResponse = await esprmUser.getGroups(getGroupsParams);
            const groups = groupsResponse.groups || [];
            const cdfGroups: ESPCDFGroup[] = groups.map((group: ESPRMGroup) =>
                transformToESPCDFGroup(group, esprmUser, ESPRMBaseAdaptorIdentifier)
            );

            // Recursive wrapper function to maintain transformation across all pagination calls
            const wrapFetchNext = (sdkFetchNext: (() => Promise<any>) | undefined): (() => Promise<ESPCDFPaginatedAPIResponse<ESPCDFGroup[]>>) | undefined => {
                if (!sdkFetchNext) {
                    return undefined;
                }
                return async () => {
                    const nextGroupsResponse = await sdkFetchNext();
                    const nextGroups = nextGroupsResponse?.groups || [];
                    const nextCdfGroups: ESPCDFGroup[] = nextGroups.map((group: ESPRMGroup) =>
                        transformToESPCDFGroup(group, esprmUser, ESPRMBaseAdaptorIdentifier)
                    );
                    return {
                        data: nextCdfGroups,
                        pagination: {
                            hasNext: nextGroupsResponse?.hasNext || false,
                            fetchNext: wrapFetchNext(nextGroupsResponse?.fetchNext)
                        }
                    } as ESPCDFPaginatedAPIResponse<ESPCDFGroup[]>;
                };
            };

            return {
                data: cdfGroups,
                pagination: {
                    hasNext: groupsResponse.hasNext || false,
                    fetchNext: wrapFetchNext(groupsResponse.fetchNext)
                }
            } as ESPCDFPaginatedAPIResponse<ESPCDFGroup[]>;
        },
        async getNodeDetails(nodeId: string): Promise<ESPCDFNode> {
            const node = await esprmUser.getNodeDetails(nodeId);
            return transformToESPCDFNode(node);
        },
        async getAccessToken(): Promise<string> {
            return await ESPRMUser.getAccessToken();
        },
        async syncHomeWithNodes(user, callbacks) {
            return esprmSyncHomeWithNodes(user as ESPCDFUser, callbacks);
        },
        async setCurrentHome(user, callbacks, home) {
            return esprmSetCurrentHome(user as ESPCDFUser, callbacks, home);
        },
        async createHome(params, callbacks) {
            const newHome = await esprmCreateHome(esprmUser, params);
            const cdfHome = transformToESPCDFGroup(newHome, esprmUser, ESPRMBaseAdaptorIdentifier);
            callbacks.addGroup(cdfHome);
            return cdfHome;
        },
        async addDevice(user, params, callbacks) {
            return addDeviceProvision(user as ESPCDFUser, params, callbacks);
        },
        async addOnNetworkDevice(user, params, callbacks) {
            return addOnNetworkDeviceProvision(user as ESPCDFUser, params, callbacks);
        },
        async addBleOnlyDevice(user, params, callbacks) {
            return addBleOnlyDeviceProvision(user as ESPCDFUser, params, callbacks);
        },

        async subscribeToNodeUpdates(params: ESPCDFSubscribeToNodeUpdatesRequestParams): Promise<void> {
            latestOnNodeUpdate = params.onNodeUpdate ?? latestOnNodeUpdate;
            const subscriptionManager = ESPRMBase.subscriptionManager;
            const sdkNodes = subscribableSdkNodes(params.nodeList, "[transformToESPCDFUser]");

            await subscriptionManager.subscribeToAllNodes(sdkNodes, handleNodeUpdate);
            subscribedNodeIdList.length = 0;
            subscribedNodeIdList.push(...sdkNodes.map((node) => node.id));
        },

        async unsubscribeFromNodeUpdates(): Promise<void> {
            for (const nodeId of subscribedNodeIdList) {
                await ESPRMBase.subscriptionManager.unsubscribeFromNode(nodeId);
            }
            subscribedNodeIdList.length = 0;
        },

        async assumeRole(request: ESPCDFAssumeRoleRequest): Promise<ESPCDFAssumeRoleResponse> {
            return await esprmUser.assumeRole(request);
        },

        /**
         * Sends a command-response request via the RainMaker SDK.
         * @param params - SDK `ESPCmdRespSendRequest` payload (typed at the call site via `T`).
         * @returns SDK send response (includes `requestId`).
         */
        async createCmdRespRequest<T>(params: T): Promise<T> {
            return (await esprmUser.createCmdRespRequest(
                params as Parameters<ESPRMUser["createCmdRespRequest"]>[0],
            )) as T;
        },

        /**
         * Looks up command-response request(s) by id via the RainMaker SDK.
         * @param requestId - Request id returned by {@link createCmdRespRequest}.
         * @param nodeId - Optional node id to narrow the lookup.
         * @returns SDK request list (typed at the call site via `T`).
         */
        async getCmdRespRequestById<T>(requestId: string, nodeId?: string): Promise<T> {
            return (await esprmUser.getCmdRespRequestById(requestId, nodeId)) as T;
        },

        /**
         * Lists uploaded files for the current user via the RainMaker SDK.
         * @param params - Optional SDK `ESPFileListParams` filters.
         * @returns SDK paginated file result (typed at the call site via `T`).
         */
        async getFiles<T>(params?: T): Promise<T> {
            return (await esprmUser.getFiles(
                params as Parameters<ESPRMUser["getFiles"]>[0],
            )) as T;
        },

        /**
         * Fetches a single uploaded file by id via the RainMaker SDK.
         * @param fileId - File id to look up.
         * @param params - Optional SDK lookup params.
         * @returns SDK `ESPFile` (or null), typed at the call site via `T`.
         */
        async getFileById<T>(fileId: string, params?: T): Promise<T> {
            return (await esprmUser.getFileById(
                fileId,
                params as Parameters<ESPRMUser["getFileById"]>[1],
            )) as T;
        },
    };

    // Create ESPCDFUser instance
    const cdfUser = new ESPCDFUser({
        userInfo: initialUserInfo,
        operations: operations,
        _raw: esprmUser,
        identifier: ESPRMBaseAdaptorIdentifier,
    });

    // The SDK clears its tokens on a 401 or a rejected refresh. Tell the CDF so
    // the stores empty and the app leaves the signed-in screens. A logout
    // already does both itself.
    esprmUser.subscribe(ESPRMEventType.sessionEnded, (data: ESPSessionEndedData) => {
        if (data?.reason !== "logout") {
            cdfUser.sessionEnded(data?.reason ?? "unauthorized");
        }
    });

    // Fetch and update user info asynchronously. One call carries custom data
    // as well, so the first getCustomData() can be served from it.
    const initialUserInfo$ = getUserInfoFromESPRMUser(true);
    // Never rejects: a failed user-info call just means a normal custom-data GET later.
    initialCustomData = initialUserInfo$.then((userInfo) => userInfo.customData, () => undefined);
    initialUserInfo$
        .then(({ customData, ...userInfo }) => {
            cdfUser.userInfo = { ...userInfo, id: userInfo.id || initialUserInfo.id };
            if (customData && cdfUser.customData === undefined) {
                cdfUser.customData = customData;
            }
        })
        .catch((error) => {
            console.error("[transformToESPCDFUser] Failed to fetch initial user info:", error);
        });

    return cdfUser;
}