/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { List, RefreshCw, Wifi } from "lucide-react-native";
import type { TFunction } from "i18next";
import { getFeatures } from "@config/features.config";
import {
  RMAKER_USER_AUTH_UPDATE_RESULT_SKIPPED_NO_REFRESH_TOKEN,
  RMAKER_USER_AUTH_UPDATE_RESULT_UPDATED,
  SUCESS,
  WRITE_PERMISSION,
} from "@shared/utils/constants";
import { canRenameWithoutNameParam } from "@shared/utils/deviceNaming";
import { saveDeviceName } from "@shared/utils/deviceNaming";
import { getMatterControllerConfig } from "@shared/utils/matterController";
import { getNodeRmakerUserAuthConfig } from "@shared/utils/userAuthServiceHelper";
import type { RmakerUserAuthUpdateResult } from "@shared/utils/userAuthServiceHelper";
import {
  SETTINGS_QUICK_ACTION_AUTH_TOKEN,
  SETTINGS_QUICK_ACTION_DEVICE_LIST,
  SETTINGS_QUICK_ACTION_CONFIGURE_WIFI,
  SETTINGS_SECTION_NAME,
  SAVE_DEVICE_NAME_STATUS_FAILED,
  SAVE_DEVICE_NAME_STATUS_NO_PARAM,
  SAVE_DEVICE_NAME_STATUS_SUCCESS,
  RMAKER_AUTH_TOAST_KIND_UPDATED,
  RMAKER_AUTH_TOAST_KIND_NO_REFRESH_TOKEN,
  RMAKER_AUTH_TOAST_KIND_FAILED,
} from "@features/control/constants";
import type { SettingsQuickActionItem } from "@features/control/components";
import { getPrimaryHomogeneousDeviceType } from "@features/group/utils/controlGroupHelpers";
import {
  ESPCDFDevice,
  ESPCDFNode,
} from "@store";

/** Default settings sections before device-specific filtering. */
export const SETTINGS_DEFAULT_SECTIONS = [
  SETTINGS_SECTION_NAME,
  "info",
  "ota",
  "sharing",
  "remove",
] as const;

/** Outcome of {@link saveDeviceDisplayName}. */
export type SaveDeviceDisplayNameOutcome =
  | typeof SAVE_DEVICE_NAME_STATUS_SUCCESS
  | typeof SAVE_DEVICE_NAME_STATUS_NO_PARAM
  | typeof SAVE_DEVICE_NAME_STATUS_FAILED;

/** Toast message kind for a RainMaker user-auth token update. */
export type RmakerAuthUpdateToastKind =
  | typeof RMAKER_AUTH_TOAST_KIND_UPDATED
  | typeof RMAKER_AUTH_TOAST_KIND_NO_REFRESH_TOKEN
  | typeof RMAKER_AUTH_TOAST_KIND_FAILED;

/**
 * Resolves a node from the store map using the route node id.
 * @param nodesByIDMap - Live node index from the CDF store
 * @param nodeId - Route param node id
 * @returns Matching node or undefined
 */
export const resolveSettingsNode = (
  nodesByIDMap: Record<string, ESPCDFNode> | undefined,
  nodeId: string | undefined,
): ESPCDFNode | undefined => {
  if (!nodeId) {
    return undefined;
  }
  return nodesByIDMap?.[nodeId];
};

/**
 * Resolves the sub-device referenced by the settings route `device` param.
 * @param node - Parent CDF node
 * @param deviceParam - Route param device name
 * @returns Matching sub-device or undefined
 */
export const resolveSettingsDevice = (
  node: ESPCDFNode | undefined,
  deviceParam: string | undefined,
): ESPCDFDevice | undefined => {
  if (!deviceParam || !node?.devices) {
    return undefined;
  }
  return node.devices.find((entry) => entry.name === deviceParam);
};

/**
 * True when the node exposes at least one settings write (writable param or
 * Matter NodeLabel rename).
 * @param node - CDF node on the settings screen
 */
export const isNodeSettingsWritable = (
  node: ESPCDFNode | undefined,
): boolean => {
  if (!node) {
    return false;
  }
  if (canRenameWithoutNameParam(node)) {
    return true;
  }
  const params = [
    ...(node.services?.flatMap((service) => service.params ?? []) ?? []),
    ...(node.devices?.flatMap((device) => device.params ?? []) ?? []),
  ];
  return params.some((param) =>
    param.properties?.includes(WRITE_PERMISSION),
  );
};

/**
 * Whether settings actions should be disabled for the current user/session.
 * @param isPrimary - Node primary-user flag
 * @param isReachable - True when the node has any control path up (LAN, cloud, BLE, …)
 * @param isWritable - True when the node config exposes a writable settings surface
 * @returns True when the user cannot edit settings
 */
export const isSettingsDisabled = (
  isPrimary: boolean,
  isReachable: boolean,
  isWritable: boolean,
): boolean => !isPrimary || !isReachable || !isWritable;

/**
 * Reads the optional readme URL from node config info.
 * @param node - CDF node
 * @returns Readme URL or null
 */
export const getNodeReadmeUrl = (
  node: ESPCDFNode | undefined,
): string | null =>
  (node?.nodeConfig?.info as { readme?: string } | undefined)?.readme ?? null;

/**
 * Whether the control group settings field should appear on device settings.
 * @param node - CDF node
 * @param isPrimary - Node primary-user flag
 * @returns True when control groups are enabled and the user can view the field
 */
export const shouldShowAddToControlGroup = (
  node: ESPCDFNode | undefined,
  isPrimary: boolean,
): boolean =>
  Boolean(getFeatures().controlGroups && isPrimary && node);

/**
 * Whether a node can be assigned to a control group (homogeneous device type).
 * @param node - CDF node
 * @returns True when the node has a single compatible device type
 */
export const canNodeBeAddedToControlGroup = (
  node: ESPCDFNode | undefined,
): boolean =>
  Boolean(node && getPrimaryHomogeneousDeviceType(node) !== null);

/**
 * Whether the registration-token quick action should be shown.
 * @param node - CDF node
 * @param isPrimary - Node primary-user flag
 * @returns True when the user can push a new auth token
 */
export const shouldShowUpdateAuthToken = (
  node: ESPCDFNode | undefined,
  isPrimary: boolean,
): boolean => Boolean(isPrimary && getNodeRmakerUserAuthConfig(node).canUpdate);

/**
 * Whether the Matter device-list quick action should be shown.
 * @param node - CDF node
 * @param isPrimary - Node primary-user flag
 * @returns True when MTCtlCMD is writable on the Matter controller service
 */
export const shouldShowUpdateDeviceList = (
  node: ESPCDFNode | undefined,
  isPrimary: boolean,
): boolean => {
  if (!isPrimary) {
    return false;
  }
  return getMatterControllerConfig(node).canUpdateDeviceList;
};

/**
 * Maps a RainMaker user-auth update result to a toast category for the hook.
 * @param result - Outcome from {@link updateRmakerUserAuthForNode}
 * @returns Toast kind for i18n lookup in the hook
 */
export const resolveRmakerAuthUpdateToastKind = (
  result: RmakerUserAuthUpdateResult,
): RmakerAuthUpdateToastKind => {
  if (result === RMAKER_USER_AUTH_UPDATE_RESULT_UPDATED) {
    return RMAKER_AUTH_TOAST_KIND_UPDATED;
  }
  if (result === RMAKER_USER_AUTH_UPDATE_RESULT_SKIPPED_NO_REFRESH_TOKEN) {
    return RMAKER_AUTH_TOAST_KIND_NO_REFRESH_TOKEN;
  }
  return RMAKER_AUTH_TOAST_KIND_FAILED;
};

/**
 * Whether a node delete API response indicates success.
 * @param status - Status field from the delete call
 * @returns True when the node was removed
 */
export const isNodeDeleteSuccess = (status: unknown): boolean =>
  status === SUCESS || String(status ?? "").toLowerCase() === SUCESS;

/**
 * Persists an edited device display name and maps the result to a toast state.
 *
 * Choosing the channel is {@link saveDeviceName}'s job; this only translates its
 * neutral result into the outcomes the settings screen renders.
 * @param node - Parent CDF node
 * @param device - Target sub-device
 * @param name - Trimmed display name to save
 * @returns Outcome so the hook can show the right toast
 */
export const saveDeviceDisplayName = async (
  node: ESPCDFNode,
  device: ESPCDFDevice | undefined,
  name: string,
): Promise<SaveDeviceDisplayNameOutcome> => {
  const result = await saveDeviceName(node, device, name);
  if (result === "saved") {
    return SAVE_DEVICE_NAME_STATUS_SUCCESS;
  }
  return result === "no-channel"
    ? SAVE_DEVICE_NAME_STATUS_NO_PARAM
    : SAVE_DEVICE_NAME_STATUS_FAILED;
};

export interface BuildSettingsQuickActionsInput {
  t: TFunction;
  showUpdateAuthToken: boolean;
  showUpdateDeviceList: boolean;
  settingsDisabled: boolean;
  isUpdatingAuthToken: boolean;
  isUpdatingDeviceList: boolean;
  /** Whether to show the Configure Wi-Fi tile (primary user, BLE-only node, Wi-Fi not set). */
  showConfigureWifi: boolean;
  /** True while the BLE Wi-Fi provisioning session is being prepared. */
  isPreparingWifiProvisioning: boolean;
  onUpdateAuthToken: () => void;
  onUpdateDeviceList: () => void;
  /** Starts the later Wi-Fi provisioning flow. */
  onConfigureWifi: () => void;
}

/**
 * Builds the horizontal quick-action tiles for device settings.
 * @param input - Visibility flags, handlers, and i18n
 * @returns Ordered quick-action items for {@link SettingsQuickActions}
 */
export const buildSettingsQuickActions = (
  input: BuildSettingsQuickActionsInput,
): SettingsQuickActionItem[] => {
  const {
    t,
    showUpdateAuthToken,
    showUpdateDeviceList,
    settingsDisabled,
    isUpdatingAuthToken,
    isUpdatingDeviceList,
    showConfigureWifi,
    isPreparingWifiProvisioning,
    onUpdateAuthToken,
    onUpdateDeviceList,
    onConfigureWifi,
  } = input;

  const actions: SettingsQuickActionItem[] = [];

  if (showUpdateAuthToken) {
    actions.push({
      id: SETTINGS_QUICK_ACTION_AUTH_TOKEN,
      label: t("device.settings.updateRegistrationToken"),
      Icon: RefreshCw,
      onPress: onUpdateAuthToken,
      disabled: settingsDisabled,
      loading: isUpdatingAuthToken,
      qaId: "button_update_auth_token",
    });
  }

  if (showUpdateDeviceList) {
    actions.push({
      id: SETTINGS_QUICK_ACTION_DEVICE_LIST,
      label: t("device.settings.updateDeviceList"),
      Icon: List,
      onPress: onUpdateDeviceList,
      disabled: settingsDisabled,
      loading: isUpdatingDeviceList,
      qaId: "button_update_device_list",
    });
  }

  if (showConfigureWifi) {
    actions.push({
      id: SETTINGS_QUICK_ACTION_CONFIGURE_WIFI,
      label: t("device.settings.configureWifi"),
      Icon: Wifi,
      onPress: onConfigureWifi,
      disabled: settingsDisabled,
      loading: isPreparingWifiProvisioning,
      qaId: "button_configure_wifi_settings",
    });
  }

  return actions;
};
