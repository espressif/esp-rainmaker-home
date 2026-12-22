/*
 * SPDX-FileCopyrightText: 2025 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { NativeModules } from "react-native";

const { ESPOauthModule } = NativeModules;

interface ESPOauthInterface {
  /**
   * Gets the OAuth code from the ESP OAuth module.
   * @param url - The URL to get the OAuth code from.
   * @returns Promise<string> - The OAuth code.
   */
  getOauthCode(url: string): Promise<string>;

  /**
   * Opens the authorization URL and resolves with the full redirect URL.
   * @param url - The authorization URL to open.
   * @param redirectUri - The redirect URI registered for the request.
   * @returns The redirect URL, or null when the person closes the sheet (iOS).
   */
  openAuthSession(url: string, redirectUri: string): Promise<string | null>;
}

export default ESPOauthModule as ESPOauthInterface;
