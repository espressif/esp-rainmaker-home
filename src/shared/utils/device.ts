/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CONTROL_SCREEN_ROUTE,
  DEVICE_SETTINGS_SCREEN_ROUTE,
  BLE_TRANSPORT_KEY,
  DEVICE_REACHABILITY_SOURCE_BLE,
  DEVICE_REACHABILITY_SOURCE_BRIDGE,
  DEVICE_REACHABILITY_SOURCE_CLOUD,
  DEVICE_REACHABILITY_SOURCE_CONTROLLER,
  DEVICE_REACHABILITY_SOURCE_LOCAL,
  DEVICE_REACHABILITY_SOURCE_NONE,
  MATTER_CONTROLLER_TRANSPORT_KEY,
  MATTER_LOCAL_TRANSPORT_KEY,
  SUCESS,
  WRITE_PERMISSION,
} from "./constants";
import {
  isOperationalMatterLocalTransport,
  parseBridgedChildParentNodeId,
} from "./matterLocalReachability";
import {
  getProvisionBleIconName,
  isAIAgentFromAdvertisement,
  parseBleManufacturerAdvertisement,
} from "./bleAdvertisement";
import { resolveDeviceIcon } from "@shared/runtimeStyle/assets";
import { isBleOnlyNode } from "@shared/utils/bleControl";
import { mqttTransportUiState } from "@shared/state/mqttTransportUiState";
import { networkConnectivityState } from "@shared/state/networkConnectivityUiState";
import { DEVICE_TYPE_LIST } from "@/config/devices.config";
import { getFeatures, type FeatureKey } from "@config/features.config";
import type { TFunction } from "i18next";
import { getDeviceDisplayName } from "./deviceDisplayName";
import {
  ESPCDF,
  ESPCDFDevice,
  ESPCDFNode,
  ESPCDFNodeTransport,
  ESPCDFTransportConfig,
} from "@store";

/** Client-registered discovery transports for one node (subscription store shape). */
type NodeRegisteredTransports = Partial<
  Record<string, ESPCDFTransportConfig>
>;

/** How a node is reachable for control UI. */
export type DeviceReachabilitySource =
  | typeof DEVICE_REACHABILITY_SOURCE_CLOUD
  | typeof DEVICE_REACHABILITY_SOURCE_LOCAL
  | typeof DEVICE_REACHABILITY_SOURCE_BLE
  | typeof DEVICE_REACHABILITY_SOURCE_BRIDGE
  | typeof DEVICE_REACHABILITY_SOURCE_CONTROLLER
  | typeof DEVICE_REACHABILITY_SOURCE_NONE;

/** Reachability result for cloud and LAN transport checks. */
export type DeviceReachability = {
  reachable: boolean;
  source: DeviceReachabilitySource;
};

export type { BleAdvertisedDeviceKind, ParsedBleManufacturerAdvertisement } from "./bleAdvertisement";

/**
 * Whether a CDF param advertises write permission in its `properties`.
 * @param param - Service or device param from node config
 * @returns True when the param exists and includes the write property
 */
export const isParamWritable = (
  param: { properties?: readonly string[] } | undefined,
): boolean => Boolean(param?.properties?.includes(WRITE_PERMISSION));

/**
 * Device images
 */
const bundledDeviceImages: Record<string, any> = {
  "light-1": require("@assets/images/devices/light-1.png"),
  "light-1-online": require("@assets/images/devices/light-1-online.png"),
  "light-3": require("@assets/images/devices/light-3.png"),
  "light-3-online": require("@assets/images/devices/light-3-online.png"),
  "socket": require("@assets/images/devices/socket.png"),
  "socket-online": require("@assets/images/devices/socket-online.png"),
  "switch": require("@assets/images/devices/switch.png"),
  "switch-online": require("@assets/images/devices/switch-online.png"),
  "fan": require("@assets/images/devices/fan.png"),
  "fan-online": require("@assets/images/devices/fan-online.png"),
  "temperature": require("@assets/images/devices/temperature-sensor.png"),
  "temperature-online": require("@assets/images/devices/temperature-sensor-online.png"),
  "sensor": require("@assets/images/devices/sensor.png"),
  "sensor-online": require("@assets/images/devices/sensor-online.png"),
  "humidity-sensor": require("@assets/images/devices/humidity-sensor.png"),
  "humidity-sensor-online": require("@assets/images/devices/humidity-sensor-online.png"),
  "occupancy-sensor": require("@assets/images/devices/occupancy-sensor.png"),
  "occupancy-sensor-online": require("@assets/images/devices/occupancy-sensor-online.png"),
  "illuminance-sensor": require("@assets/images/devices/illuminance-sensor.png"),
  "illuminance-sensor-online": require("@assets/images/devices/illuminance-sensor-online.png"),
  "door-lock": require("@assets/images/devices/door-lock.png"),
  "door-lock-online": require("@assets/images/devices/door-lock-online.png"),
  "ai-assistant": require("@assets/images/devices/ai-assistant.png"),
  "ai-assistant-online": require("@assets/images/devices/ai-assistant-online.png"),
  "camera": require("@assets/images/devices/camera.png"),
  "camera-online": require("@assets/images/devices/camera-online.png"),
  "rvc-online": require("@assets/images/devices/rvc-online.png"),
  "rvc": require("@assets/images/devices/rvc.png"),
  "matter-controller": require("@assets/images/devices/matter-controller.png"),
  "matter-controller-online": require("@assets/images/devices/matter-controller-online.png"),
};

// Returns the style's icon for a key when it has one, even for keys with no bundled image.
const deviceImages: Record<string, any> = new Proxy(bundledDeviceImages, {
  get(target, key) {
    if (typeof key !== "string") {
      return Reflect.get(target, key);
    }
    return resolveDeviceIcon(key, target[key]);
  },
});

/**
 * Extracts the node type from a node
 * @param node The node to extract the type from
 * @returns The node type
 */
const extractNodeType = (node: ESPCDFNode): string => {
  return node.nodeConfig?.info?.type || "";
};

/**
 * Extracts the core device type from a full type string
 * @param fullType The complete device type (e.g. "esp.device.lightbulb")
 * @returns The extracted device type (e.g. "lightbulb")
 */
const extractDeviceType = (fullType: string | undefined): string => {
  if (!fullType) return "";

  try {
    // Handle format like "esp.device.lightbulb" → extract "lightbulb"
    if (fullType.includes(".")) {
      const parts = fullType.split(".");
      return parts.length >= 3 ? parts[2].toLowerCase() : "";
    }
    // Handle direct type like "lightbulb"
    return fullType.toLowerCase();
  } catch (error) {
    console.error("Error extracting device type:", error);
    return "";
  }
};

/**
 * Finds a matching device configuration from the device type list
 * @param deviceType The device type to find
 * @returns The matching device configuration or undefined
 */
const findDeviceConfig = (deviceType: string) => {
  if (!deviceType) return undefined;
  return DEVICE_TYPE_LIST.find((item) => item.type.includes(deviceType));
};

/**
 * Device types to advertise as addable on the active deployment.
 * @returns Enabled entries allowed by the current feature flags.
 */
export const getSupportedDeviceTypes = () => {
  const features = getFeatures();
  return DEVICE_TYPE_LIST.filter(
    (device) =>
      !device.disabled &&
      (!("requiresFeature" in device) ||
        features[device.requiresFeature as FeatureKey])
  );
};

/**
 * Resolves the expo-router path for a device card tap.
 * Types marked `settingsOnly` in devices.config skip Control and open Settings directly.
 * @param deviceType - Extracted device type (e.g. `"matter-controller"`)
 * @returns Route pathname for Control or Settings
 */
const resolveDeviceCardRoutePath = (deviceType: string): string => {
  const deviceConfig = findDeviceConfig(deviceType);
  if (deviceConfig && "settingsOnly" in deviceConfig && deviceConfig.settingsOnly) {
    return DEVICE_SETTINGS_SCREEN_ROUTE;
  }
  return CONTROL_SCREEN_ROUTE;
};

/**
 * Gets the appropriate icon name for a device type
 * @param deviceType The device type
 * @param deviceConfig The device configuration
 * @returns The icon name to use
 */
const getIconName = (
  deviceType: string,
  deviceConfig: (typeof DEVICE_TYPE_LIST)[0] | undefined
): string => {
  const DEFAULT_ICON = "light-1";

  if (!deviceConfig) return DEFAULT_ICON;

  // Check if there's a specific icon for this device type
  const hasSpecificIcon = deviceType in (deviceConfig.icon || {});

  if (hasSpecificIcon) {
    return (
      (deviceConfig.icon as any)[deviceType]?.icon || deviceConfig.defaultIcon
    );
  }

  return deviceConfig.defaultIcon;
};

/**
 * Gets the appropriate device image based on device type and connection status
 * @param type The device type identifier (e.g. "esp.device.lightbulb")
 * @param isConnected Whether the device is currently connected
 * @returns The image resource for the device
 */
const getDeviceImage = (type: string | undefined, isConnected: boolean) => {
  const DEFAULT_ICON = "light-1";
  const getDefaultImage = () =>
    deviceImages[isConnected ? `${DEFAULT_ICON}-online` : DEFAULT_ICON];

  try {
    // Process the device type
    const deviceType = extractDeviceType(type);
    if (!deviceType) return getDefaultImage();

    // Find matching device configuration
    const deviceConfig = findDeviceConfig(deviceType);
    if (!deviceConfig) return getDefaultImage();

    // Get the appropriate icon name
    const iconName = getIconName(deviceType, deviceConfig);

    // Construct the full image name with online/offline state
    const fullImageName = isConnected ? `${iconName}-online` : iconName;

    // Return the image or fall back to default if not found
    return deviceImages[fullImageName] || getDefaultImage();
  } catch (error) {
    console.error("Error getting device image:", error);
    return getDefaultImage();
  }
};

/**
 * Determines the device category based on device type and configuration
 * @param deviceConfig The device configuration from DEVICE_TYPE_LIST
 * @returns The device category for UI rendering
 */
const getDeviceCategory = (
  deviceConfig: (typeof DEVICE_TYPE_LIST)[0] | undefined
): string => {
  if (!deviceConfig) return "unknown";

  // Return the label which represents the category
  return deviceConfig.label.toLowerCase();
};

/**
 * Checks if a device is of a specific category
 * @param deviceType The extracted device type
 * @param category The category to check against (e.g., "lighting", "socket", "switch")
 * @returns Boolean indicating if the device matches the category
 */
const isDeviceCategory = (deviceType: string, category: string): boolean => {
  const deviceConfig = findDeviceConfig(deviceType);
  if (!deviceConfig) return false;

  return deviceConfig.label.toLowerCase() === category.toLowerCase();
};

/**
 * Transforms an array of ESP RainMaker nodes into a flattened array of devices with their associated node information.
 *
 * This function performs the following operations:
 * 1. Takes an array of ESPRMNode objects
 * 2. Extracts devices from each node's configuration
 * 3. Attaches the parent node reference as WeakRef to each device
 * 4. Flattens the resulting array of devices
 *
 * Uses WeakRef to allow garbage collection of nodes when they're no longer referenced elsewhere.
 * @param nodes - Array of ESP RainMaker nodes to transform
 * @returns Flattened array of devices with weak node references
 * @example
 * const nodes = [
 *   { nodeConfig: { devices: [{ id: 1 }, { id: 2 }] } },
 *   { nodeConfig: { devices: [{ id: 3 }] } }
 * ];
 * const devices = transformNodesToDevices(nodes);
 * // Result: [{ id: 1, node: WeakRef({...}) }, { id: 2, node: WeakRef({...}) }, { id: 3, node: WeakRef({...}) }]
 */
const transformNodesToDevices = (
  nodes: ESPCDFNode[]
): (ESPCDFDevice & { node: WeakRef<ESPCDFNode> })[] => {
  // Reduce nodes array into a flattened array of devices with weak node references
  return nodes.reduce((accumulator, currentNode) => {
    // Extract devices array from node (first level), default to empty array if undefined
    const nodeDevices = currentNode.devices || [];

    // Map each device to include its parent node as WeakRef
    const devicesWithNodeRef = nodeDevices.map((device) => ({
      ...device,
      node: new WeakRef(currentNode),
    })) as (ESPCDFDevice & { node: WeakRef<ESPCDFNode> })[];

    // Concatenate with accumulated devices
    return [...accumulator, ...devicesWithNodeRef];
  }, [] as (ESPCDFDevice & { node: WeakRef<ESPCDFNode> })[]);
};

// Type definition for a device configuration
export type DeviceConfig = (typeof DEVICE_TYPE_LIST)[0];

/**
 * Determines the error type based on BLE scan error message content
 * @param errorMessage - The error message to analyze
 * @param errorCode - Optional error code from React Native rejection
 * @returns The categorized error type: "permission" | "noDevices" | "scanFailed" | "bluetoothDisabled" | "generic"
 * @example
 * const errorType = getBleScanErrorType("BLE scanning failed");
 * // Returns: "scanFailed"
 * @example
 * const errorType = getBleScanErrorType("Error message", "BLUETOOTH_DISABLED");
 * // Returns: "bluetoothDisabled"
 */
const getBleScanErrorType = (
  errorMessage: string,
  errorCode?: string
): "permission" | "noDevices" | "scanFailed" | "bluetoothDisabled" | "generic" => {
  const normalizedMessage = errorMessage.toLowerCase();
  const normalizedCode = errorCode?.toLowerCase() || "";

  // Check error codes first (Android-specific)
  if (
    normalizedCode === "scan_failed" ||
    normalizedCode === "scan_error"
  ) {
    return "scanFailed";
  }

  if (normalizedCode === "bluetooth_disabled") {
    return "bluetoothDisabled";
  }

  if (normalizedCode === "location_disabled") {
    return "permission";
  }

  // Check for no devices found FIRST (before generic bluetooth checks)
  // This prevents "No bluetooth device found" from being misclassified as permission error
  if (
    normalizedMessage.includes("no bluetooth device found") ||
    normalizedMessage.includes("no bluetooth device found with given prefix")
  ) {
    return "noDevices";
  }

  // Check for Bluetooth/permission related errors in message
  if (
    normalizedMessage.includes("bluetooth_scan") ||
    normalizedMessage.includes("bluetooth") ||
    normalizedMessage.includes("location") ||
    normalizedMessage.includes("permission")
  ) {
    // Check if it's Bluetooth disabled vs permission
    if (
      normalizedMessage.includes("disabled") ||
      normalizedMessage.includes("not enabled") ||
      normalizedMessage.includes("turn on") ||
      normalizedMessage.includes("enable bluetooth") ||
      normalizedMessage.includes("bluetooth is required") ||
      normalizedMessage.includes("user needs to enable bluetooth")
    ) {
      return "bluetoothDisabled";
    } else {
      return "permission";
    }
  }

  // Check for scan failures
  if (
    normalizedMessage.includes("ble scanning failed") ||
    normalizedMessage.includes("scan could not be started") ||
    normalizedMessage.includes("error during ble scan") ||
    normalizedMessage.includes("scan failed") ||
    normalizedMessage.includes("search is not supported")
  ) {
    return "scanFailed";
  }

  return "generic";
};

/**
 * Determines which permission is missing based on BLE and Location permission status
 * @param bleGranted - Whether BLE permission is granted (null means unknown/checking)
 * @param locationGranted - Whether Location permission is granted (null means unknown/checking)
 * @returns The missing permission type: "ble" | "location" | "both" | "none"
 * @example
 * const missing = getMissingPermission(false, true);
 * // Returns: "ble"
 */
const getMissingPermission = (
  bleGranted: boolean | null,
  locationGranted: boolean | null
): "ble" | "location" | "both" | "none" => {
  if (bleGranted === false && locationGranted === false) return "both";
  if (bleGranted === false) return "ble";
  if (locationGranted === false) return "location";
  return "none";
};

/**
 * Determines the error type based on QR scan error message content
 * @param errorMessage - The error message to analyze
 * @returns The categorized error type: "permission" | "bluetoothDisabled" | "connection" | "session" | "generic"
 * @example
 * const errorType = getQRScanErrorType("Bluetooth is not enabled");
 * // Returns: "bluetoothDisabled"
 * @example
 * const errorType = getQRScanErrorType("DEVICE_NOT_FOUND");
 * // Returns: "connection"
 */
const getQRScanErrorType = (
  errorMessage: string
): "permission" | "bluetoothDisabled" | "connection" | "session" | "generic" => {
  const normalizedMessage = errorMessage.toLowerCase();

  // Check for Bluetooth/permission related errors
  if (
    normalizedMessage.includes("bluetooth_scan") ||
    normalizedMessage.includes("bluetooth") ||
    normalizedMessage.includes("ble") ||
    normalizedMessage.includes("permission")
  ) {
    // Check if it's a permission issue or BLE disabled
    if (
      normalizedMessage.includes("disabled") ||
      normalizedMessage.includes("not enabled") ||
      normalizedMessage.includes("turn on")
    ) {
      return "bluetoothDisabled";
    } else {
      return "permission";
    }
  }

  // Check for connection errors
  if (
    normalizedMessage.includes("device_not_found") ||
    normalizedMessage.includes("connection")
  ) {
    return "connection";
  }

  // Check for session errors
  if (
    normalizedMessage.includes("session")
  ) {
    return "session";
  }

  // Default to generic error
  return "generic";
};

/**
 * Resolves transport map for reachability checks.
 * @param cdfNode - CDF node (prefer live `nodeStore` entry when available).
 * @param registeredTransports - Optional subscription-store transports for MobX tracking.
 * @returns Transports used to detect LAN availability.
 */
function resolveNodeTransportsForReachability(
  cdfNode: ESPCDFNode,
  registeredTransports?: NodeRegisteredTransports | null,
): NodeRegisteredTransports | undefined {
  return registeredTransports ?? cdfNode.availableTransports;
}

/**
 * Resolves WLAN or bridge-parent LAN reachability for a node.
 * Bridged children use `bridge` when online in cloud shadow and parent has operational `matter_local`.
 * BLE is not a LAN path here; {@link getDeviceReachability} ranks it after remote.
 * @param cdfNode - Node to evaluate for LAN reachability.
 * @param transportSource - Resolved transports for the node.
 * @param parentTransportSource - Optional parent transports for bridged children.
 * @returns `local`, `bridge`, or null when no WLAN path is active.
 */
function resolveLanReachabilitySource(
  cdfNode: ESPCDFNode,
  transportSource?: NodeRegisteredTransports | null,
  parentTransportSource?: NodeRegisteredTransports | null,
):
  | typeof DEVICE_REACHABILITY_SOURCE_LOCAL
  | typeof DEVICE_REACHABILITY_SOURCE_BRIDGE
  | null {
  const RMLocalTransport = ESPCDFNodeTransport.LOCAL;
  const MatterLocalTransport = MATTER_LOCAL_TRANSPORT_KEY;
  const parentNodeId = parseBridgedChildParentNodeId(cdfNode.id);

  if (parentNodeId) {
    if (!cdfNode.connectivityStatus?.isConnected) {
      return transportSource?.[RMLocalTransport]
        ? DEVICE_REACHABILITY_SOURCE_LOCAL
        : null;
    }
    if (transportSource?.[RMLocalTransport]) {
      return DEVICE_REACHABILITY_SOURCE_LOCAL;
    }
    const parentTransports =
      parentTransportSource ??
      ESPCDF.instance?.subscriptionStore?.registeredTransports?.[parentNodeId];
    if (
      isOperationalMatterLocalTransport(
        parentTransports?.[MatterLocalTransport],
      )
    ) {
      return DEVICE_REACHABILITY_SOURCE_BRIDGE;
    }
    return null;
  }

  if (transportSource?.[RMLocalTransport]) {
    return DEVICE_REACHABILITY_SOURCE_LOCAL;
  }
  if (
    isOperationalMatterLocalTransport(
      transportSource?.[MatterLocalTransport],
    )
  ) {
    return DEVICE_REACHABILITY_SOURCE_LOCAL;
  }
  return null;
}

/**
 * Cloud path: the node is cloud-connected, the app MQTT session is up and the
 * phone has internet.
 * @param cdfNode - Node to evaluate.
 * @returns `cloud`, or null when the cloud path is down.
 */
function resolveCloudReachabilitySource(
  cdfNode: ESPCDFNode,
): typeof DEVICE_REACHABILITY_SOURCE_CLOUD | null {
  const viaCloud =
    (cdfNode.connectivityStatus?.isConnected || false) &&
    mqttTransportUiState.connected &&
    networkConnectivityState.isConnectedToNetwork;
  return viaCloud ? DEVICE_REACHABILITY_SOURCE_CLOUD : null;
}

/**
 * BLE path: BLE control is on and discovery has registered the transport.
 * @param transportSource - Resolved transports for the node.
 * @returns `ble`, or null when BLE is not registered for this node.
 */
function resolveBleReachabilitySource(
  transportSource?: NodeRegisteredTransports | null,
): typeof DEVICE_REACHABILITY_SOURCE_BLE | null {
  return getFeatures().bleControl && transportSource?.[BLE_TRANSPORT_KEY]
    ? DEVICE_REACHABILITY_SOURCE_BLE
    : null;
}

/**
 * Matter controller path.
 * @param transportSource - Resolved transports for the node.
 * @returns `controller`, or null when no controller transport is registered.
 */
function resolveControllerReachabilitySource(
  transportSource?: NodeRegisteredTransports | null,
): typeof DEVICE_REACHABILITY_SOURCE_CONTROLLER | null {
  return transportSource?.[MATTER_CONTROLLER_TRANSPORT_KEY]
    ? DEVICE_REACHABILITY_SOURCE_CONTROLLER
    : null;
}

/**
 * Turns the matched path into the UI result.
 * @param source - First reachable path, or null when no path is up.
 * @returns Reachability flag and source.
 */
function toReachability(
  source: DeviceReachabilitySource | null,
): DeviceReachability {
  if (!source) {
    return { reachable: false, source: DEVICE_REACHABILITY_SOURCE_NONE };
  }
  return { reachable: true, source };
}

/**
 * First usable control path for this node, in product priority order:
 * WLAN (`local` / `bridge`), then cloud, then BLE, then controller. LAN needs
 * no app MQTT session, so it is checked first.
 * Prefer `registeredTransports` from `subscriptionStore` so MobX tracks
 * discovery add/remove.
 * @param cdfNode - Node used for cloud `connectivityStatus` (live nodeStore entry when available).
 * @param registeredTransports - Optional subscription-store transports for this node id.
 * @param parentRegisteredTransports - Optional parent transports for bridged Matter children.
 * @returns Reachability flag and source (`local`, `ble`, `bridge`, `cloud`, `controller`, or `none`).
 */
const getDeviceReachability = (
  cdfNode: ESPCDFNode,
  registeredTransports?: NodeRegisteredTransports | null,
  parentRegisteredTransports?: NodeRegisteredTransports | null,
): DeviceReachability => {
  const transports = resolveNodeTransportsForReachability(
    cdfNode,
    registeredTransports,
  );
  const source =
    resolveLanReachabilitySource(cdfNode, transports, parentRegisteredTransports) ??
    resolveCloudReachabilitySource(cdfNode) ??
    resolveBleReachabilitySource(transports) ??
    resolveControllerReachabilitySource(transports);
  return toReachability(source);
};

/**
 * Whether the device is reachable for control UI: cloud, LAN, or controller transport.
 * @param cdfNode - Node used for cloud `connectivityStatus`.
 * @param registeredTransports - Optional subscription-store transports for this node id.
 * @param parentRegisteredTransports - Optional parent transports for bridged Matter children.
 * @returns True when any control path is available.
 */
const isDeviceConnected = (
  cdfNode: ESPCDFNode,
  registeredTransports?: NodeRegisteredTransports | null,
  parentRegisteredTransports?: NodeRegisteredTransports | null,
): boolean => {
  return getDeviceReachability(
    cdfNode,
    registeredTransports,
    parentRegisteredTransports,
  ).reachable;
};

/**
 * Reachability using the node and the discovery map.
 * Same ranking as {@link getDeviceReachability}: WLAN → remote → BLE.
 * Bridged Matter children still resolve because {@link getDeviceReachability}
 * reads the parent transports from the store.
 * @param cdfNode - Node to evaluate: the live store node, or a freshly fetched one.
 * @returns Reachability for the node.
 */
const getNodeReachability = (cdfNode: ESPCDFNode): DeviceReachability =>
  getDeviceReachability(
    cdfNode,
    ESPCDF.instance?.subscriptionStore?.registeredTransports?.[cdfNode.id],
  );

/**
 * True when a BLE-only node is in the store but BLE is not reachable now.
 * @param nodeId - Node id to resolve in the live node store.
 * @returns True only for a known BLE-only node that is out of range.
 */
const isNodeOutOfBleRange = (nodeId: string): boolean => {
  const node = ESPCDF.instance?.nodeStore?.nodesByIDMap?.[nodeId];
  if (!node) {
    return false;
  }
  return (
    isBleOnlyNode(node) &&
    !getNodeReachability(node).reachable
  );
};

/**
 * True when a known node has any control path up now ({@link getNodeReachability}).
 * @param nodeId - Node id to resolve in the live node store.
 * @returns False when the node is missing from the store or not reachable.
 */
const isNodeReachable = (nodeId: string): boolean => {
  const node = ESPCDF.instance?.nodeStore?.nodesByIDMap?.[nodeId];
  if (!node) {
    return false;
  }
  return getNodeReachability(node).reachable;
};

/**
 * One row of a multi-node write response: the cloud `setMultipleNodesParams`
 * reply, or the rows the BLE path builds the same way. `status` is `success`
 * when that node accepted the write.
 */
export interface NodeResultRow {
  node_id?: string;
  status?: string;
}

/** Multi-node write response: the rows, `{ data: rows }`, or a plain `{ status }`. */
export type NodeResultsResponse =
  | NodeResultRow[]
  | { data?: NodeResultRow[]; status?: string }
  | null
  | undefined;

/**
 * Name of a node for result messages. Results are per node, so a node with
 * several devices is named by the node, not by one of its devices.
 * @param nodeId - Node id.
 * @returns The device name for a one-device node, else the node name; the id as fallback.
 */
const getNodeResultName = (nodeId: string): string => {
  const node = ESPCDF.instance?.nodeStore?.nodesByIDMap?.[nodeId];
  if (!node) {
    return nodeId;
  }
  const name =
    (node.devices?.length ?? 0) > 1
      ? node.nodeConfig?.info?.name
      : getDeviceDisplayName(node.devices?.[0], node);
  return name || nodeId;
};

/**
 * Splits target nodes into confirmed and failed: a node is confirmed when its
 * row reports `success`; a node with no row or another status failed. A plain
 * `{ status: "success" }` with no rows confirms every node.
 * @param resp - Multi-node write response.
 * @param nodeIds - Target node ids.
 * @returns Succeeded and failed ids with display names (fallback: id).
 */
const summarizeNodeResults = (
  resp: NodeResultsResponse,
  nodeIds: string[],
): {
  succeededIds: string[];
  failedIds: string[];
  succeededNames: string[];
  failedNames: string[];
} => {
  const rows = Array.isArray(resp) ? resp : (resp?.data ?? []);
  const plainSuccess =
    !Array.isArray(resp) && !resp?.data && resp?.status === SUCESS;
  const succeededIds: string[] = [];
  const failedIds: string[] = [];
  for (const id of Array.from(new Set(nodeIds ?? []))) {
    const confirmed =
      plainSuccess ||
      rows.some((row) => row?.node_id === id && row?.status === SUCESS);
    (confirmed ? succeededIds : failedIds).push(id);
  }
  return {
    succeededIds,
    failedIds,
    succeededNames: succeededIds.map(getNodeResultName),
    failedNames: failedIds.map(getNodeResultName),
  };
};

/**
 * Status label for a scene or schedule card.
 * Shows "out of sync" when other nodes hold a different copy of the entry.
 * Otherwise shows "last known" when any of the card's nodes is out of BLE range.
 * @param nodeIds - Entity node ids.
 * @param t - Translation function.
 * @param outOfSyncMeta - Entity out-of-sync mark (node ids of the other copies).
 * @returns Label text, or undefined when no label applies.
 */
const getEntryStatusLabel = (
  nodeIds: string[] | undefined,
  t: TFunction,
  outOfSyncMeta?: Record<string, any>,
): string | undefined => {
  if (Object.keys(outOfSyncMeta ?? {}).length > 0) {
    return t("device.status.outOfSync");
  }
  const ids = nodeIds ?? [];
  if (ids.some((id) => isNodeOutOfBleRange(id))) {
    return t("device.status.lastKnownOutOfRange");
  }
  return undefined;
};

/** Whether `transports` has an entry for `key` (subscription / discovery map). */
const hasRegisteredTransportKey = (
  transports: NodeRegisteredTransports | undefined | null,
  key: string,
): boolean => Boolean(transports?.[key]);

/**
 * True when the given transport is registered for this node (independent of
 * SDK priority). Cloud uses node connectivity (no transport map entry). For
 * the path writes use today, compare {@link getNodeReachability}(cdfNode).source.
 * @param cdfNode - Node to evaluate.
 * @param source - Transport to check (`local`, `cloud`, `ble`, etc.).
 * @returns True when that transport key is present (or cloud-connected).
 */
const isNodeReachableVia = (
  cdfNode: ESPCDFNode,
  source: DeviceReachabilitySource,
): boolean => {
  if (source === DEVICE_REACHABILITY_SOURCE_NONE) {
    return false;
  }

  const transports = resolveNodeTransportsForReachability(
    cdfNode,
    ESPCDF.instance?.subscriptionStore?.registeredTransports?.[cdfNode.id],
  );

  switch (source) {
    case DEVICE_REACHABILITY_SOURCE_LOCAL:
      return (
        hasRegisteredTransportKey(transports, ESPCDFNodeTransport.LOCAL) ||
        hasRegisteredTransportKey(transports, MATTER_LOCAL_TRANSPORT_KEY)
      );
    case DEVICE_REACHABILITY_SOURCE_BRIDGE: {
      const parentNodeId = parseBridgedChildParentNodeId(cdfNode.id);
      if (!parentNodeId) {
        return false;
      }
      const parentTransports =
        ESPCDF.instance?.subscriptionStore?.registeredTransports?.[
          parentNodeId
        ];
      return hasRegisteredTransportKey(
        parentTransports,
        MATTER_LOCAL_TRANSPORT_KEY,
      );
    }
    case DEVICE_REACHABILITY_SOURCE_CLOUD:
      return Boolean(cdfNode.connectivityStatus?.isConnected);
    case DEVICE_REACHABILITY_SOURCE_BLE:
      return (
        getFeatures().bleControl &&
        hasRegisteredTransportKey(transports, BLE_TRANSPORT_KEY)
      );
    case DEVICE_REACHABILITY_SOURCE_CONTROLLER:
      return hasRegisteredTransportKey(
        transports,
        MATTER_CONTROLLER_TRANSPORT_KEY,
      );
    default:
      return false;
  }
};

// Export constants and utility functions
export { DEVICE_TYPE_LIST, deviceImages };

// Export utility functions
export {
  extractNodeType,
  extractDeviceType,
  findDeviceConfig,
  resolveDeviceCardRoutePath,
  getIconName,
  getDeviceImage,
  getDeviceCategory,
  isDeviceCategory,
  transformNodesToDevices,
  getBleScanErrorType,
  getMissingPermission,
  getQRScanErrorType,
  isAIAgentFromAdvertisement,
  getProvisionBleIconName,
  parseBleManufacturerAdvertisement,
  getDeviceReachability,
  isDeviceConnected,
  getNodeReachability,
  isNodeOutOfBleRange,
  isNodeReachable,
  summarizeNodeResults,
  getEntryStatusLabel,
  isNodeReachableVia,
};
