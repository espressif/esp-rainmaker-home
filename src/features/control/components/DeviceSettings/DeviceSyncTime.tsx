/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from "react-native";
import { useTranslation } from "react-i18next";
import { observer } from "mobx-react-lite";

import { tokens } from "@shared/theme/tokens";
import { globalStyles } from "@shared/theme/globalStyleSheet";
import { ESPCDFNode } from "@store";
import {
  getNodeTimezoneConfig,
  syncNodeUnixTimestamp,
} from "@shared/utils/timezone";
import { isParamWritable } from "@shared/utils/device";
import { useToast } from "@shared/hooks/useToast";
import { useDeviceConnected } from "@shared/hooks/useDeviceConnected";
import { testProps } from "@shared/utils/testProps";
import { deviceOperationsStyles } from "@features/control/theme";

interface DeviceSyncTimeProps {
  node: ESPCDFNode;
}

/**
 * Node-details "Sync Time" row. Renders when the Time service has
 * `esp.param.timestamp`. The button works only for the primary user, with write
 * permission, while the node is reachable. Writes unix epoch via CDF param
 * `setValue` (BLE when BLE is the winning transport).
 */
const DeviceSyncTime: React.FC<DeviceSyncTimeProps> = observer(({ node }) => {
  const { t } = useTranslation();
  const toast = useToast();
  const isReachable = useDeviceConnected(node);
  const [isSyncing, setIsSyncing] = useState(false);

  // Read during render (observer) so a config refresh is picked up.
  const { timestampParam } = getNodeTimezoneConfig(node);

  if (!timestampParam) {
    return null;
  }

  const canSync =
    (node.isPrimaryUser ?? false) && isParamWritable(timestampParam);

  const isDisabled = !canSync || !isReachable || isSyncing;

  const handleSync = async () => {
    if (isDisabled) {
      return;
    }
    setIsSyncing(true);
    try {
      await syncNodeUnixTimestamp(node);
      toast.showSuccess(t("device.settings.timeSyncedSuccess"));
    } catch {
      toast.showError(t("device.settings.timeSyncFailed"));
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <View style={globalStyles.infoRow}>
      <Text style={globalStyles.infoLabel}>
        {t("device.settings.syncTime")}:
      </Text>
      <TouchableOpacity
        style={[
          deviceOperationsStyles.actionButton,
          styles.syncButton,
          isDisabled && styles.disabled,
        ]}
        onPress={() => {
          void handleSync();
        }}
        disabled={isDisabled}
        accessibilityRole="button"
        {...testProps("button_sync_time_settings")}
      >
        <View style={deviceOperationsStyles.actionContent}>
          {isSyncing ? (
            <ActivityIndicator size="small" color={tokens.colors.white} />
          ) : null}
          <Text style={deviceOperationsStyles.actionLabel}>
            {t("device.settings.syncButton")}
          </Text>
        </View>
      </TouchableOpacity>
    </View>
  );
});

const styles = StyleSheet.create({
  syncButton: {
    backgroundColor: tokens.colors.primary,
    paddingVertical: tokens.spacing._5,
  },
  disabled: {
    opacity: 0.5,
  },
});

export default DeviceSyncTime;
