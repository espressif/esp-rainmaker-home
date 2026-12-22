/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { getResolvedActiveSdk, getSdkOAuthProviders, isBuiltInNeoActive, SDK_FEATURE_MAP } from '@config/sdk.config';
import { getRegionConfig } from '@config/region.config';
import { OAUTH_PROVIDER_ESP_SSO, PLATFORM_WEB } from '@shared/utils/constants';

/**
 * All controllable feature keys in the application.
 *
 * Essential (always enabled, not configurable):
 *   provisioning, deviceManagement
 *
 * SDK-gated (RMNeo = false):
 *   scenes, transferGroupSharing, ota, automationRetrigger, accountDeletion,
 *   aiAgent, voiceAssistants
 *
 * Both SDKs, with stack-specific providers (see `getEnabledOAuthProviders`):
 *   thirdPartyAuth — Classic: the region's provider list; RMNeo: the list
 *   from `getSdkOAuthProviders`
 *
 * Both SDKs supported (env-only control):
 *   automations, softAPProvisioning
 *
 * SDK-gated (RMNeo / rainmaker-neo-base-sdk only):
 *   controlGroups — device control groups (homogeneous subgroups); not on rainmaker-base-sdk or rainmaker-matter-sdk
 *   secondaryGroupManagement — secondary users get RainMaker Neo's group-management surface:
 *   browse/manage rooms (listing, rename, delete-if-empty) and rename the home
 *   (backend grants `group:update` + subgroup permissions to secondary access;
 *   classic RM keeps group/room management primary-only)
 *
 * Stack behaviour (SDK map only — no region/binary env switch):
 *   nicknameEditing — the profile nickname can be edited (`updateName`); off on RMNeo
 *   hybridMatterAutomation — RainMaker + Matter hybrids may take part in
 *   automations, only pure Matter is excluded (RMNeo); classic excludes every
 *   Matter-backed node
 *   offlineDeviceSchedules — offline devices stay selectable as schedule targets (RMNeo)
 *   onNetworkDiscoveryViaLocalControl — on-network provisioning finds devices on the
 *   shared local-control mDNS service and probes their security (RMNeo);
 *   classic uses the dedicated challenge-response service
 *   timezoneLiveVerify — a node timezone write is confirmed by reading the Time
 *   param back over MQTT (RMNeo); classic treats an accepted write as done
 */
export type FeatureKey =
  | 'scenes'
  | 'schedules'
  | 'automations'
  | 'automationRetrigger'
  | 'localControl'
  | 'bleControl'
  | 'notifications'
  | 'groupSharing'
  | 'subGroupSharing'
  | 'transferGroupSharing'
  | 'ota'
  | 'aiAgent'
  | 'thirdPartyAuth'
  | 'voiceAssistants'
  | 'controlGroups'
  | 'secondaryGroupManagement'
  | 'onNetworkProvisioning'
  | 'softApProvisioning'
  | 'matterCommissioning'
  | 'backendSelector'
  | 'accountDeletion'
  | 'nicknameEditing'
  | 'hybridMatterAutomation'
  | 'offlineDeviceSchedules'
  | 'onNetworkDiscoveryViaLocalControl'
  | 'timezoneLiveVerify'
  | 'bleOnlyProvisioning';

/**
 * Maps each FeatureKey to its corresponding key in the features block
 * of Constants.expoConfig.extra.features (set in app.config.ts).
 */
const ENV_KEY_MAP: Record<FeatureKey, string> = {
  scenes:                 'enableScenes',
  schedules:              'enableSchedules',
  automations:            'enableAutomations',
  automationRetrigger:    'enableAutomationRetrigger',
  localControl:           'enableLocalControl',
  bleControl:             'enableBleControl',
  notifications:          'enableNotifications',
  groupSharing:           'enableGroupSharing',
  subGroupSharing:        'enableSubGroupSharing',
  transferGroupSharing:   'enableTransferGroupSharing',
  ota:                    'enableOta',
  aiAgent:                'enableAiAgent',
  thirdPartyAuth:         'enableThirdPartyAuth',
  voiceAssistants:        'enableVoiceAssistants',
  controlGroups:          'enableControlGroups',
  secondaryGroupManagement: 'enableSecondaryGroupManagement',
  onNetworkProvisioning:  'enableOnNetworkProvisioning',
  /** Opt-in only — absent or false in env keeps SoftAP off (see `resolveSoftApProvisioning`). */
  softApProvisioning:     'enableSoftApProvisioning',
  // SDK-capability only: no region/binary env switch, so the SDK map decides.
  matterCommissioning:    'enableMatterCommissioning',
  backendSelector:        'enableBackendSelector',
  // SDK-capability only: Neo has no account-deletion API; RM / Matter support it.
  accountDeletion:        'enableAccountDeletion',
  // SDK-capability only: stack behaviour, no region/binary env switch.
  nicknameEditing:        'enableNicknameEditing',
  hybridMatterAutomation: 'enableHybridMatterAutomation',
  offlineDeviceSchedules: 'enableOfflineDeviceSchedules',
  onNetworkDiscoveryViaLocalControl: 'enableOnNetworkDiscoveryViaLocalControl',
  timezoneLiveVerify:     'enableTimezoneLiveVerify',
  bleOnlyProvisioning:    'enableBleOnlyProvisioning',
};

/**
 * SoftAP is opt-in: disabled unless region or binary env explicitly sets
 * `enableSoftApProvisioning` to true. SDK capability can still hard-block.
 */
function resolveSoftApProvisioning(
  sdkCaps: Record<string, boolean | readonly string[]>,
  regionFeatures: Record<string, boolean | readonly string[] | string[] | undefined>,
  binaryEnv: Record<string, boolean>,
): boolean {
  if (sdkCaps.softApProvisioning === false) return false;
  return (
    regionFeatures.enableSoftApProvisioning === true ||
    binaryEnv.enableSoftApProvisioning === true
  );
}

/**
 * Returns the current feature flag state by cascading three disable-only
 * levels:
 *
 *   Level 3 (SDK capability) — hard gate. If the active SDK does not support
 *   a feature, it is disabled regardless of any config.
 *
 *   Level 2 (region availability) — data from the committed region env files
 *   (.env.global.example / .env.cn.example → extra.regionConfigs.<region>.features). E.g.
 *   voice assistants are off in the CN region. Resolved at runtime, so the
 *   single iOS binary follows the region it detects at startup.
 *
 *   Level 1 (binary .env switch) — extra.features from the per-binary .env;
 *   disables what a specific BINARY cannot support (e.g. notifications on the
 *   Android CN build, which ships without FCM).
 *
 * No level can enable what a lower level disabled, with two platform exceptions:
 * notifications are a push-transport capability rather than a region policy, so
 * they stay available on iOS (APNs, every region) regardless of the region /
 * binary ENABLE_NOTIFICATIONS flag — that flag exists to disable the Android CN
 * flavor only. SoftAP requires joining the device Wi-Fi AP, which browsers
 * cannot do, so it stays off on web even if the env flag is missing. This is a
 * FUNCTION (not a const) so it reads the active SDK, region, and platform at
 * call time.
 */
export function getFeatures(): Record<FeatureKey, boolean> {
  const sdk = getResolvedActiveSdk();
  const binaryEnv = (Constants.expoConfig?.extra?.features || {}) as Record<string, boolean>;
  const regionFeatures = getRegionConfig().features;
  const sdkCaps = SDK_FEATURE_MAP[sdk] ?? {};
  const resolve = (key: FeatureKey): boolean => {
    // Level 3: SDK capability is the hard gate — cannot be overridden upward
    if (sdkCaps[key] === false) return false;
    // Notifications are a per-binary push-transport capability, not a region
    // policy: ENABLE_NOTIFICATIONS=false in .env.cn.example exists only to turn off the
    // Android CN flavor, which ships without Firebase/FCM. iOS ships APNs in
    // every region, so on iOS notifications stay available whenever the SDK
    // allows — the region/binary env disable applies to Android only.
    if (key === 'notifications' && Platform.OS === 'ios') return true;
    // SoftAP needs the phone to join the device AP — browsers cannot, so the
    // Add Device entry stays hidden on web even if ENABLE_SOFTAP_PROVISIONING
    // is absent from the env file used for that build.
    if (key === 'softApProvisioning' && Platform.OS === PLATFORM_WEB) return false;
    // Matter commissioning uses native stacks; keep Add Device / QR Matter
    // entry points off on web regardless of ENABLE_MATTER_COMMISSIONING.
    if (key === 'matterCommissioning' && Platform.OS === PLATFORM_WEB) return false;
    // On-network provisioning needs LAN discovery + local-control transports
    // the web adaptors don't implement — hide the Add Device row so users
    // don't hit a dead-end flow, regardless of ENABLE_ON_NETWORK_PROVISIONING.
    if (key === 'onNetworkProvisioning' && Platform.OS === PLATFORM_WEB) return false;
    // Local control (LAN direct-to-device) also relies on native mDNS +
    // protocomm transports the web adaptors don't implement; keep it off
    // regardless of ENABLE_LOCAL_CONTROL so the client always goes cloud.
    if (key === 'localControl' && Platform.OS === PLATFORM_WEB) return false;
    // BLE control needs the native BLE modules; web has none.
    if (key === 'bleControl' && Platform.OS === PLATFORM_WEB) return false;
    // Level 2: region availability (data-driven, from .env.global.example / .env.cn.example)
    if (regionFeatures[ENV_KEY_MAP[key]] === false) return false;
    // Level 1: binary .env switch — can only disable
    if (binaryEnv[ENV_KEY_MAP[key]] === false) return false;
    return true;
  };

  return {
    scenes:                 resolve('scenes'),
    schedules:              resolve('schedules'),
    automations:            resolve('automations'),
    automationRetrigger:    resolve('automationRetrigger'),
    localControl:           resolve('localControl'),
    bleControl:             resolve('bleControl'),
    notifications:          resolve('notifications'),
    groupSharing:           resolve('groupSharing'),
    subGroupSharing:        resolve('subGroupSharing'),
    transferGroupSharing:   resolve('transferGroupSharing'),
    ota:                    resolve('ota'),
    aiAgent:                resolve('aiAgent'),
    thirdPartyAuth:         resolve('thirdPartyAuth'),
    voiceAssistants:        resolve('voiceAssistants'),
    controlGroups:          resolve('controlGroups'),
    secondaryGroupManagement: resolve('secondaryGroupManagement'),
    onNetworkProvisioning:  resolve('onNetworkProvisioning'),
    softApProvisioning:     resolveSoftApProvisioning(sdkCaps, regionFeatures, binaryEnv),
    matterCommissioning:    resolve('matterCommissioning'),
    backendSelector:        resolve('backendSelector'),
    accountDeletion:        resolve('accountDeletion'),
    nicknameEditing:        resolve('nicknameEditing'),
    hybridMatterAutomation: resolve('hybridMatterAutomation'),
    offlineDeviceSchedules: resolve('offlineDeviceSchedules'),
    onNetworkDiscoveryViaLocalControl: resolve('onNetworkDiscoveryViaLocalControl'),
    timezoneLiveVerify:     resolve('timezoneLiveVerify'),
    bleOnlyProvisioning:    resolve('bleControl') && resolve('bleOnlyProvisioning'),
  };
}

/**
 * Whether the Google provider should use the native account picker instead of
 * the hosted browser OAuth flow.
 *
 * Like `isNativeAppleSignInEnabled`, NOT a FeatureKey: it picks a transport for
 * one provider. It is also separate from the client ids, which only decide
 * whether the build CAN show the picker — they are build identity, and the
 * single iOS binary carries .env.global's ids in every region, so a per-region
 * off switch has to be this. Requires Android or iOS, third-party auth (SDK /
 * region / binary cascade), and ENABLE_NATIVE_GOOGLE_SIGN_IN — disable-only, so
 * an absent key means enabled; CN sets it false.
 *
 * A false result is not a dead end — the SDK uses the hosted flow instead.
 */
export function isNativeGoogleSignInEnabled(): boolean {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return false;
  if (!getFeatures().thirdPartyAuth) return false;
  return getRegionConfig().features.enableNativeGoogleSignIn === true;
}

/**
 * Whether the Apple provider should use the system Sign in with Apple sheet
 * instead of the hosted browser OAuth flow.
 *
 * Deliberately NOT a FeatureKey: this selects a transport for one provider, not
 * whether a product surface exists, so it sits outside the FeatureKey cascade.
 * Three conditions, all required:
 *
 *   • iOS — Android has no native Sign in with Apple.
 *   • third-party auth available at all (SDK / region / binary cascade).
 *   • the active region allows it via ENABLE_NATIVE_APPLE_SIGN_IN, which gates on
 *     whether that deployment's backend supports the `apple` federated
 *     provider. Disable-only: an absent key means enabled; CN sets it false.
 *
 * A false result is not a dead end — the SDK uses the hosted flow instead.
 */
export function isNativeAppleSignInEnabled(): boolean {
  if (Platform.OS !== 'ios') return false;
  if (!getFeatures().thirdPartyAuth) return false;
  return getRegionConfig().features.enableNativeAppleSignIn === true;
}

/**
 * Returns the list of enabled OAuth providers for the Login screen, in
 * display order. A stack that defines its own providers decides the list
 * (RMNeo, see `getSdkOAuthProviders`); Classic uses the region's
 * list from the committed region env files (CN lists WeChat + Apple, global
 * lists Google + Apple). The region's list is skipped on web, as its sign-in
 * runs through `getOauthCode`, which the web OAuth adaptor does not implement.
 * Returns an empty array when thirdPartyAuth is disabled at any level.
 */
export function getEnabledOAuthProviders(): string[] {
  const f = getFeatures();
  if (!f.thirdPartyAuth) return [];
  const regionProviders =
    Platform.OS === PLATFORM_WEB
      ? []
      : getRegionConfig().features.thirdPartyAuthProviders;
  return [...(getSdkOAuthProviders() ?? regionProviders ?? [])];
}

/** Whether the active deployment signs in on the ESP SSO page. */
export function isEspSsoSignIn(): boolean {
  return getEnabledOAuthProviders().includes(OAUTH_PROVIDER_ESP_SSO);
}

/**
 * Whether the built-in Neo deployment is active and signs in on the ESP SSO
 * page. A scanned private deployment with its own sign-in page is not.
 */
export function isEspressifAccountSignIn(): boolean {
  return isBuiltInNeoActive() && isEspSsoSignIn();
}
