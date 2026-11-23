/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  FlatList,
  ActivityIndicator,
  StyleSheet,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  type GestureResponderEvent,
} from "react-native";
import { ChevronDown, Search } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { observer } from "mobx-react-lite";

// Styles
import { tokens } from "@shared/theme/tokens";
import { globalStyles } from "@shared/theme/globalStyleSheet";

// SDK
import { ESPCDFNode } from "@store";

// Utils
import {
  TIMEZONE_LIST,
  canonicalizeIana,
  getNodeTimezoneConfig,
} from "@shared/utils/timezone";
import { testProps } from "@shared/utils/testProps";

// Hooks
import { useToast } from "@shared/hooks/useToast";
import { useDeviceConnected } from "@shared/hooks/useDeviceConnected";

interface DeviceTimezoneProps {
  node: ESPCDFNode;
}

/**
 * DeviceTimezone Component
 *
 * Displays and manages the device timezone setting as a row in device info.
 * Shows a dropdown modal with searchable timezone list.
 * Only renders if the node has esp.service.time service with esp.param.tz parameter.
 * Only the primary user can edit it, and only when the param has write
 * permission and the node is reachable; the write goes over BLE when that is
 * the winning transport. Without write permission it shows a read-only value.
 * Cloud `connectivityStatus` is not used — BLE-only nodes are never cloud-online.
 *
 * Features:
 * - Timezone selection via searchable dropdown modal
 * - Displays current timezone
 * - Updates timezone on device
 * - Loading state during update
 * - Cached and filtered timezone list
 * @param props - Component properties for timezone management
 */
const DeviceTimezone: React.FC<DeviceTimezoneProps> = observer(({ node }) => {
  const { t } = useTranslation();
  const toast = useToast();
  const isReachable = useDeviceConnected(node);

  // State
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [currentTimezone, setCurrentTimezone] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");

  // Memoize timezone configuration to avoid recalculating on every render
  const { timeService, timezoneParam, hasWritePermission } = useMemo(
    () => getNodeTimezoneConfig(node),
    [node],
  );

  const isPrimary = node.isPrimaryUser ?? false;

  // Memoize whether timezone is editable to avoid unnecessary recalculations
  const isEditable = useMemo(
    () => isPrimary && !!hasWritePermission && isReachable && !isUpdating,
    [isPrimary, hasWritePermission, isReachable, isUpdating],
  );

  // Initialize current timezone from param value (canonicalized)
  const paramValue = timezoneParam?.value;
  useEffect(() => {
    if (typeof paramValue === "string" && paramValue.trim()) {
      setCurrentTimezone(canonicalizeIana(paramValue));
    }
  }, [paramValue]);

  /**
   * Cache and filter timezone list based on search query
   * useMemo ensures the filtered list is only recalculated when searchQuery changes
   */
  const filteredTimezones = useMemo(() => {
    if (!searchQuery.trim()) {
      return TIMEZONE_LIST;
    }
    const query = searchQuery.toLowerCase();
    return TIMEZONE_LIST.filter((tz) => tz.toLowerCase().includes(query));
  }, [searchQuery]);

  // Don't render if service or param doesn't exist or doesn't have read permission
  if (!timeService || !timezoneParam) {
    return null;
  }

  /**
   * Handles modal close and resets search
   */
  const handleModalClose = () => {
    setIsModalVisible(false);
    setSearchQuery("");
  };

  /**
   * Prevents backdrop press from closing when interacting with sheet content.
   * @param event - Press event from the sheet content
   */
  const handleContentPress = (event: GestureResponderEvent) => {
    event.stopPropagation();
  };

  /**
   * Handles timezone selection and updates the device
   * @param timezone - Selected IANA timezone identifier
   */
  const handleTimezoneSelect = async (timezone: string) => {
    if (!isEditable || !timezoneParam) return;

    // Optimization: Skip API call if the selected timezone is already the current one
    if (timezone === canonicalizeIana(String(timezoneParam.value ?? ""))) {
      handleModalClose();
      return;
    }

    setIsUpdating(true);
    handleModalClose();

    try {
      // Write through the param, not node.setTimeZone: the param write uses the
      // node's active transport (local, cloud, or BLE). node.setTimeZone always
      // sends a cloud REST call, so it fails for a BLE-only node.
      await timezoneParam.setValue(timezone);
      timezoneParam.value = timezone;
      setCurrentTimezone(timezone);
      toast.showSuccess(t("device.settings.timezoneUpdatedSuccess"));
    } catch {
      toast.showError(t("device.errors.failedToUpdateTimezone"));
    } finally {
      setIsUpdating(false);
    }
  };

  /**
   * Renders individual timezone option in dropdown
   * @param item - Timezone list item
   * @returns Timezone option row
   */
  const renderTimezoneOption = ({ item }: { item: string }) => (
    <TouchableOpacity
      style={[
        globalStyles.dropdownItem,
        item === currentTimezone && globalStyles.dropdownItemSelected,
      ]}
      onPress={() => handleTimezoneSelect(item)}
    >
      <Text
        style={[
          globalStyles.dropdownItemText,
          item === currentTimezone && globalStyles.dropdownItemTextSelected,
        ]}
      >
        {item}
      </Text>
    </TouchableOpacity>
  );

  // If read-only (no write permission), display as static text
  if (!hasWritePermission && currentTimezone) {
    return (
      <View style={globalStyles.infoRow}>
        <Text style={globalStyles.infoLabel}>
          {t("device.settings.timezoneTitle")}:
        </Text>
        <Text
          style={styles.timezoneValue}
          {...testProps("text_timezone_settings")}
        >
          {currentTimezone}
        </Text>
      </View>
    );
  }

  // If writable, show editable dropdown
  return (
    <>
      <View style={globalStyles.infoRow}>
        <Text style={globalStyles.infoLabel}>
          {t("device.settings.timezoneTitle")}:
        </Text>
        <TouchableOpacity
          style={[
            styles.timezoneValueContainer,
            !isEditable && styles.disabled,
          ]}
          onPress={() => isEditable && setIsModalVisible(true)}
          disabled={!isEditable}
          {...testProps("button_timezone_settings")}
        >
          <Text
            style={styles.timezoneValue}
            numberOfLines={1}
            {...testProps("text_timezone_settings")}
          >
            {currentTimezone || t("device.settings.selectTimezone")}
          </Text>
          {isUpdating ? (
            <ActivityIndicator size="small" color={tokens.colors.primary} />
          ) : (
            <ChevronDown
              size={16}
              color={
                isEditable
                  ? tokens.colors.black
                  : tokens.colors.text_secondary
              }
            />
          )}
        </TouchableOpacity>
      </View>

      {/* Timezone Selection Modal */}
      <Modal
        visible={isModalVisible}
        transparent
        animationType="slide"
        onRequestClose={handleModalClose}
      >
        <Pressable
          style={globalStyles.dropdownOverlay}
          onPress={handleModalClose}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            style={globalStyles.bottomSheetKeyboardAvoidingView}
          >
            <Pressable
              style={globalStyles.dropdownModal}
              onPress={handleContentPress}
            >
              {/* Search Input */}
              <View style={globalStyles.dropdownSearchContainer}>
                <Search size={20} color={tokens.colors.text_secondary} />
                <TextInput
                  style={globalStyles.dropdownSearchInput}
                  placeholder={t("device.settings.searchTimezone")}
                  placeholderTextColor={tokens.colors.text_secondary}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {searchQuery.length > 0 && (
                  <TouchableOpacity onPress={() => setSearchQuery("")}>
                    <Text style={globalStyles.dropdownClearButton}>✕</Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* Timezone List */}
              <FlatList
                data={filteredTimezones}
                renderItem={renderTimezoneOption}
                keyExtractor={(item) => item}
                style={globalStyles.dropdownList}
                showsVerticalScrollIndicator={true}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={
                  <View style={globalStyles.dropdownEmptyState}>
                    <Text style={globalStyles.dropdownEmptyStateText}>
                      {t("device.settings.noTimezonesFound")}
                    </Text>
                  </View>
                }
              />
              <View style={globalStyles.bottomSafeArea} />
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>
    </>
  );
});

const styles = StyleSheet.create({
  timezoneValueContainer: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: tokens.spacing._5,
    minWidth: 0,
  },
  timezoneValue: {
    flexShrink: 1,
    fontSize: tokens.fontSize.sm,
    color: tokens.colors.black,
    fontFamily: tokens.fonts.medium,
    textAlign: "right",
  },
  disabled: {
    opacity: 0.5,
  },
});

export default DeviceTimezone;
