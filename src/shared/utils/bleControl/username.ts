/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import Constants from "expo-constants";

import { BLE_CONTROL_DEFAULT_USERNAME } from "@shared/utils/constants";

/**
 * Security 2 username for BLE sessions, from `extra.bleControl.defaultUsername`.
 * @returns Trimmed configured username, or {@link BLE_CONTROL_DEFAULT_USERNAME} when missing or blank
 */
export function bleControlUsername(): string {
  const configured = Constants.expoConfig?.extra?.bleControl?.defaultUsername;
  const username = typeof configured === "string" ? configured.trim() : "";
  return username || BLE_CONTROL_DEFAULT_USERNAME;
}
