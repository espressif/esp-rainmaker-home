/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { Platform } from "react-native";
import Constants from "expo-constants";
import { getLocales } from "expo-localization";
import { PLATFORM_WEB } from "@shared/utils/constants";

/**
 * Supported deployment regions.
 *
 * - `global`: default RainMaker cloud (api.rainmaker.espressif.com).
 * - `cn`: China mainland cloud (api2.rainmaker.espressif.com.cn).
 */
export const REGION_GLOBAL = "global" as const;
export const REGION_CN = "cn" as const;

/**
 * Build-time region selector value, read from `APP_REGION` in `.env`
 * (surfaced via `app.config.ts` → `extra.appRegion`).
 *
 * - `cn` / `global`: force that region. Used by the Android CN / Global
 *   product flavors, which ship a single region's cloud + legal links.
 * - `auto`: resolve at runtime. Used by the single iOS binary, which selects
 *   CN by device locale and falls back to Global otherwise. On Android `auto`
 *   never means "detect" — see {@link getActiveRegion}.
 */
export const REGION_AUTO = "auto" as const;

/** ISO 3166-1 alpha-2 region code (lowercased) for China mainland. */
const CN_REGION_CODE = "cn";

export type AppRegion = typeof REGION_GLOBAL | typeof REGION_CN;
type ConfiguredRegion = AppRegion | typeof REGION_AUTO;

/**
 * Reads the configured region selector from `app.config` extra.
 * Defaults to `auto` when unset so a single iOS binary can resolve by locale.
 * @returns The configured region selector (`global` | `cn` | `auto`).
 */
function getConfiguredRegion(): ConfiguredRegion {
  const value = Constants.expoConfig?.extra?.appRegion as
    | ConfiguredRegion
    | undefined;
  if (value === REGION_CN || value === REGION_GLOBAL) {
    return value;
  }
  return REGION_AUTO;
}

/**
 * Best-effort, synchronous device region-code detection (e.g. "cn").
 *
 * Reads the device's Region setting (iOS: Settings → General → Language &
 * Region → Region) via expo-localization's synchronous `getLocales()`. This is
 * the runtime signal the single iOS binary uses when `APP_REGION=auto`.
 * Never called on Android — `getActiveRegion` short-circuits there, because
 * the installed APK already is the region.
 * @returns Lowercased ISO 3166-1 region code, or null when unavailable
 *   (e.g. the native module is absent in a test environment).
 */
function detectDeviceRegionCode(): string | null {
  try {
    return getLocales()[0]?.regionCode?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

/**
 * Region resolved from device detection, cached for the app session.
 *
 * Cached so every consumer — including module-scope reads like the legal-link
 * constants — sees one consistent region per launch. Without this, a user
 * changing the device Region setting mid-session would flip call-time readers
 * (SDK config, login providers) while import-time values stayed frozen,
 * leaving the app half-CN half-global against an already-configured SDK.
 */
let detectedRegion: AppRegion | null = null;

/**
 * Resolves the effective region for the running app.
 *
 * Resolution order:
 * 1. An explicit `cn` / `global` build-time selector always wins.
 * 2. Android never detects: we ship one APK per region (the `cn` / `global`
 *    product flavors), so the installed binary already *is* the region. The
 *    CN flavor pins `APP_REGION=cn`, therefore a leftover `auto` can only be
 *    the Global flavor. Detecting here would let the Global APK flip to the
 *    CN cloud, legal links and login options purely because the phone's
 *    Region is set to China — the device setting must not override which APK
 *    the user installed. (UI *language* is a separate concern and still
 *    follows the device locale; see `i18n.ts`.)
 * 3. Web `auto` resolves to `global`. An explicit `APP_REGION=cn` in
 *    `.env.web` still pins CN via rule 1; unlike iOS, `auto` never falls
 *    through to device-locale detection on web. Note that the `deploy:web`
 *    `WEB_DEPLOY_REGION` variable selects the CDN folder segment, not this
 *    RainMaker cloud region — the two are independent axes.
 * 4. iOS is a single binary for both regions, so `auto` resolves from the
 *    device Region setting, once per launch.
 * @returns `cn` or `global`.
 */
export function getActiveRegion(): AppRegion {
  const configured = getConfiguredRegion();
  if (configured === REGION_CN || configured === REGION_GLOBAL) {
    return configured;
  }
  if (Platform.OS === "android" || Platform.OS === PLATFORM_WEB) {
    return REGION_GLOBAL;
  }
  if (detectedRegion === null) {
    detectedRegion =
      detectDeviceRegionCode() === CN_REGION_CODE ? REGION_CN : REGION_GLOBAL;
  }
  return detectedRegion;
}

/**
 * Convenience predicate for CN-region builds / runtime.
 * @returns True when the active region is CN.
 */
export function isCnRegion(): boolean {
  return getActiveRegion() === REGION_CN;
}

/**
 * i18n key for the active region's display label ("Global" / "China"), for
 * showing which region/flavor the app is running as. Returns a key (not text)
 * so callers translate it with `t()` and it follows the UI language.
 * @returns `layout.shared.regionCn` for CN, else `layout.shared.regionGlobal`.
 */
export function getActiveRegionLabelKey(): string {
  return isCnRegion() ? "layout.shared.regionCn" : "layout.shared.regionGlobal";
}

// ─── Region-scoped runtime config ────────────────────────────────────────────
//
// app.config.ts builds one config block per region (identical shape, from the
// committed .env.global.example / .env.cn.example files) into `extra.regionConfigs`. The
// accessor below resolves the block for the active region. There is
// deliberately NO fallback to the removed legacy keys (extra.rmSdk,
// extra.rmSdkCn, extra.websiteLinks*, extra.activeSdk) — a missing block is a
// broken build and fails fast.

export interface RegionRmSdkConfig {
  baseUrl?: string;
  authUrl?: string;
  version?: string;
  clientId?: string;
  redirectUrl?: string;
  claimUrl?: string;
}

export interface RegionRmneoSdkConfig {
  baseUrl?: string;
  userApiBase?: string;
  awsRegion?: string;
  iotEndpoint?: string;
  oauthConfig?: RegionRmneoOauthConfig;
}

/**
 * Neo SDK `oauthConfig` values for the built-in RainMaker Neo.
 */
export interface RegionRmneoOauthConfig {
  authorizeUrl?: string;
  tokenUrl?: string;
  revokeUrl?: string;
  clientId?: string;
  /** The app's OAuth redirect for this region (`THIRD_PARTY_AUTH_REDIRECT_URL`). */
  redirectUri?: string;
  /** The web build's client id (`ESP_SSO_WEB_CLIENT_ID`). */
  webClientId?: string;
  /** The web build's OAuth redirect (`ESP_SSO_WEB_REDIRECT_URL`). */
  webRedirectUri?: string;
  scopes?: string;
  resource?: string;
}

export interface RegionWebsiteLinks {
  website?: string;
  /**
   * URL template with a `{lang}` placeholder substituted with the active UI
   * language by `getTermsOfUseLink`; a plain URL applies to all languages.
   */
  termsOfUse?: string;
  /**
   * URL template with a `{lang}` placeholder substituted with the active UI
   * language by `getPrivacyPolicyLink`; a plain URL applies to all languages.
   */
  privacyPolicy?: string;
}

export interface RegionFeatures {
  /** Third-party login providers offered in this region, in display order. */
  thirdPartyAuthProviders?: string[];
  /** Region-level feature availability flags (enable* keys, disable-only). */
  [flag: string]: boolean | string[] | undefined;
}

export interface RegionConfig {
  activeSdk?: string;
  rmSdk: RegionRmSdkConfig;
  rmneoSdk: RegionRmneoSdkConfig;
  websiteLinks: RegionWebsiteLinks;
  features: RegionFeatures;
}

/**
 * Returns the region config block for the active region.
 * @throws Error when `extra.regionConfigs.<region>` is absent — that means the
 *   binary was built from a checkout missing `.env.global.example` / `.env.cn.example` (or a
 *   stale native build predating the regionConfigs scheme). Fail fast rather
 *   than silently running against wrong-cloud defaults.
 */
export function getRegionConfig(): RegionConfig {
  const region = getActiveRegion();
  const config = (
    Constants.expoConfig?.extra?.regionConfigs as
      | Record<AppRegion, RegionConfig>
      | undefined
  )?.[region];
  if (!config) {
    throw new Error(
      `Missing extra.regionConfigs.${region} — rebuild the app with the committed .env.global.example / .env.cn.example region files present.`
    );
  }
  return config;
}
