/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */


import React, { useEffect, useState } from "react";
import { View, Text, Pressable } from "react-native";
import { useTranslation } from "react-i18next";
import * as Clipboard from "expo-clipboard";

// Components
import { CollapsibleCard, InfoRow } from "@shared/components";
import DeviceTimezone from "./DeviceTimezone";
import DeviceSyncTime from "./DeviceSyncTime";

// Styles
import { globalStyles } from "@shared/theme/globalStyleSheet";
import { tokens } from "@shared/theme/tokens";
import { Copy, Eye, EyeOff } from "lucide-react-native";

// Hooks
import { useToast } from "@shared/hooks/useToast";

// Types
import { DeviceInfoProps } from "@src/types/global";

// Utils
import {
  getStoredFirmwareVersion,
  needsLiveFirmwareRead,
  readLiveFirmwareVersion,
} from "@shared/utils/deviceFirmware";
import { testProps } from "@shared/utils/testProps";
import {
  ESPRM_LOCAL_CONTROL_SERVICE,
  ESPRM_LOCAL_CONTROL_POP_PARAM_TYPE,
} from "@shared/utils/constants";

const POP_MASK = "••••••••";

/**
 * Reads the POP the node reported in its local control service. Classic and
 * Neo both map node services (with param values) onto the CDF node.
 * @param node - The CDF node.
 * @returns The POP, or an empty string when the node has none.
 */
const getLocalControlPop = (node: DeviceInfoProps["node"]): string => {
  const service = node?.services?.find(
    (s) => s.type === ESPRM_LOCAL_CONTROL_SERVICE
  );
  const param = service?.params?.find(
    (p) => p.type === ESPRM_LOCAL_CONTROL_POP_PARAM_TYPE
  );
  return param?.value != null ? String(param.value) : "";
};

/**
 * DeviceInfo Component
 *
 * Displays device information in a collapsible card format.
 * Shows device ID, version, local control POP (hidden until revealed) and
 * timezone (if available).
 * @param props - Component properties containing device information
 */
const DeviceInfo: React.FC<DeviceInfoProps> = ({ node, nodeConfig }) => {
  const { t } = useTranslation();
  const toast = useToast();

  // Most nodes carry the version in their cloud config; the rest need a live read.
  const storedVersion = getStoredFirmwareVersion(node, nodeConfig);
  const needsRead = needsLiveFirmwareRead(node, nodeConfig);
  const [liveVersion, setLiveVersion] = useState<string | undefined>(undefined);
  const [isPopVisible, setIsPopVisible] = useState(false);
  const pop = getLocalControlPop(node);

  useEffect(() => {
    // `liveVersion` also gates it: node identity churns under MobX, and without
    // that guard every re-render would re-read a version we already have.
    if (!needsRead || liveVersion) return;
    let cancelled = false;
    void (async () => {
      try {
        const version = await readLiveFirmwareVersion(node);
        if (!cancelled && version) {
          setLiveVersion(version);
        }
      } catch {
        // leave the "--" fallback in place
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [needsRead, liveVersion, node]);

  if (!node) return null;

  const handleCopyNodeId = async () => {
    try {
      await Clipboard.setStringAsync(node.id);
      toast.showSuccess(t("layout.shared.copiedToClipboard"));
    } catch (error) {
      console.error("Error copying node ID to clipboard:", error);
      toast.showError(t("layout.shared.copyFailed"));
    }
  };

  return (
    <CollapsibleCard
      title={t("device.settings.deviceInfoTitle")}
      style={{
        ...globalStyles.shadowElevationForLightTheme,
        backgroundColor: tokens.colors.white,
      }}
    >
      <View style={globalStyles.infoContainer}>
        {/* Node ID row with copy functionality */}
        <View style={globalStyles.infoRow}>
          <Text style={globalStyles.infoLabel}>
            {t("device.settings.deviceInfoIdLabel")}:
          </Text>
          <View style={globalStyles.infoValue}>
            <Text>{node.id}</Text>
            <Copy
              size={20}
              color={tokens.colors.primary}
              onPress={handleCopyNodeId}
            />
          </View>
        </View>

        {/* Firmware Version */}
        <InfoRow
          label={t("device.settings.deviceInfoVersionLabel")}
          value={storedVersion || liveVersion || "--"}
        />

        {/* Local control POP, masked until the eye button is pressed */}
        {!!pop && (
          <View style={globalStyles.infoRow}>
            <Text style={globalStyles.infoLabel}>
              {t("device.settings.deviceInfoPopLabel")}:
            </Text>
            <View style={globalStyles.infoValue}>
              <Text {...testProps("text_device_info_pop")}>
                {isPopVisible ? pop : POP_MASK}
              </Text>
              <Pressable
                {...testProps("button_device_info_pop_toggle")}
                onPress={() => setIsPopVisible((visible) => !visible)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t(
                  isPopVisible
                    ? "device.settings.deviceInfoHidePop"
                    : "device.settings.deviceInfoShowPop"
                )}
              >
                {isPopVisible ? (
                  <EyeOff size={20} color={tokens.colors.primary} />
                ) : (
                  <Eye size={20} color={tokens.colors.primary} />
                )}
              </Pressable>
            </View>
          </View>
        )}

        {/* Timezone is BLE/LAN reachable, not cloud-online. */}
        <DeviceTimezone node={node} />
        <DeviceSyncTime node={node} />
      </View>
    </CollapsibleCard>
  );
};;

export default DeviceInfo;
