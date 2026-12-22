/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useContext } from "react";
import { Platform } from "react-native";
import { useRouter } from "expo-router";

import {
  runtimeConfigManager,
  type SDKConfig,
} from "@config/runtime.config";
import { getResolvedActiveSdk } from "@config/sdk.config";
import type { SDKIdentifier } from "@config/sdk.identifiers";
import {
  getBuiltInClassicSdkId,
  getBuiltInNeoSdkId,
} from "@config/sdkSession.config";
import { getRegionConfig } from "@config/region.config";
import asyncStorageAdapter from "@native-adaptors/implementations/ESPAsyncStorage";
import { AppRestartContext } from "@context/appRestart.context";
import { useApplyDeploymentSwitch } from "@shared/hooks/useApplyDeploymentSwitch";
import { syncSaved } from "@shared/runtimeStyle/store";
import { clearWebBrandUrlHash } from "@shared/runtimeStyle/webBrandParam";
import { AUTH_LOGIN_SCREEN_ROUTE, PLATFORM_WEB } from "@shared/utils/constants";

import type { PlatformKind, PlatformOption } from "../config/platformOptions";

export interface UseLandingReturn {
  /** Handle a tap on a Landing option card. */
  selectPlatform: (option: PlatformOption) => Promise<void>;
}

/**
 * Resolves the built-in {SDK id, cloud config} for a RainMaker Classic / RainMaker Neo selection
 * from the active region's committed config. RainMaker Classic maps to the Matter-capable
 * RainMaker stack, RainMaker Neo to the Matter-capable RainMaker Neo stack (mirrors the region defaults and
 * the scan-config normalization).
 */
function resolveBuiltInSelection(kind: "classic" | "neo"): {
  sdk: SDKIdentifier;
  config: SDKConfig;
} {
  const region = getRegionConfig();
  return kind === "neo"
    ? { sdk: getBuiltInNeoSdkId(), config: region.rmneoSdk as SDKConfig }
    : { sdk: getBuiltInClassicSdkId(), config: region.rmSdk as SDKConfig };
}

/**
 * Whether the SDK layer already runs on this built-in deployment: the same
 * deployment kind is active, or none is saved yet and the build default runs
 * this SDK.
 */
function isBuiltInAlreadyActive(
  kind: "classic" | "neo",
  sdk: SDKIdentifier,
): boolean {
  if (getResolvedActiveSdk() !== sdk) return false;
  const active = runtimeConfigManager.deploymentKind;
  return active === null || active === kind;
}

/**
 * Landing screen behaviour: pick a backend platform.
 *
 * - `ownDeployment` → open the QR Config Scan flow (custom deployment).
 * - `classic` / `neo` → persist the built-in SDK + region cloud config and
 *   restart so the SDK layer re-initialises. If that backend and config are
 *   already active, skip the restart and go straight to auth.
 *
 * Choosing a built-in backend clears any saved brand; if that changes the style,
 * the JS runtime reloads so theme tokens are rebuilt.
 */
export function useLanding(): UseLandingReturn {
  const router = useRouter();
  const { restartApp } = useContext(AppRestartContext);
  const { applyDeploymentSwitch } = useApplyDeploymentSwitch({
    logPrefix: "[Landing]",
  });

  /**
   * Goes back when there is a screen below (usually Login), otherwise replaces
   * this screen with Login.
   */
  const goToAuth = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      // `replace`, not `push`: Landing is the root here (first launch), and
      // the choice was just persisted so Landing is skipped from now on.
      // Pushing would strand it under Login — and then under Home, since
      // login replaces only the top entry.
      router.replace(AUTH_LOGIN_SCREEN_ROUTE);
    }
  }, [router]);

  /**
   * Drops a private `#brand=` URL theme on web before showing public Classic / Neo.
   * @returns True when the page is reloading without the brand hash
   */
  const dropWebBrandHashIfPresent = useCallback((): boolean => {
    if (Platform.OS !== PLATFORM_WEB) return false;
    return clearWebBrandUrlHash();
  }, []);

  const selectPlatform = useCallback(
    async (option: PlatformOption) => {
      const kind: PlatformKind = option.kind;

      if (kind === "ownDeployment") {
        // Same flow the hidden 5-tap logo gesture opens.
        router.push("/(config)/ConfigScan" as never);
        return;
      }

      const { sdk, config } = resolveBuiltInSelection(kind);
      const alreadyActive = isBuiltInAlreadyActive(kind, sdk);

      // Already on the requested backend and config: persist the choice so
      // Landing is skipped on every later launch (it is the persisted selection,
      // not the build default, that marks Landing as passed), then route to
      // Login — no re-init/restart needed since the SDK is already active. If
      // Landing was pushed (from the Login deployment banner), pop back instead.
      if (alreadyActive) {
        await runtimeConfigManager.applyAndPersist(sdk, config, kind);
        if (dropWebBrandHashIfPresent()) {
          return;
        }
        // Clears any saved brand; reloads the JS runtime if that changes the style.
        try {
          if (await syncSaved()) {
            restartApp();
            return;
          }
        } catch (error: unknown) {
          console.warn("[Landing] Could not drop the saved brand:", error);
        }
        goToAuth();
        return;
      }

      await runtimeConfigManager.applyAndPersist(sdk, config, kind);
      // Wipe session data; runtime config + language keys are protected in
      // asyncStorageAdapter.clear(), so the selection just made survives.
      await asyncStorageAdapter.clear();

      if (dropWebBrandHashIfPresent()) {
        return;
      }

      // Clears any saved brand. Theme tokens are built at JS load, so a change
      // reloads the JS runtime.
      try {
        if (await syncSaved()) {
          restartApp();
          return;
        }
      } catch (error: unknown) {
        console.warn("[Landing] Could not drop the saved brand:", error);
      }

      await applyDeploymentSwitch();
    },
    [router, restartApp, applyDeploymentSwitch, goToAuth, dropWebBrandHashIfPresent],
  );

  return { selectPlatform };
}
