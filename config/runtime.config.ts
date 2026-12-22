/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { ESPCDFStorageAdapterInterface } from "@store";
import asyncStorageAdapter from "@native-adaptors/implementations/ESPAsyncStorage";
import {
  isRmneoStackSdkId,
  normalizeSdkIdentifier,
  type SDKIdentifier,
} from "./sdk.identifiers";
import { normalizePersistedSdkId } from "./sdkSession.config";
import { RUNTIME_CONFIG_STORAGE_KEYS } from "./runtime.keys.config";
import { getRegionConfig } from "./region.config";

export type { SDKIdentifier } from "./sdk.identifiers";

/** Where a runtime config comes from: built-in Classic, built-in Neo, or a scanned private deployment. */
export const DEPLOYMENT_KIND = {
  RMCLASSIC: "classic",
  RMNEO: "neo",
  PRIVATE: "private",
} as const;

/** One of the {@link DEPLOYMENT_KIND} values. */
export type DeploymentKind =
  (typeof DEPLOYMENT_KIND)[keyof typeof DEPLOYMENT_KIND];

const DEPLOYMENT_KINDS: readonly string[] = Object.values(DEPLOYMENT_KIND);

/**
 * Origin of the deployment's own admin dashboard, when it publishes one. A private
 * deployment hosts its legal pages there, so the app links to those instead of
 * Espressif's. Absent for RainMaker Classic / RainMaker Neo, which keep the region defaults.
 */
interface DeploymentDashboard {
  dashboardUrl?: string;
}

/**
 * URL of the brand.json a scanned deployment publishes next to its client outputs,
 * fetched at every launch. Absent for built-in deployments and inline-JSON scans.
 */
interface DeploymentBrand {
  brandUrl?: string;
}

export interface ESPRMRuntimeConfig extends DeploymentDashboard, DeploymentBrand {
  baseUrl?: string;
  claimUrl?: string;
  version?: string;
  authUrl?: string;
  clientId?: string;
  redirectUrl?: string;
  authProviders?: string[];
}

/**
 * OAuth settings of a scanned RainMaker Neo deployment, read from its client
 * outputs (`espuser-base`). The redirect and scopes come from the region config.
 */
export interface DeploymentOauthConfig {
  authorizeUrl: string;
  tokenUrl: string;
  revokeUrl: string;
  clientId: string;
  resource?: string;
}

export interface ESPRMNeoRuntimeConfig extends DeploymentDashboard, DeploymentBrand {
  baseUrl?: string;
  userApiBase?: string;
  awsRegion?: string;
  iotEndpoint?: string;
  oauthConfig?: DeploymentOauthConfig;
}

export type SDKConfig = ESPRMRuntimeConfig | ESPRMNeoRuntimeConfig;

export interface ScannedConfigPayload {
  version?: number;
  sdk: SDKIdentifier;
  config: SDKConfig;
}

export { RUNTIME_CONFIG_STORAGE_KEYS } from "./runtime.keys.config";

/** A remembered private-deployment selection (scanned config). */
export interface PrivateDeployment {
  sdk: SDKIdentifier;
  config: SDKConfig;
}

class RuntimeConfigManager {
  private _sdk: SDKIdentifier | null = null;
  private _config: SDKConfig | null = null;
  private _kind: DeploymentKind | null = null;
  private _privateDeployment: PrivateDeployment | null = null;
  private _termsAcceptedKind: DeploymentKind | null = null;
  private _storageAdapter: ESPCDFStorageAdapterInterface;

  constructor(storageAdapter: ESPCDFStorageAdapterInterface = asyncStorageAdapter) {
    this._storageAdapter = storageAdapter;
  }

  /**
   * Turns a raw storage string into a session-safe SDK id.
   *
   * 1. {@link normalizeSdkIdentifier} — accept only the four known ids; anything
   *    else becomes `null` so callers can drop the key and fall back to env.
   * 2. {@link normalizePersistedSdkId} — apply the same platform rules as Landing
   *    / scan (`finalizeSessionSdkId` in sdkSession.config): on native, when
   *    region `ACTIVE_SDK` is Matter, upgrade Neo base → Neo Matter; when it is
   *    not, downgrade Matter ids to their base twins. On web, always downgrade
   *    Matter → base (web has no Matter adaptors).
   *
   * Used for both the active runtime SDK and the remembered private deployment.
   *
   * @param stored - Raw id read from storage (may be null, unknown, or legacy).
   * @returns Canonical platform-adjusted id, or `null` when unrecognized.
   */
  private _rehydrateSdkId(stored: string | null): SDKIdentifier | null {
    const normalized = normalizeSdkIdentifier(stored);
    return normalized ? normalizePersistedSdkId(normalized) : null;
  }

  /**
   * Load persisted runtime config from storage adapter.
   * Must be called ONCE at app startup (in _layout.tsx), before any
   * SDK is configured or any screen is rendered.
   *
   * Unrecognized SDK ids are dropped so the env default applies.
   */
  async loadFromStorage(): Promise<void> {
    try {
      const sdk = await this._storageAdapter.getItem(RUNTIME_CONFIG_STORAGE_KEYS.SDK);
      const raw = await this._storageAdapter.getItem(RUNTIME_CONFIG_STORAGE_KEYS.CONFIG);

      if (sdk) {
        const normalized = this._rehydrateSdkId(sdk);
        if (normalized) {
          this._sdk = normalized;
        } else {
          // Unrecognized id cannot activate any adaptor — drop it so env default applies.
          this._sdk = null;
          await this._storageAdapter.removeItem(RUNTIME_CONFIG_STORAGE_KEYS.SDK);
        }
      }
      if (raw) {
        this._config = JSON.parse(raw) as SDKConfig;
      }
    } catch {
      this._sdk = null;
      this._config = null;
    }

    // Remembered private deployment is independent of the active config: a
    // failure to read it must not discard the active one.
    try {
      const privateSdk = await this._storageAdapter.getItem(
        RUNTIME_CONFIG_STORAGE_KEYS.PRIVATE_SDK
      );
      const privateRaw = await this._storageAdapter.getItem(
        RUNTIME_CONFIG_STORAGE_KEYS.PRIVATE_CONFIG
      );
      const normalizedPrivateSdk = this._rehydrateSdkId(privateSdk);
      if (normalizedPrivateSdk && privateRaw) {
        this._privateDeployment = {
          sdk: normalizedPrivateSdk,
          config: JSON.parse(privateRaw) as SDKConfig,
        };
      } else {
        this._privateDeployment = null;
        if (privateSdk || privateRaw) {
          await this._storageAdapter.removeItem(
            RUNTIME_CONFIG_STORAGE_KEYS.PRIVATE_SDK
          );
          await this._storageAdapter.removeItem(
            RUNTIME_CONFIG_STORAGE_KEYS.PRIVATE_CONFIG
          );
        }
      }
    } catch {
      this._privateDeployment = null;
    }

    await this._loadDeploymentKind();

    try {
      const accepted = await this._storageAdapter.getItem(
        RUNTIME_CONFIG_STORAGE_KEYS.TERMS_ACCEPTED_KIND
      );
      this._termsAcceptedKind =
        accepted && DEPLOYMENT_KINDS.includes(accepted)
          ? (accepted as DeploymentKind)
          : null;
    } catch {
      this._termsAcceptedKind = null;
    }
  }

  /**
   * Reads the deployment kind of the active config. A config saved
   * without one gets it once from {@link _inferDeploymentKind}.
   */
  private async _loadDeploymentKind(): Promise<void> {
    if (!this.isRuntimeConfigActive) {
      this._kind = null;
      return;
    }
    try {
      const stored = await this._storageAdapter.getItem(
        RUNTIME_CONFIG_STORAGE_KEYS.KIND
      );
      if (stored && DEPLOYMENT_KINDS.includes(stored)) {
        this._kind = stored as DeploymentKind;
        return;
      }
      this._kind = this._inferDeploymentKind();
      await this._storageAdapter.setItem(
        RUNTIME_CONFIG_STORAGE_KEYS.KIND,
        this._kind
      );
    } catch {
      this._kind = this._inferDeploymentKind();
    }
  }

  /**
   * Deployment kind of an active config that was saved without one. Built-in
   * only when its base URL is the region's built-in one, otherwise private.
   */
  private _inferDeploymentKind(): DeploymentKind {
    const saved = this._privateDeployment;
    const baseUrl = this._config?.baseUrl;
    if (saved && saved.sdk === this._sdk && saved.config.baseUrl === baseUrl) {
      return DEPLOYMENT_KIND.PRIVATE;
    }
    const region = getRegionConfig();
    if (isRmneoStackSdkId(this._sdk)) {
      return baseUrl === region.rmneoSdk?.baseUrl
        ? DEPLOYMENT_KIND.RMNEO
        : DEPLOYMENT_KIND.PRIVATE;
    }
    return baseUrl === region.rmSdk?.baseUrl
      ? DEPLOYMENT_KIND.RMCLASSIC
      : DEPLOYMENT_KIND.PRIVATE;
  }

  /**
   * Remember a scanned (private deployment) config so the user can return to
   * it later without re-scanning the QR code. Stored separately from the
   * active config, which RainMaker Classic / RainMaker Neo selections overwrite.
   */
  async rememberPrivateDeployment(
    sdk: SDKIdentifier,
    config: SDKConfig
  ): Promise<void> {
    await this._storageAdapter.setItem(
      RUNTIME_CONFIG_STORAGE_KEYS.PRIVATE_SDK,
      sdk
    );
    await this._storageAdapter.setItem(
      RUNTIME_CONFIG_STORAGE_KEYS.PRIVATE_CONFIG,
      JSON.stringify(config)
    );
    this._privateDeployment = { sdk, config };
  }

  /**
   * Validate, persist, and apply a newly scanned config payload.
   * Called by ConfigScan screen after JSON is fetched and validated.
   * @param sdk - Target SDK id (must be a supported {@link SDKIdentifier})
   * @param config - Cloud config for that SDK
   * @param kind - Deployment kind of the config
   */
  async applyAndPersist(
    sdk: SDKIdentifier,
    config: SDKConfig,
    kind: DeploymentKind
  ): Promise<void> {
    await this._storageAdapter.setItem(RUNTIME_CONFIG_STORAGE_KEYS.SDK, sdk);
    await this._storageAdapter.setItem(
      RUNTIME_CONFIG_STORAGE_KEYS.CONFIG,
      JSON.stringify(config)
    );
    await this._storageAdapter.setItem(RUNTIME_CONFIG_STORAGE_KEYS.KIND, kind);
    if (this._termsAcceptedKind !== null && this._termsAcceptedKind !== kind) {
      await this._storageAdapter.removeItem(
        RUNTIME_CONFIG_STORAGE_KEYS.TERMS_ACCEPTED_KIND
      );
      this._termsAcceptedKind = null;
    }
    this._sdk = sdk;
    this._config = config;
    this._kind = kind;
  }

  /**
   * Remove runtime config from storage (debug / dev reset only).
   * After calling this, restart the app to revert to compile-time defaults.
   */
  async reset(): Promise<void> {
    await this._storageAdapter.removeItem(RUNTIME_CONFIG_STORAGE_KEYS.SDK);
    await this._storageAdapter.removeItem(RUNTIME_CONFIG_STORAGE_KEYS.CONFIG);
    await this._storageAdapter.removeItem(RUNTIME_CONFIG_STORAGE_KEYS.KIND);
    await this._storageAdapter.removeItem(
      RUNTIME_CONFIG_STORAGE_KEYS.PRIVATE_SDK
    );
    await this._storageAdapter.removeItem(
      RUNTIME_CONFIG_STORAGE_KEYS.PRIVATE_CONFIG
    );
    await this._storageAdapter.removeItem(
      RUNTIME_CONFIG_STORAGE_KEYS.ACTIVE_BRAND_JSON
    );
    await this._storageAdapter.removeItem(
      RUNTIME_CONFIG_STORAGE_KEYS.TERMS_ACCEPTED_KIND
    );
    this._termsAcceptedKind = null;
    this._sdk = null;
    this._config = null;
    this._kind = null;
    this._privateDeployment = null;
  }

  get activeSdk(): SDKIdentifier | null {
    return this._sdk;
  }

  get config(): SDKConfig | null {
    return this._config;
  }

  /** Deployment kind of the active config, or null when none is active. */
  get deploymentKind(): DeploymentKind | null {
    return this._kind;
  }

  /** True when the terms were accepted for the active deployment kind. */
  get areTermsAccepted(): boolean {
    return this._kind !== null && this._termsAcceptedKind === this._kind;
  }

  /** Saves that the terms were accepted for the active deployment kind. */
  async acceptTerms(): Promise<void> {
    if (this._kind === null) return;
    await this._storageAdapter.setItem(
      RUNTIME_CONFIG_STORAGE_KEYS.TERMS_ACCEPTED_KIND,
      this._kind
    );
    this._termsAcceptedKind = this._kind;
  }

  /** Last scanned private deployment, or null if none was ever configured. */
  get privateDeployment(): PrivateDeployment | null {
    return this._privateDeployment;
  }

  get isRuntimeConfigActive(): boolean {
    return this._sdk !== null && this._config !== null;
  }
}

export const runtimeConfigManager = new RuntimeConfigManager();
