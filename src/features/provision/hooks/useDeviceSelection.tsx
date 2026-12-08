/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { useMemo, useEffect, useState } from "react";
import { useRouter } from "expo-router";
import { useCDF } from "@shared/hooks/useCDF";
import { useScene } from "@context/scenes.context";
import { useSchedule } from "@context/schedules.context";
import { getDeviceActions } from "@features/scene/utils/sceneHelper";
import { sortByConnectivity } from "@shared/utils/eventDeviceSelection";
import type {
  DeviceSelectionData,
  ScheduleDeviceSelectionData,
} from "@src/types/global";
import type { ESPCDFNode, ESPCDFDevice } from "@store";
import {
  ESPRM_SCENES_SERVICE,
  ESPRM_SCHEDULES_SERVICE,
} from "@shared/utils/constants";
import { getFeatures } from "@config/features.config";
import { getDeviceDisplayName } from "@shared/utils/deviceDisplayName";
import { isRmneoStackSdkId } from "@config/sdk.identifiers";
import { parseBridgedChildParentNodeId } from "@shared/utils/matterLocalReachability";
import { mqttTransportUiState } from "@shared/state/mqttTransportUiState";
import { networkConnectivityState } from "@shared/state/networkConnectivityUiState";
import { getDeviceReachability } from "@shared/utils/device";

export type DeviceServiceType =
  | typeof ESPRM_SCENES_SERVICE
  | typeof ESPRM_SCHEDULES_SERVICE;
export type DeviceSelectionIdentifier = "scene" | "schedule";

/**
 * Hook for managing device selection logic in scene/schedule creation
 * @param identifier - "scene" or "schedule" to determine which context to use
 * @returns View model containing devices, handlers, and computed values
 */
export const useDeviceSelection = (
  identifier: DeviceSelectionIdentifier = "scene",
) => {
  const router = useRouter();
  const { store } = useCDF();

  // Get the appropriate context based on identifier
  const sceneContext = useScene();
  const scheduleContext = useSchedule();

  const context = identifier === "scene" ? sceneContext : scheduleContext;
  const activeAdaptorIdentifier = store.getActiveAdaptorIdentifier();
  const isClassicStack = !isRmneoStackSdkId(activeAdaptorIdentifier);
  const allowOfflineForSchedule =
    identifier === "schedule" && getFeatures().offlineDeviceSchedules;
  const serviceType =
    identifier === "scene" ? ESPRM_SCENES_SERVICE : ESPRM_SCHEDULES_SERVICE;
  const paramsRoute =
    identifier === "scene"
      ? "/(scene)/SceneDeviceParamsSelection"
      : "/(schedule)/ScheduleDeviceParamsSelection";

  const {
    checkDeviceDisabled,
    checkActionExists,
    setSelectedDevice,
    getActionValue,
    deleteAction,
  } = context;

  const [deviceData, setDeviceData] = useState<
    {
      node: ESPCDFNode;
      device: ESPCDFDevice;
      isMaxSceneReached: boolean;
    }[]
  >([]);

  // MobX: live discovery / MQTT / phone internet so Classic BLE eligibility updates.
  void mqttTransportUiState.connected;
  void networkConnectivityState.isConnectedToNetwork;
  const registeredTransports = store.subscriptionStore.registeredTransports;
  void store.nodeStore.nodesByIDMap;

  // Fetch support nodes with devices from home based on service type
  useEffect(() => {
    const home = store.getCurrentHome();
    if (!home) return;

    // Determine which function to call based on service type
    const fetchDevices = async () => {
      try {
        if (serviceType === ESPRM_SCENES_SERVICE) {
          if (!home.getSceneCapableDevices) return;
          const nextDeviceData = await home.getSceneCapableDevices();
          setDeviceData(nextDeviceData);
        } else if (serviceType === ESPRM_SCHEDULES_SERVICE) {
          if (!home.getScheduleCapableDevices) return;
          const nextDeviceData = await home.getScheduleCapableDevices();
          setDeviceData(nextDeviceData);
        }
      } catch (error) {
        console.error(`Error fetching ${serviceType} support nodes:`, error);
        setDeviceData([]);
      }
    };

    fetchDevices();
  }, [store, serviceType]);

  const getLiveReachability = (node: ESPCDFNode) => {
    const live = store.nodeStore.nodesByIDMap[node.id] ?? node;
    const parentNodeId = parseBridgedChildParentNodeId(live.id);
    return getDeviceReachability(
      live,
      registeredTransports[live.id],
      parentNodeId ? registeredTransports[parentNodeId] : undefined,
    );
  };

  const isNodeReachableForSelection = (node: ESPCDFNode) => {
    if (allowOfflineForSchedule) {
      return true;
    }
    if (isClassicStack) {
      return getLiveReachability(node).reachable;
    }
    return node.connectivityStatus?.isConnected || false;
  };

  /**
   * Builds device selection data from support nodes
   * Adds isSelected state based on current context (scene or schedule).
   * Not memoized: reachability reads MobX state (transports, MQTT, phone
   * network) during render, so the observer must re-run it on every render.
   */
  const devices = (() => {
    if (!deviceData.length) return [];

    const isOnline = (node: ESPCDFNode) => {
      if (isClassicStack) {
        return getLiveReachability(node).reachable;
      }
      return node.connectivityStatus?.isConnected ?? false;
    };

    // Add isSelected state to each device
    if (identifier === "schedule") {
      const allDevices: ScheduleDeviceSelectionData[] = deviceData.map(
        (item) => ({
          node: item.node,
          device: item.device,
          isSelected: checkActionExists(item.node.id, item.device.name).exist,
          isMaxScheduleReached: item.isMaxSceneReached,
        }),
      );
      return sortByConnectivity(allDevices, (item) => isOnline(item.node));
    } else {
      const allDevices: DeviceSelectionData[] = deviceData.map((item) => ({
        node: item.node,
        device: item.device,
        isSelected: checkActionExists(item.node.id, item.device.name).exist,
        isMaxSceneReached: item.isMaxSceneReached,
      }));
      return sortByConnectivity(allDevices, (item) => isOnline(item.node));
    }
  })();

  /**
   * Filtered list of selected devices
   */
  const selectedDevices = useMemo(() => {
    return devices.filter((device) => device.isSelected);
  }, [devices]);

  /**
   * Filtered list of non-selected devices
   */
  const nonSelectedDevices = useMemo(() => {
    return devices.filter((device) => !device.isSelected);
  }, [devices]);

  /**
   * Handles individual device selection
   * @param device - Device to select
   */
  const handleDeviceSelect = (
    device: DeviceSelectionData | ScheduleDeviceSelectionData,
  ) => {
    if (!isNodeReachableForSelection(device.node)) {
      return;
    }

    // Save the selected device to context
    setSelectedDevice({
      nodeId: device.node.id,
      deviceName: device.device.name,
      displayName: getDeviceDisplayName(device.device, device.node),
    });

    // Navigate to parameter selection screen
    router.push(paramsRoute as any);
  };

  /**
   * Handles device deletion
   * @param device - Device to delete
   */
  const handleDeviceDelete = (
    device: DeviceSelectionData | ScheduleDeviceSelectionData,
  ) => {
    deleteAction(device.node.id, device.device.name);
  };

  /**
   * Gets actions for a device
   * @param device - Device to get actions for
   * @returns Record of parameter names to values
   */
  const getDeviceActionsForDevice = (
    device: DeviceSelectionData,
  ): Record<string, any> => {
    return getDeviceActions(device, checkActionExists, getActionValue);
  };

  /**
   * Gets device action values for display (schedule-specific)
   * @param device - Device to get action values for
   * @returns Record of parameter names to values
   */
  const getDeviceActionValues = (
    device: ScheduleDeviceSelectionData,
  ): Record<string, any> => {
    if (!device.isSelected) return {};

    return (
      device.device.params
        ?.filter(
          (param) =>
            checkActionExists(device.node.id, device.device.name, param.name)
              .exist,
        )
        ?.reduce(
          (acc, param) => {
            acc[param.name] = getActionValue(
              device.node.id,
              device.device.name,
              param.name,
            );
            return acc;
          },
          {} as Record<string, any>,
        ) || {}
    );
  };

  /**
   * Checks if device is disabled
   * @param device - Device to check
   * @returns Whether device is disabled
   */
  const isDeviceDisabled = (
    device: DeviceSelectionData | ScheduleDeviceSelectionData,
  ): boolean => {
    const isDeviceOnline = isNodeReachableForSelection(device.node);
    const maxReached =
      identifier === "schedule"
        ? (device as ScheduleDeviceSelectionData).isMaxScheduleReached
        : (device as DeviceSelectionData).isMaxSceneReached;
    const baseDisabled = checkDeviceDisabled(
      device.node.id,
      null,
      isDeviceOnline,
      maxReached,
    ).isDisabled;
    return baseDisabled;
  };

  /**
   * Checks if device is online
   * @param device - Device to check
   * @returns Whether device is online
   */
  const isDeviceOnline = (
    device: DeviceSelectionData | ScheduleDeviceSelectionData,
  ): boolean => {
    if (allowOfflineForSchedule) {
      return true;
    }
    if (isClassicStack) {
      return getLiveReachability(device.node).reachable;
    }
    return device.node.connectivityStatus?.isConnected || false;
  };

  return {
    devices,
    selectedDevices,
    nonSelectedDevices,
    handleDeviceSelect,
    handleDeviceDelete,
    getDeviceActionsForDevice,
    getDeviceActionValues,
    isDeviceDisabled,
    isDeviceOnline,
    checkActionExists,
    checkDeviceDisabled,
  };
};
