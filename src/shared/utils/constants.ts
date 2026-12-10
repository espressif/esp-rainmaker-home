/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { getRegionConfig } from "@config/region.config";
import {
  MATTER_DEVICE_TYPE_DOOR_LOCK,
  MATTER_DEVICE_TYPE_HUMIDITY_SENSOR,
  MATTER_DEVICE_TYPE_ILLUMINANCE_SENSOR,
  MATTER_DEVICE_TYPE_OCCUPANCY_SENSOR,
  MATTER_DEVICE_TYPE_RVC,
  MATTER_DEVICE_TYPE_TEMPERATURE_SENSOR,
} from "@config/matter.identifiers";

/**
 * `extractDeviceType` values with no meaningful power param for card UI: DeviceCard uses node
 * connectivity (`isConnected`) for `getDeviceImage` instead of `ESPRM_POWER_PARAM_TYPE`.
 */
export {
  MATTER_DEVICE_TYPE_DOOR_LOCK,
  MATTER_DEVICE_TYPE_HUMIDITY_SENSOR,
  MATTER_DEVICE_TYPE_ILLUMINANCE_SENSOR,
  MATTER_DEVICE_TYPE_OCCUPANCY_SENSOR,
  MATTER_DEVICE_TYPE_RVC,
  MATTER_DEVICE_TYPE_TEMPERATURE_SENSOR,
};

// CONSTANTS
export const TOAST_ANIMATION_DURATION = "200ms";
/** Pixels a toast must travel before swipe dismisses it. */
export const TOAST_SWIPE_DISMISS_THRESHOLD = 50;
/** Horizontal inset from screen edges for the custom toast overlay. */
export const TOAST_EDGE_PADDING = 16;
/**
 * Mirrors `Header` top padding: iOS uses a fraction of window height;
 * Android uses safe-area inset plus this extra.
 */
export const HEADER_IOS_TOP_RATIO = 0.06;
export const HEADER_ANDROID_INSET_EXTRA = 10;
/** Approximate header content row height (back / title touch target). */
export const HEADER_CONTENT_HEIGHT_IOS = 44;
export const HEADER_CONTENT_HEIGHT_ANDROID = 48;
/**
 * Tamagui ToastProvider only supports one swipe axis. Custom toast UI owns
 * gestures; keep provider swipe disabled so it cannot cancel / snap back.
 */
export const TOAST_PROVIDER_SWIPE_DIRECTION_NEUTRAL = "left" as const;
export const TOAST_PROVIDER_SWIPE_THRESHOLD_DISABLED = 10000;
export const REJECTED_STATUS = "rejected";
export const FULFILLED_STATUS = "fulfilled";

// PLATFORMS
export const PLATFORM_IOS = "ios";
export const PLATFORM_ANDROID = "android";
export const PLATFORM_WEB = "web";

/** Prefix for native-only capability errors thrown from `.web` adaptors */
export const WEB_PLATFORM_UNSUPPORTED_PREFIX =
  "This feature is not supported on web";

// WEB BLE LOGGING / PICKER
/** Console log prefix for Web Bluetooth provisioning diagnostics */
export const WEB_BLE_LOG_PREFIX = "[WebBLE]";
/** Web Bluetooth picker rejection name when the user dismisses the chooser */
export const WEB_BLE_PICKER_NOT_FOUND_ERROR = "NotFoundError";
/** Substring matched in cancelled Web Bluetooth picker error messages */
export const WEB_BLE_PICKER_CANCEL_SUBSTRING = "cancel";
/** DOMException name when clipboard / Permissions Policy blocks an API */
export const DOM_EXCEPTION_NOT_ALLOWED = "NotAllowedError";

// STYLE SCALE (shared design baseline for scale / verticalScale)
/** Horizontal guideline width used by `scale()` (~5" phone) */
export const STYLE_GUIDELINE_BASE_WIDTH = 375;
/** Vertical guideline height used by `verticalScale()` (~5" phone) */
export const STYLE_GUIDELINE_BASE_HEIGHT = 812;

// WEB EMBED (desktop iPhone frame around the mobile web app)
/** Expo Router path for the desktop phone-frame shell */
export const WEB_EMBED_ROUTE = "/embed";
/** Pathname segment for the embed route */
export const WEB_EMBED_SEGMENT = "embed";
/**
 * Embed phone frame is shown only when the host viewport is wider than this
 * (CSS px). At or below, the app stays a normal single mobile web layout.
 */
export const WEB_EMBED_MIN_VIEWPORT_WIDTH = 480;
/**
 * Iframe Permissions Policy allow list for the embedded app.
 * Parent sites that iframe `/embed` (or `/`) should mirror these tokens.
 * `clipboard-read` / `clipboard-write` are required for paste (QR / JSON) and copy inside the phone frame.
 */
export const WEB_EMBED_IFRAME_ALLOW =
  "bluetooth; camera; microphone; geolocation; fullscreen; clipboard-read *; clipboard-write *";
/** postMessage type when the embed host forwards a dropped file into the iframe. */
export const WEB_EMBED_MESSAGE_FILE_DROP = "esp.embed.fileDrop";
/** DOM drag/drop event names (must preventDefault or the browser opens the file). */
export const DOM_EVENT_DRAG_OVER = "dragover";
export const DOM_EVENT_DROP = "drop";
export const DOM_EVENT_DRAG_ENTER = "dragenter";
export const DOM_EVENT_DRAG_LEAVE = "dragleave";
/** DataTransfer dropEffect that marks the drag as a copy, not a navigation. */
export const DATA_TRANSFER_DROP_EFFECT_COPY = "copy";
/**
 * Capture + non-passive so `preventDefault` actually blocks browser file navigation.
 */
export const DOM_DRAG_DROP_LISTENER_OPTIONS = {
  capture: true,
  passive: false,
} as const;
/**
 * Fallback iframe app root when the host is at domain root (`/embed`).
 * Versioned CDN hosts derive the path from the parent URL instead.
 */
export const WEB_EMBED_APP_SRC_PATH = "/";
/** Design reference width for the phone glass / iframe viewport */
export const WEB_EMBED_PHONE_WIDTH = 390;
/** Design reference height for the phone glass / iframe viewport */
export const WEB_EMBED_PHONE_HEIGHT = 844;
/** Glass aspect ratio (width / height) */
export const WEB_EMBED_PHONE_ASPECT =
  WEB_EMBED_PHONE_WIDTH / WEB_EMBED_PHONE_HEIGHT;
/**
 * Max on-screen frame height as a fraction of viewport height.
 * The iframe stays at 390×844; the chassis is CSS-scaled to fit.
 */
export const WEB_EMBED_FRAME_VH_RATIO = 0.8;
/** Cap on on-screen chassis height after scale (CSS px) */
export const WEB_EMBED_FRAME_MAX_HEIGHT = 700;
/** Max on-screen frame width as a fraction of viewport width */
export const WEB_EMBED_FRAME_VW_RATIO = 1;
/** Outer bezel padding around the screen glass (fixed design px) */
export const WEB_EMBED_PHONE_BEZEL = 12;
/**
 * Outer chassis corner radius (fixed design px).
 * Tuned toward modern iPhone continuous corners at the 390×844 glass size.
 */
export const WEB_EMBED_PHONE_RADIUS = 56;
export const WEB_EMBED_PAGE_BG = "#ffffff";
export const WEB_EMBED_CHASSIS_BG = "#1c1c1e";
export const WEB_EMBED_GLASS_BG = "#ffffff";
export const WEB_EMBED_CONTROL_BG = "#ffffff";
export const WEB_EMBED_CONTROL_BORDER = "#d1d1d6";
export const WEB_EMBED_CONTROL_INK = "#1c1c1e";
/** Dynamic Island / notch pill width (fixed design px) */
export const WEB_EMBED_PHONE_ISLAND_WIDTH = 120;
/** Dynamic Island / notch pill height (fixed design px) */
export const WEB_EMBED_PHONE_ISLAND_HEIGHT = 34;
/**
 * Top safe inset under the Dynamic Island (fixed design px).
 */
export const WEB_EMBED_PHONE_SAFE_INSET_TOP = 54;
/**
 * Bottom safe inset for the home-indicator area (fixed design px).
 * Kept at 0 so the app glass sits flush with the chassis bottom.
 */
export const WEB_EMBED_PHONE_SAFE_INSET_BOTTOM = 0;
/** Battery Status API event when charge level changes */
export const WEB_EMBED_BATTERY_EVENT_LEVEL = "levelchange";
/** Battery Status API event when charging state changes */
export const WEB_EMBED_BATTERY_EVENT_CHARGING = "chargingchange";
/** Poll interval when Battery Status API events are sparse or delayed */
export const WEB_EMBED_BATTERY_POLL_INTERVAL_MS = 30_000;
/** Status-bar clock tick once aligned to the next minute boundary */
export const WEB_EMBED_STATUS_CLOCK_INTERVAL_MS = 60_000;
/** Document event used to refresh clock/battery after a backgrounded tab */
export const WEB_EMBED_DOCUMENT_VISIBILITY_EVENT = "visibilitychange";
/** Window event used to refresh clock/battery when the tab regains focus */
export const WEB_EMBED_WINDOW_FOCUS_EVENT = "focus";
/** `document.visibilityState` when the embed tab is foregrounded */
export const WEB_EMBED_DOCUMENT_VISIBILITY_VISIBLE = "visible";
/** Horizontal padding for the iPhone status-bar row in the top inset */
export const WEB_EMBED_STATUS_BAR_PADDING_X = 18;

export const DEFAULT_HOME_GROUP_NAME = "Home";
export const HOME_NAME_MAX_LENGTH = 32;

// LINKS — region-scoped values come from the committed region env files
// (.env.global.example / .env.cn.example → extra.regionConfigs.<region>.websiteLinks); the
// hard-coded default below is the last-resort fallback for a blank value.
const DEFAULT_WEBSITE_LINK = "https://rainmaker.espressif.com";

// Legal-page links live in `./legalLinks`: they also read the active deployment,
// which cannot be imported here without closing a require cycle.

// Resolved once at module load; the active region is session-stable
// (region.config.ts caches it), so this agrees with every call-time reader.
export const WEBSITE_LINK =
  getRegionConfig().websiteLinks.website?.trim() || DEFAULT_WEBSITE_LINK;

// STORAGE KEYS
// Persisted flag recording that the user accepted the CN-region privacy
// consent shown at first launch. Stored via the AsyncStorage adapter.
export const CN_CONSENT_ACCEPTED_KEY = "@esp_cn_consent_accepted";
export const CONSENT_ACCEPTED_VALUE = "true";

// SKELETON LOADERS
/** `react-native-reanimated-skeleton` pulse animation (no linear-gradient bones). */
export const SKELETON_ANIMATION_PULSE = "pulse" as const;

/** Skeleton reveal: still showing bones while data loads. */
export const SKELETON_REVEAL_PHASE_LOADING = "loading" as const;
/** Skeleton reveal: collapsing skeleton height after load finishes. */
export const SKELETON_REVEAL_PHASE_EXITING = "exiting" as const;
/** Skeleton reveal: real content visible after exit. */
export const SKELETON_REVEAL_PHASE_READY = "ready" as const;

/** Shared duration for synced skeleton collapse + content slide-up (ms). */
export const SKELETON_REVEAL_SHRINK_MS = 160;
/** Mild content translateY at exit start (dp); eases to 0 with the skeleton. */
export const SKELETON_REVEAL_SLIDE_OFFSET = 8;

// TOAST TYPES
export const SUCESS = "success";
export const ERROR = 1;
export const WARNING = 2;
export const INFO = 3;
export const UNKNOWN = 4;
export const UNAUTHORIZED = 5;
export const FORBIDDEN = 6;

// SDK ERRORS
export const ESP_TOKEN_ERROR = "ESPTokenError";
/** SDK token error codes that mean the stored session is gone (TokenErrorCodes in the base SDK). */
export const ESP_TOKEN_ERROR_SESSION_LOST_CODES: readonly string[] = [
  "MISSING_ACCESS_TOKEN",
  "MISSING_REFRESH_TOKEN",
];
export const OAUTH_CANCELLED_ERROR_TAG = "OAUTH_CANCELLED";
// OIDC `prompt` value that makes the sign-in page ask for the account again.
export const OAUTH_PROMPT_LOGIN = "login";
export const OAUTH_NO_BROWSER_FOUND_ERROR_TAG = "NO_BROWSER_FOUND";
// Rejection code the native Google modules raise when the user dismisses the
// account picker. It reaches the login flow unchanged (adapter -> SDK), so the
// flow matches on it to tell a dismissal apart from a real failure.
export const GOOGLE_SIGN_IN_CANCELLED_ERROR_TAG = "GOOGLE_SIGN_IN_CANCELLED";
/** The same, for the Sign in with Apple sheet. */
export const APPLE_SIGN_IN_CANCELLED_ERROR_TAG = "APPLE_SIGN_IN_CANCELLED";

// OAUTH PROVIDER KEYS
// Lowercased form of the provider names in THIRD_PARTY_AUTH_ENABLED_PROVIDERS
// (region env). The env lists them in display casing ("Google",
// "SignInWithApple", "WeChat"); callers lowercase before matching, so compare
// against these rather than inline literals.
export const OAUTH_PROVIDER_GOOGLE = "google";
export const OAUTH_PROVIDER_APPLE = "signinwithapple";
export const OAUTH_PROVIDER_WECHAT = "wechat";
// OAuth provider key of the RainMaker Neo stack (see `getSdkOAuthProviders`).
// The Neo adaptor ignores it.
export const OAUTH_PROVIDER_ESP_SSO = "esp_sso";
/** OAuth providers whose accounts keep a password that Change password can update. */
export const OAUTH_PROVIDERS_WITH_ACCOUNT_PASSWORD: readonly string[] = [
  OAUTH_PROVIDER_ESP_SSO,
];

// APP LIFECYCLE
export const APP_STATE_ACTIVE = "active";
export const APP_STATE_INACTIVE = "inactive";
export const APP_STATE_BACKGROUND = "background";
export const OAUTH_APP_RESUME_CHECK_DELAY_MS = 1000;
export const OAUTH_APP_RESUME_CANCEL_GRACE_PERIOD_MS = 4000;
// Web sign-in popup and its callback page (`public/oauth-callback.html`)
export const OAUTH_CALLBACK_MESSAGE_TYPE = "esp-oauth-callback";
export const OAUTH_POPUP_CLOSED_CHECK_MS = 500;
export const OAUTH_POPUP_TIMEOUT_MS = 10 * 60 * 1000;
export const OAUTH_POPUP_BLOCKED_ERROR =
  "Sign-in failed: the sign-in window was blocked";
export const OAUTH_POPUP_TIMEOUT_ERROR =
  "Sign-in failed: the sign-in window timed out";

// KEYBOARD EVENTS
export const KEYBOARD_DID_SHOW = "keyboardDidShow";
export const KEYBOARD_DID_HIDE = "keyboardDidHide";

// DATA TYPES
export const DATA_TYPE_ALL = "all";
export const DATA_TYPE_BOOL = "bool";
export const DATA_TYPE_INT = "int";
export const DATA_TYPE_FLOAT = "float";
export const DATA_TYPE_STRING = "string";
export const DATA_TYPE_ARRAY = "array";
export const DATA_TYPE_OBJECT = "object";

// SUPPORTED PARAMS TYPES
export const ESPRM_NAME_PARAM_TYPE = "esp.param.name";
/** Matter Identify passthrough (cluster 0x3 IdentifyTime): >0 starts, 0 stops. */
export const ESPRM_IDENTIFY_PARAM_TYPE = "esp.param.identify";
export const ESPRM_POWER_PARAM_TYPE = "esp.param.power";
export const ESPRM_BRIGHTNESS_PARAM_TYPE = "esp.param.brightness";
export const ESPRM_CCT_PARAM_TYPE = "esp.param.cct";
export const ESPRM_HUE_PARAM_TYPE = "esp.param.hue";
export const ESPRM_SATURATION_PARAM_TYPE = "esp.param.saturation";
export const ESPRM_TEMPERATURE_PARAM_TYPE = "esp.param.temperature";
export const ESPRM_ENERGY_PARAM_TYPE = "esp.param.energy";
export const ESPRM_LIGHT_MODE_PARAM_TYPE = "esp.param.light-mode";
export const ESPRM_TIMESTAMP_PARAM_TYPE = "esp.param.timestamp";

/** CCT / color-temperature slider defaults (Kelvin). UI floors `min` at `CCT_KELVIN_MIN`. */
export const CCT_KELVIN_MIN = 2700;
export const CCT_KELVIN_MAX = 6500;
export const CCT_KELVIN_STEP = 100;
export const ESPRM_FACTORY_RESET_PARAM_TYPE = "esp.param.factory-reset";
export const ESPRM_REBOOT_PARAM_TYPE = "esp.param.reboot";
export const ESPRM_WIFI_RESET_PARAM_TYPE = "esp.param.wifi-reset";
export const ESPRM_SPEED_PARAM_TYPE = "esp.param.speed";
export const ESPRM_DIRECTION_PARAM_TYPE = "esp.param.direction";
export const ESPRM_REFRESH_TOKEN_PARAM_TYPE = "esp.param.refresh-token";
export const ESPRM_USER_TOKEN_PARAM_TYPE = "esp.param.user-token";
export const ESPRM_BASE_URL_PARAM_TYPE = "esp.param.base-url";
export const ESPRM_CHANNEL_PARAM_TYPE = "esp.param.channel";
export const ESPRM_LOCAL_CONTROL_TYPE_PARAM_TYPE = "esp.param.local_control_type";
export const ESPRM_LOCAL_CONTROL_POP_PARAM_TYPE = "esp.param.local_control_pop";
export const ESPRM_LOCAL_CONTROL_USERNAME_PARAM_TYPE = "esp.param.local_control_username";

/* The Matter device vocabulary (mapping 1.1): standard param types derived
 * configs report for pure Matter nodes - the same types native RainMaker
 * firmware may use, so registering them here serves both worlds. */
/** Numeric sensor readings (read-only; humidity/illuminance report floats). */
export const ESPRM_HUMIDITY_PARAM_TYPE = "esp.param.humidity";
export const ESPRM_ILLUMINANCE_PARAM_TYPE = "esp.param.illuminance";
export const ESPRM_PRESSURE_PARAM_TYPE = "esp.param.pressure";
export const ESPRM_FLOW_PARAM_TYPE = "esp.param.flow";
/** Boolean detector states (read-only). */
export const ESPRM_OCCUPANCY_PARAM_TYPE = "esp.param.occupancy";
export const ESPRM_CONTACT_PARAM_TYPE = "esp.param.contact";
export const ESPRM_RAIN_DETECTED_PARAM_TYPE = "esp.param.rain-detected";
export const ESPRM_LEAK_DETECTED_PARAM_TYPE = "esp.param.leak-detected";
export const ESPRM_FREEZE_DETECTED_PARAM_TYPE = "esp.param.freeze-detected";
/** Mode-string states (read-only; `valid_strs` names the vocabulary). */
export const ESPRM_SMOKE_STATE_PARAM_TYPE = "esp.param.smoke-state";
export const ESPRM_CO_STATE_PARAM_TYPE = "esp.param.co-state";
export const ESPRM_AIR_QUALITY_PARAM_TYPE = "esp.param.air-quality";
export const ESPRM_RVC_STATE_PARAM_TYPE = "esp.param.rvc-state";
export const ESPRM_OPERATIONAL_STATE_PARAM_TYPE = "esp.param.operational-state";

/** Param `name` values shown as live readings on the home device card. */
export const DEVICE_CARD_SENSOR_PARAM_NAME_BATTERY = "Battery";
export const DEVICE_CARD_SENSOR_PARAM_NAME_HUMIDITY = "Humidity";
export const DEVICE_CARD_SENSOR_PARAM_NAME_ILLUMINANCE = "Illuminance";
export const DEVICE_CARD_SENSOR_PARAM_NAME_OCCUPANCY = "Occupancy";
export const DEVICE_CARD_SENSOR_PARAM_NAME_TEMPERATURE = "Temperature";

export const POWER_PARAM_UNSUPPORTED_DEVICE_TYPES = new Set<string>([
  "temperature-sensor",
  "ai assistant",
  "camera",
  MATTER_DEVICE_TYPE_RVC,
  MATTER_DEVICE_TYPE_TEMPERATURE_SENSOR,
  MATTER_DEVICE_TYPE_HUMIDITY_SENSOR,
  MATTER_DEVICE_TYPE_OCCUPANCY_SENSOR,
  MATTER_DEVICE_TYPE_ILLUMINANCE_SENSOR,
  MATTER_DEVICE_TYPE_DOOR_LOCK,
]);

// PARAM NAMES
export const VOLUME_PARAM_NAME = "Volume";

/** Min ms between throttled `setValue` (burst coalesce, post-write queue). */
export const PARAM_CONTROL_THROTTLE_MS = 400;

/** Delay before adopting incoming MQTT/store `param.value` into local UI after user writes. */
export const PARAM_INCOMING_UPDATE_DEBOUNCE_MS = 3000;
/**
 * Hold applied to incoming power updates on the home/room cards after the user
 * toggles from the app — long enough to swallow the echo of that write, short
 * because a toggle is the only operation there. Updates that arrive with no
 * local toggle in flight are applied immediately.
 */
export const POWER_TOGGLE_INCOMING_HOLD_MS = 1000;

/**
 * After that hold, store values that differ from the switch must stay put for
 * the hold time before they show, for up to this long. Swallows the late
 * cloud echoes of earlier taps (1.5–2.2 s behind on Neo).
 */
export const POWER_TOGGLE_LATE_ECHO_MS = 3000;

/** A device write with no answer after this long counts as failed. */
export const DEVICE_WRITE_TIMEOUT_MS = 10000;

/**
 * Leading-edge window for duplicate `router.push` to the same destination.
 * Prevents rapid taps from stacking the same screen.
 */
export const NAVIGATION_THROTTLE_MS = 700;

// DURATION / LAST-SEEN (connectivity offline banner)
export const MS_PER_SECOND = 1000;
export const MS_PER_MINUTE = 60 * MS_PER_SECOND;
export const MS_PER_HOUR = 60 * MS_PER_MINUTE;
export const MS_PER_DAY = 24 * MS_PER_HOUR;
/** Epoch values below this are treated as seconds rather than milliseconds. */
export const EPOCH_SECONDS_MAX = 1_000_000_000_000;
export const LAST_SEEN_UNIT_SECONDS = "seconds";
export const LAST_SEEN_UNIT_MINUTES = "minutes";
export const LAST_SEEN_UNIT_HOURS = "hours";
export const LAST_SEEN_UNIT_DAYS = "days";

// SUPPORTED PARAM UI TYPES
export const ESPRM_UI_TEXT_PARAM_TYPE = "esp.ui.text";
export const ESPRM_UI_STATUS_PARAM_TYPE = "esp.ui.status";
export const ESPRM_UI_ACTION_BUTTON_PARAM_TYPE = "esp.ui.action-button";
export const ESPRM_UI_CONTROL_BOARD_PARAM_TYPE = "esp.ui.control-board";
export const ESPRM_UI_LOCK_CONTROL_PARAM_TYPE = "esp.ui.lock-control";
/** UI slug for an unlocked lock-control state (icon + engaged styling). */
export const LOCK_CONTROL_UNLOCKED_STATE = "unlocked";
export const ESPRM_UI_TOGGLE_PARAM_TYPE = "esp.ui.toggle";
export const ESPRM_UI_SLIDER_PARAM_TYPE = "esp.ui.slider";
export const ESPRM_UI_HUE_SLIDER_PARAM_TYPE = "esp.ui.hue-slider";
export const ESPRM_UI_HUE_CIRCLE_PARAM_TYPE = "esp.ui.hue-circle";
export const ESPRM_UI_CCT_SLIDER_PARAM_TYPE = "esp.ui.cct-slider";
export const ESPRM_UI_PUSH_BUTTON_PARAM_TYPE = "esp.ui.push-btn-big";
export const ESPRM_UI_DROPDOWN_PARAM_TYPE = "esp.ui.dropdown";
export const ESPRM_UI_HIDDEN_PARAM_TYPE = "esp.ui.hidden";
export const ESPRM_UI_TRIGGER_PARAM_TYPE = "esp.ui.trigger";

// SUPPORTED PARAM PROPERTIES
export const WRITE_PERMISSION = "write";
export const READ_PERMISSION = "read";
export const USER_PERMISSION = "user";

// SUPPORTED SERVICES
export const ESPRM_SYSTEM_SERVICE = "esp.service.system";
export const ESPRM_SCENES_SERVICE = "esp.service.scenes";
export const ESPRM_SCHEDULES_SERVICE = "esp.service.schedule";
export const ESPRM_LOCAL_CONTROL_SERVICE = "esp.service.local_control";
export const ESPRM_AGENT_AUTH_SERVICE = "esp.service.agent-auth";
export const ESPRM_RMAKER_USER_AUTH_SERVICE = "esp.service.rmaker-user-auth";
export const ESPRM_MATTER_CONTROLLER_SERVICE = "esp.service.matter-controller";
export const ESPRM_MATTER_CONTROLLER_SETUP_SERVICE =
  "esp.service.matter-controller-setup";

// MATTER CONTROLLER — cloud device-list update (MTCtlCMD param)
export const MATTER_CTL_CMD_PARAM_NAME = "MTCtlCMD";
export const MATTER_CTL_CMD_UPDATE_DEVICE_LIST = 2;

// AUTH STORAGE KEYS
export const ESPRM_REFRESH_TOKEN_STORAGE_KEY = "com.esprmbase.refreshToken";

// TEXT INPUT AUTOFILL (iOS textContentType / Android autoComplete)
export const TEXT_CONTENT_TYPE_USERNAME = "username";
export const TEXT_CONTENT_TYPE_EMAIL_ADDRESS = "emailAddress";
export const TEXT_CONTENT_TYPE_PASSWORD = "password";
export const TEXT_CONTENT_TYPE_NEW_PASSWORD = "newPassword";
export const TEXT_CONTENT_TYPE_ONE_TIME_CODE = "oneTimeCode";
export const AUTO_COMPLETE_USERNAME = "username";
export const AUTO_COMPLETE_EMAIL = "email";
export const AUTO_COMPLETE_PASSWORD = "password";
export const AUTO_COMPLETE_NEW_PASSWORD = "new-password";
export const AUTO_COMPLETE_SMS_OTP = "sms-otp";
export const IMPORTANT_FOR_AUTOFILL_YES = "yes";

// RMAKER USER AUTH — update outcomes (UI + provisioning callers)
export const RMAKER_USER_AUTH_UPDATE_RESULT_UPDATED = "updated";
export const RMAKER_USER_AUTH_UPDATE_RESULT_SKIPPED_NO_SERVICE =
  "skipped_no_service";
export const RMAKER_USER_AUTH_UPDATE_RESULT_SKIPPED_NO_TOKEN_PARAM =
  "skipped_no_token_param";
export const RMAKER_USER_AUTH_UPDATE_RESULT_SKIPPED_NO_REFRESH_TOKEN =
  "skipped_no_refresh_token";

/** Local-control service announced by RainMaker (classic) firmware. */
export const MDNS_SERVICE_TYPE_ESP_LOCAL_CTRL = "_esp_local_ctrl._tcp.";
/**
 * Local-control service announced by RainMaker Neo firmware. One instance serves
 * the `rmaker_local_ctrl` endpoints; its `cap` TXT record lists which endpoint
 * sets are active (`local_ctrl` and/or `ch_resp`).
 */
export const MDNS_SERVICE_TYPE_ESP_RMAKER_LOCAL_CTRL = "_esp_rmaker_ctrl._tcp.";
/** RainMaker local-control service types, across firmware generations. */
export const MDNS_SERVICE_TYPES_RAINMAKER_LOCAL_CTRL = [
  MDNS_SERVICE_TYPE_ESP_LOCAL_CTRL,
  MDNS_SERVICE_TYPE_ESP_RMAKER_LOCAL_CTRL,
] as const;
/** Service announced by unprovisioned RainMaker firmware running the on-network challenge-response flow. */
export const MDNS_SERVICE_TYPE_ESP_RMAKER_CHAL_RESP = "_esp_rmaker_chal_resp._tcp.";
/** Operational Matter service (Matter spec, "Operational Discovery"). Instance names are `<CompressedFabricId16Hex>-<MatterNodeId16Hex>`. */
export const MDNS_SERVICE_TYPE_MATTER_OPERATIONAL = "_matter._tcp.";
export const MDNS_DOMAIN_LOCAL = "local.";

// DISCOVERY EVENTS
export const DISCOVERY_UPDATE_EVENT = "DiscoveryUpdate";
export const DISCOVERY_LOST_EVENT = "DiscoveryLost";
export const MATTER_LOCAL_DISCOVERY_EVENT =
  "com.espressif.event.matterLocalDiscovery";
export const MATTER_LOCAL_DISCOVERY_LOST_EVENT =
  "com.espressif.event.matterLocalDiscoveryLost";

/** Post-provision BLE control transport key (CDF + SDK custom transport). */
export const BLE_TRANSPORT_KEY = "ble";
/** mDNS-style service type key on BLE discovery events (multi-browse filtering). */
export const BLE_DISCOVERY_SERVICE_TYPE = "ble";
/** Native module events for BLE control presence (separate from ESPProvModule). */
export const BLE_DISCOVERY_UPDATE_EVENT = "BleDiscoveryUpdate";
export const BLE_DISCOVERY_LOST_EVENT = "BleDiscoveryLost";
/** Cloud node metadata key for post-provision BLE control (D1). */
export const BLE_CONTROL_METADATA_KEY = "ble";
/** BLE control Security 2 username when `BLE_CONTROL_DEFAULT_USERNAME` is unset or blank. */
export const BLE_CONTROL_DEFAULT_USERNAME = "wifiprov";

export const MATTER_CONTROLLER_FOUND_EVENT =
  "com.espressif.event.matterControllerFound";
export const MATTER_CONTROLLER_LOST_EVENT =
  "com.espressif.event.matterControllerLost";
export const RMAKER_EVENT_NODE_CONNECTED = "rmaker.event.node_connected";
export const RMAKER_EVENT_NODE_DISCONNECTED = "rmaker.event.node_disconnected";
export const RMAKER_EVENT_NODE_PARAMS_CHANGED =
  "rmaker.event.node_params_changed";

/** React Native config key for target Matter node ids passed to CHIP discovery. */
export const MATTER_DISCOVERY_CONFIG_KEY_NODE_IDS = "matterNodeIds";

// MDNS TXT RECORD KEYS (emitted by native discovery modules for chal-resp services)
export const MDNS_TXT_KEY_NODE_ID = "node_id";
export const MDNS_TXT_KEY_SEC_VERSION = "sec_version";
export const MDNS_TXT_KEY_POP_REQUIRED = "pop_required";
export const MDNS_TXT_KEY_CH_RESP = "ch_resp";
/** Comma-separated capability list on `_esp_rmaker_ctrl._tcp` (RMNeo). */
export const MDNS_TXT_KEY_CAP = "cap";
/** `cap` token meaning the node serves the params/config control endpoints. */
export const MDNS_TXT_CAP_LOCAL_CTRL = "local_ctrl";
/**
 * `cap` token meaning the node serves the challenge-response endpoint, i.e. it
 * is available for on-network user-node association.
 */
export const MDNS_TXT_CAP_CH_RESP = "ch_resp";

// RMAKER_LOCAL_CTRL PROTOCOL ENDPOINTS
//
// Mirrors `RMakerLocalCtrlEndpoint` in @espressif/rainmaker-neo-base-sdk. Duplicated
// here because the product layer (features/shared) may not import `@espressif/*`
// packages — see the `no-espressif-outside-sdk-layer` rule in
// .dependency-cruiser.cjs. SDK-layer code should prefer the SDK's own constants.
/** Protocomm session-security endpoint of the RMNeo shared local-control instance. */
export const RMAKER_LOCAL_CTRL_SESSION_ENDPOINT = "rmaker_local_ctrl/session";
/** Service-info endpoint; POST any payload to read `sec_ver` / `sec_patch_ver` / `cap`. */
export const RMAKER_LOCAL_CTRL_VERSION_ENDPOINT = "rmaker_local_ctrl/version";
/** Root key of the version response JSON. */
export const RMAKER_LOCAL_CTRL_VERSION_KEY = "rmaker_local_ctrl";
/**
 * `cap` token in the *version* response meaning security 1 is registered
 * without a PoP (network-provisioning capability convention).
 */
export const RMAKER_LOCAL_CTRL_CAP_NO_POP = "no_pop";

// ON-NETWORK DISCOVERY DEFAULTS
export const ON_NETWORK_DEFAULT_CH_RESP_ENDPOINT = "ch_resp";
export const ON_NETWORK_DEFAULT_SEC_VERSION = 0;
export const ON_NETWORK_HTTP_TIMEOUT_MS = 15000;
export const ON_NETWORK_DISCOVERY_DURATION_MS = 5000;
/**
 * Budget for the unauthenticated `rmaker_local_ctrl/version` probe run per
 * RMNeo hit during a scan window. Kept well under
 * {@link ON_NETWORK_DISCOVERY_DURATION_MS} so a silent device can't hold the
 * scan open.
 */
export const ON_NETWORK_VERSION_PROBE_TIMEOUT_MS = 3000;

// TOAST TYPES
export const TOAST_TYPE_SUCCESS = "success";
export const TOAST_TYPE_ERROR = "error";
export const TOAST_TYPE_WARNING = "warning";
export const TOAST_TYPE_INFO = "info";
export const TOAST_TYPE_UNKNOWN = "unknown";
export const TOAST_TYPE_UNAUTHORIZED = "unauthorized";
export const TOAST_TYPE_FORBIDDEN = "forbidden";

// GROUP TYPES
export const GROUP_TYPE_ROOM = "room";
export const GROUP_TYPE_HOME = "home";
export const GROUP_TYPE_GROUP = "group";
export const GROUP_TYPE_SUBGROUP = "subgroup";

// GROUP CONTROL — cloud group/subgroup broadcast payload (device type → control envelope)
export const GROUP_CONTROL_PAYLOAD_PARAMS_ENVELOPE_KEY = "params";

// GROUP PARAM BROADCAST RELATED CONSTANTS
export const GROUP_PARAM_BROADCAST_ENVELOPE_TOP_LEVEL_KEY = "__espcdfGroupControlBroadcast";
export const GROUP_PARAM_BROADCAST_FIELD_VALUE = "value";
export const GROUP_PARAM_BROADCAST_FIELD_TARGETS = "targets";
export const GROUP_PARAM_BROADCAST_TARGET_ROW_DEVICE_KEY = "device";
export const GROUP_PARAM_BROADCAST_TARGET_ROW_PARAM_KEY = "param";

// GROUP USER ACCESS 
export const GROUP_USER_ACCESS_PRIMARY = "primary";
export const GROUP_USER_ACCESS_SECONDARY = "secondary";
export const GROUP_USER_ACCESS_SUBGROUP = "subgroup";

// DEVICE SELECTION LIST (layout variant; not i18n)
export const DEVICE_SELECTION_LIST_VARIANT_SCENE = "scene";
export const DEVICE_SELECTION_LIST_VARIANT_SCHEDULE = "schedule";

// DEVICE SELECTION LIST — QA / test ids
export const QA_DEVICE_SELECTION_SCROLL_SCENE = "scroll_scene_devices";
export const QA_DEVICE_SELECTION_SCROLL_SCHEDULE = "scroll_schedule_devices";
export const QA_DEVICE_SELECTION_VIEW_SELECTED_DEVICES = "view_selected_devices";
export const QA_DEVICE_SELECTION_TEXT_SELECTED_DEVICES = "text_selected_devices";
export const QA_DEVICE_SELECTION_VIEW_NON_SELECTED_DEVICES = "view_non_selected_devices";
export const QA_DEVICE_SELECTION_TEXT_SELECT_DEVICES = "text_select_devices";

// DEVICE CONTROL PANEL — QA / test ids
export const QA_DEVICE_PANEL_NO_PARAMS_EMPTY_STATE =
  "empty_state_device_fallback_no_params";

// GUIDE SCREEN — QA / test ids
export const QA_GUIDE_LOAD_FAILED_EMPTY_STATE = "empty_state_guide_load_failed";
// Time series chart
export const QA_CHART_EMPTY_STATE = "empty_state_chart";
export const QA_CHART_WINDOW_TAB_PREFIX = "tab_chart_window_";
export const QA_CHART_PRESET_PREFIX = "chip_chart_preset_";
export const QA_CHART_RANGE_PREVIOUS = "button_chart_range_previous";
export const QA_CHART_RANGE_NEXT = "button_chart_range_next";
export const QA_CHART_RANGE_LABEL = "button_chart_range_label";
export const QA_CHART_STAT_DROPDOWN = "button_chart_stat_dropdown";
export const QA_GUIDE_LOAD_FAILED_TITLE = "text_title_guide_load_failed";
export const QA_GUIDE_LOAD_FAILED_DESCRIPTION =
  "text_description_guide_load_failed";

// LIGHT CONTROL SCREEN
export const COLOR_TAB = "Colour";
export const WHITE_TAB = "White";

// AUTH NAVIGATION ROUTES
/** Expo Router href for the Login screen (post-deployment switch destination). */
export const AUTH_LOGIN_SCREEN_ROUTE = "/(auth)/Login";

// CONTROL NAVIGATION ROUTES
export const CONTROL_SCREEN_ROUTE = "/(control)/Control";
export const DEVICE_SETTINGS_SCREEN_ROUTE = "/(control)/Settings";

// DEVICE SETTINGS — return navigation from create room / control group flows
/** Route param: which settings picker to reopen after a create flow (`room` | `control_group`). */
export const DEVICE_SETTINGS_ROUTE_PARAM_OPEN_PICKER = "openPicker";
export const DEVICE_SETTINGS_OPEN_PICKER_ROOM = "room";
export const DEVICE_SETTINGS_OPEN_PICKER_CONTROL_GROUP = "control_group";
/** Route param: room subgroup id returned from Create Room when `dismissTo` is device settings. */
export const DEVICE_SETTINGS_ROUTE_PARAM_SELECTED_ROOM_ID = "selectedRoomId";
/** Route param: control group id returned from Create Control Group when `dismissTo` is device settings. */
export const DEVICE_SETTINGS_ROUTE_PARAM_SELECTED_CONTROL_GROUP_ID =
  "selectedControlGroupId";
/** Route param: device endpoint id to restore on return to device settings. */
export const DEVICE_SETTINGS_ROUTE_PARAM_DEVICE = "device";

// ERROR CODES
export const ERROR_CODES = {
  // Group related errors
  GROUP_ID_MISSING: "error.group.id_missing",
  GROUP_NAME_MISSING: "error.group.name_missing",
  GROUP_UPDATE_INFO_MISSING: "error.group.update_info_missing",

  // Node/Device related errors
  NODE_LIST_MISSING: "error.node.list_missing",
  NODE_ID_MISSING: "error.node.id_missing",
  NODE_UNREACHABLE: "error.node.unreachable",
  NODE_REFERENCE_INVALID: "error.node.reference_invalid",
  DEVICE_LIST_REFRESH_REQUIRED: "error.device.refresh_required",

  // Authentication related errors
  SECRET_KEY_MISSING: "error.auth.secret_key_missing",
  BASE_URL_MISSING: "error.auth.base_url_missing",

  // API related errors
  DELETE_ENDPOINT_PARAMS_MISSING: "error.api.delete_params_missing",
  EVENT_TYPE_INVALID: "error.api.invalid_event_type",

  // Time related errors
  TIMEZONE_FORMAT_INVALID: "error.time.invalid_timezone_format",
  TIME_SERVICE_UNAVAILABLE: "error.time.service_unavailable",
  TIMEZONE_PARAM_UNAVAILABLE: "error.time.timezone_param_unavailable",

  // OTA related errors
  OTA_JOB_ID_MISSING: "error.ota.job_id_missing",

  // Time Series related errors
  TS_PARAMETER_INVALID: "error.timeseries.invalid_parameter",
  TS_SIMPLE_PARAMETER_INVALID: "error.timeseries.invalid_simple_parameter",
  TS_DATA_TYPE_INVALID: "error.timeseries.invalid_data_type",
  TS_PARAMETER_MIXED_INVALID: "error.timeseries.invalid_mixed_parameter",
  TS_TIMESTAMP_MISSING: "error.timeseries.missing_timestamp",
  TS_TIME_RANGE_INVALID: "error.timeseries.invalid_time_range",
  TS_RESULT_COUNT_INVALID: "error.timeseries.invalid_result_count",
  TS_TIMESTAMP_INVALID: "error.timeseries.invalid_timestamp",
  TS_INTERVAL_INVALID: "error.timeseries.invalid_interval",
  TS_AGGREGATION_INTERVAL_INVALID:
    "error.timeseries.invalid_aggregation_interval",
  TS_AGGREGATION_INVALID: "error.timeseries.invalid_aggregation",
  TS_WEEK_START_INVALID: "error.timeseries.invalid_week_start",
  TS_DIFFERENTIAL_INVALID: "error.timeseries.invalid_differential",
  TS_RESET_ON_NEGATIVE_INVALID: "error.timeseries.invalid_reset_negative",
  TS_TIMEZONE_INVALID: "error.timeseries.invalid_timezone",
  TS_AGGREGATION_INTERVAL_MISSING:
    "error.timeseries.missing_aggregation_interval",

  // Automation related errors
  AUTOMATION_NAME_MISSING: "error.automation.name_missing",
  AUTOMATION_EVENTS_MISSING: "error.automation.events_missing",
  AUTOMATION_ACTIONS_MISSING: "error.automation.actions_missing",
  AUTOMATION_ID_MISSING: "error.automation.id_missing",
  AUTOMATION_UPDATE_DETAILS_MISSING: "error.automation.update_details_missing",

  // Geo-location related errors
  LATITUDE_MISSING: "error.geo.latitude_missing",
  LONGITUDE_MISSING: "error.geo.longitude_missing",
  GEO_COORDINATES_MISSING: "error.geo.coordinates_missing",
  GEO_COORDINATES_INVALID: "error.geo.coordinates_invalid",
} as const;

// Chat Constants
export const MAX_MESSAGES_IN_MEMORY = 500;

export const ERROR_CODES_MAP = {
  USER_NOT_FOUND: 108050,
  ADDING_SELF_NOT_ALLOWED: 108046,
  GROUP_NAME_ALREADY_EXISTS_ERROR_CODE: 108007,
} as const;

// CDF EXTERNAL PROPERTIES
export const CDF_EXTERNAL_PROPERTIES = {
  IS_OAUTH_LOGIN: "isOauthLogin",
} as const;

export const ESPRM_PARAM_WRITE_PROPERTY = "write";
export const ESPRM_PARAM_READ_PROPERTY = "read";
export const ESPRM_PARAM_TIME_SERIES_PROPERTY = "time_series";
export const ESPRM_PARAM_SIMPLE_TIME_SERIES_PROPERTY = "simple_ts";

export const SCHEDULE_DAYS = ["M", "T", "W", "Th", "F", "S", "Su"];

// SCHEDULE TRIGGER
export const SCHEDULE_TRIGGER_MODE_FIXED = "fixed";
export const SCHEDULE_TRIGGER_MODE_RELATIVE = "relative";
export const SCHEDULE_RELATIVE_MAX_HOURS = 3;
export const SCHEDULE_RELATIVE_MAX_SECONDS =
  SCHEDULE_RELATIVE_MAX_HOURS * 60 * 60;
export const SCHEDULE_RELATIVE_MIN_SECONDS = 60;
export const SCHEDULE_RELATIVE_DEFAULT_SECONDS = 30 * 60;

export const NODE_TYPE = {
  PURE_MATTER: "pure_matter",
  RAINMAKER_MATTER: "rainmaker_matter",
};

/**
 * `data_model` on a node config that lives only on the Matter fabric. Written
 * only by the Matter SDK's pure-Matter config write, which the cloud rejects
 * for every other node type, so a hybrid can never carry it.
 */
export const MATTER_ONLY_DATA_MODEL = "matter";

// Matter related constants
export const DEFAULT_MATTER_DEVICE_NAME = "Matter Device";
export const MAX_MATTER_DEVICE_NAME_LENGTH = 32;
export const MATTER_METADATA_KEY = "Matter";
export const MATTER_METADATA_DEVICE_NAME_KEY = "deviceName";
export const MATTER_METADATA_NODE_ID_KEY = "matter_node_id";
export const MATTER_METADATA_DEVICE_TYPE_KEY = "deviceType";
export const MATTER_METADATA_ACCEPTED_COMMANDS_KEY = "accepted_commands";
export const MATTER_METADATA_ENDPOINTS_KEY = "endpoints";

/**
 * Custom transport slot used by `ESPMatterLocalTransport` registrations on
 * SDK nodes (`customTransportManagers[<key>]`) and surfaced on
 * `node.availableTransports[<key>]` once installed.
 *
 * The Matter SDK exposes this same value as
 * `ESPRMMatterBase.MATTER_LOCAL_TRANSPORT_KEY`; we mirror it here so layers
 * that cannot import `@espressif/*` directly (shared, features) can still
 * reference the wire constant.
 */
export const MATTER_LOCAL_TRANSPORT_KEY = "matter_local";
export const MATTER_CONTROLLER_TRANSPORT_KEY = "matter_controller";

// DEVICE REACHABILITY
export const DEVICE_REACHABILITY_SOURCE_CLOUD = "cloud";
export const DEVICE_REACHABILITY_SOURCE_LOCAL = "local";
export const DEVICE_REACHABILITY_SOURCE_BLE = "ble";
export const DEVICE_REACHABILITY_SOURCE_BRIDGE = "bridge";
export const DEVICE_REACHABILITY_SOURCE_CONTROLLER = "controller";
export const DEVICE_REACHABILITY_SOURCE_NONE = "none";

/** Generic invoke token for one-shot command param controls. */
export const PARAM_CONTROL_INVOKE_VALUE = "invoke";
/** Placeholder when a param value is not yet resolved. */
export const PARAM_VALUE_UNKNOWN = "unknown";

// Matter QR Code constants
export const MATTER_QR_CODE_PREFIX = "MT:";
export const RM_QR_CODE_PREFIX = "NP:";
/** Provisioning transport id for BLE (QR `b` code and native scan flows). */
export const PROVISION_TRANSPORT_BLE = "ble";
/** Provisioning transport id for SoftAP (QR `s` code and native scan flows). */
export const PROVISION_TRANSPORT_SOFTAP = "softap";
/** Name of the iOS background task held while a device is being added. */
export const ADD_DEVICE_BACKGROUND_TASK = "Add device";

export const RM_QR_TRANSPORT_MAP = {
  b: PROVISION_TRANSPORT_BLE,
  s: PROVISION_TRANSPORT_SOFTAP,
} as const;

// Matter Commissioning Event constants
export const MATTER_COMMISSIONING_EVENT = "MatterCommissioningEvent";
export const MATTER_EVENT_COMMISSIONING_COMPLETE = "COMMISSIONING_COMPLETE";
export const MATTER_EVENT_CONFIRM_NODE_REQUEST = "CONFIRM_NODE_REQUEST";
export const MATTER_EVENT_NODE_NOC_REQUEST = "NODE_NOC_REQUEST";
export const MATTER_EVENT_COMMISSIONING_CONFIRMATION_REQUEST =
  "COMMISSIONING_CONFIRMATION_REQUEST";
export const MATTER_EVENT_COMMISSIONING_CONFIRMATION_RESPONSE =
  "COMMISSIONING_CONFIRMATION_RESPONSE";
export const MATTER_EVENT_COMMISSIONING_ERROR = "COMMISSIONING_ERROR";
export const MATTER_EVENT_RMNEO_ATTESTATION_CHALLENGE =
  "RMNEO_ATTESTATION_CHALLENGE";
export const MATTER_EVENT_RMNEO_MATTER_ATTESTATION_DATA =
  "RMNEO_MATTER_ATTESTATION_DATA";

/** Android GPS commissioning service intermediate complete (not terminal). */
export const MATTER_COMMISSIONING_SOURCE_GPS = "GPS_SERVICE";

/** Android HeadlessJS confirm task terminal complete. */
export const MATTER_COMMISSIONING_SOURCE_HEADLESS_JS = "HEADLESS_JS";

/** Cap on the post-commission cloud sync; the node is already commissioned by then. */
export const MATTER_POST_COMMISSION_SYNC_TIMEOUT_MS = 15000;

/** Rejection message raised when {@link MATTER_POST_COMMISSION_SYNC_TIMEOUT_MS} wins. */
export const MATTER_POST_COMMISSION_SYNC_TIMEOUT_ERROR =
  "MATTER_POST_COMMISSION_SYNC_TIMEOUT";

/** iOS: cap on waiting for the SDK to finish its cloud confirm before the first sync. */
export const MATTER_CLOUD_CONFIRM_WAIT_TIMEOUT_MS = 15000;

/** Rejection message raised when {@link MATTER_CLOUD_CONFIRM_WAIT_TIMEOUT_MS} wins. */
export const MATTER_CLOUD_CONFIRM_WAIT_TIMEOUT_ERROR =
  "MATTER_CLOUD_CONFIRM_WAIT_TIMEOUT";

/**
 * AppRegistry names in `registerHeadless.ts` — must match
 * `AppConstants.TASK_ISSUE_NOC` / `TASK_CONFIRM_COMMISSION` in Android.
 */
export const HEADLESS_JS_TASK_MATTER_ISSUE_NOC = "MatterIssueNocTask";
export const HEADLESS_JS_TASK_MATTER_CONFIRM_COMMISSION =
  "MatterConfirmCommissionTask";

// HeadlessJS handled event types (bypasses postMessage to native)
export const HEADLESS_HANDLED_TYPES = [
  "COMMISSIONING_CONFIRMATION_RESPONSE",
];

// HeadlessJS Task Types
export const HEADLESS_TASK_ISSUE_NOC = "ISSUE_NOC";
export const HEADLESS_TASK_CONFIRM_COMMISSION = "CONFIRM_COMMISSION";

// Commissioning Status Values
export const STATUS_PENDING = "pending";
export const STATUS_SUCCESS = "success";
export const STATUS_FAILED = "failed";

// Metadata Keys
export const METADATA_KEY_CHALLENGE = "challenge";
export const METADATA_KEY_CHALLENGE_RESPONSE = "challengeResponse";
export const METADATA_KEY_CHALLENGE_RESPONSE_SNAKE = "challenge_response";
/**
 * Canonical RainMaker flag key inside `metadata.Matter`, aligned with reference
 * Android/iOS apps and the Matter SDK (`ESPRMMatterMetadataInterface.isRainmaker`).
 */
export const METADATA_KEY_IS_RAINMAKER = "isRainmaker";
export const METADATA_KEY_RAINMAKER_NODE_ID = "rainmaker_node_id";
export const METADATA_KEY_MATTER_NODE_ID = "matterNodeId";

/**
 * RMNeo capability tag for pure Matter nodes: sent on `/confirm` so the cloud
 * tags the node `["matter"]` (without `rmng`) instead of relying on its
 * node_id == matter_node_id heuristic.
 */
export const MATTER_CAPABILITY = "matter";

// HeadlessJS Error Messages
export const HEADLESS_ERROR_MISSING_TASK_DATA = "Missing required task data";
export const HEADLESS_ERROR_USER_NOT_AUTHENTICATED = "User not authenticated. Cannot issue NOC.";
export const HEADLESS_ERROR_UNKNOWN = "Unknown error";
export const HEADLESS_ERROR_NATIVE_MODULE_UNAVAILABLE = "Native module method not available";
export const HEADLESS_ERROR_SDK_CANNOT_ADD_MATTER = "Active SDK cannot add Matter devices";
export const HEADLESS_COMMISSIONING_DESCRIPTION = "Matter node commissioning in progress";

// Matter Commissioning Status constants
export const MATTER_STATUS_PREPARING = "Preparing...";
export const MATTER_STATUS_PREPARING_FABRIC = "Preparing fabric...";
export const MATTER_STATUS_CONVERTING_FABRIC = "Converting home to Matter fabric...";
export const MATTER_STATUS_STARTING_COMMISSIONING = "Starting commissioning...";
export const MATTER_STATUS_CONFIRMING_DEVICE = "Confirming device...";
export const MATTER_STATUS_ISSUING_CERTIFICATE = "Issuing user certificate...";

// Config Scan constants
export const CONFIG_FETCH_TIMEOUT_MS = 10000;

// APP BRAND
/** File name of the saved brand.json in the app's documents directory. */
export const BRAND_FILE_NAME = "brand.json";
/** Documents-directory folder holding one subfolder of downloaded images per brand checksum. */
export const BRAND_IMAGES_DIR = "brand";
/** Brand `schemaVersion`s this app draws; a brand with any other version is not applied. */
export const SUPPORTED_BRAND_SCHEMA_VERSIONS: readonly number[] = [1];
/** Largest brand.json the app accepts, in bytes. */
export const BRAND_JSON_MAX_BYTES = 32 * 1024;
/** Theme names a brand can list in `config.supportedThemes`. */
export const BRAND_THEME_LIGHT = "light";
export const BRAND_THEME_DARK = "dark";
/** Suffix of a device icon key for the device's online look. */
export const BRAND_ONLINE_ICON_SUFFIX = "-online";
/** Image references the app can draw: hosted images and the phone's saved copies of them. */
export const BRAND_DRAWABLE_IMAGE_PREFIXES: readonly string[] = ["https://", "file://"];
/** The `brand` parameter of the web page URL, carrying the brand as base64url JSON. */
export const BRAND_URL_PARAM = "brand";
/** Largest brand image the app downloads, in bytes. */
export const BRAND_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
/** Timeout for each brand image download. */
export const BRAND_IMAGE_FETCH_TIMEOUT_MS = 30000;
/** Max brand images downloaded at the same time. */
export const BRAND_IMAGE_FETCH_CONCURRENCY = 4;
/** Wait before the single retry of a brand.json fetch that failed on the network. */
export const BRAND_FETCH_RETRY_MS = 1500;
/** brand.json HTTP statuses that mean no brand is published; S3 returns 403 for a missing key in an unlistable bucket. */
export const BRAND_NOT_PUBLISHED_STATUSES: readonly number[] = [403, 404];

// DEPLOYMENT TRUST SHEET
/** Bottom-sheet height as a fraction of the phone window for the trust prompt. */
export const DEPLOYMENT_TRUST_SHEET_HEIGHT_RATIO = 0.75;
/** SDK and brand logo size in the trust sheet (px). */
export const DEPLOYMENT_TRUST_ICON_SIZE = 75;
/** Max wait for the deployment logo prefetch; the trust sheet shows no logo if it takes longer. */
export const BRAND_LOGO_PREFETCH_TIMEOUT_MS = 3000;

// QR Code Scanner constants
export const QR_CODE_TYPE = "qr";
export const QR_PROVISION_CONNECT_TIMEOUT_MS = 15000;
export const QR_PROVISION_CONNECT_TIMEOUT_ERROR = "DEVICE_CONNECTION_TIMEOUT";
/**
 * Max wait for each post-connect provisioning step (version info,
 * capabilities, PoP, session init). A hung native call otherwise leaves the
 * scan screen spinning forever with all controls disabled.
 */
export const QR_PROVISION_STEP_TIMEOUT_MS = 10000;
/**
 * Max wait for tearing down a device left connected by a previous scan before
 * starting a new connection to the same peripheral.
 */
export const QR_PROVISION_DISCONNECT_TIMEOUT_MS = 3000;
/**
 * Attempts for creating the provisioning device. The native create runs a BLE
 * scan for the device's advertisement; a device that was just disconnected can
 * miss the first scan window, so allow one retry.
 */
export const QR_PROVISION_CREATE_ATTEMPTS = 2;

/**
 * Overall app budget for node-online wait + MQTT reconnect retries during
 * "Setting up the Node" (1 minute). Enforced in the adaptor because the SDK
 * timeout may never start if `connectMQTT` / subscribe hangs first.
 */
export const PROVISION_WAIT_FOR_ONLINE_TIMEOUT_MS = 60_000;
/**
 * How many times to run `waitForNodeOnline` (with MQTT reconnect between
 * failures) before surfacing a provision error.
 */
export const PROVISION_WAIT_FOR_ONLINE_MAX_ATTEMPTS = 5;
/**
 * Per-attempt online wait inside the overall 1-minute budget
 */
export const PROVISION_WAIT_FOR_ONLINE_ATTEMPT_TIMEOUT_MS = 10_000;
/**
 * Brief pause after a forced MQTT reconnect before the next online wait.
 */
export const PROVISION_WAIT_FOR_ONLINE_RETRY_DELAY_MS = 2_000;
/**
 * Technical progress `description` values emitted during RMNeo post-provision
 * setup (wait-for-online / MQTT reconnect / timezone). Mapped to i18n in the
 * provision UI — do not show these strings raw to the user.
 */
export const PROVISION_SETUP_PROGRESS_MESSAGES = {
  CHECKING_NODE_ONLINE: "Checking node online status",
  TRYING_RECONNECT: "Trying reconnect",
  UPDATING_NODE_TIMEZONE: "Updating node timezone",
  COMPLETE: "Complete",
} as const;
/**
 * Stable error tag thrown when RMNeo node-online wait (+ retries) times out.
 * Mapped to i18n in the provision UI — do not show this string raw.
 */
export const PROVISION_NODE_ONLINE_TIMEOUT_ERROR =
  "PROVISION_NODE_ONLINE_TIMEOUT";
/**
 * SDK `ProvErrorCodes.NODE_ONLINE_TIMEOUT` string (when the SDK timer does fire).
 */
export const SDK_NODE_ONLINE_TIMEOUT_ERROR = "NODE_ONLINE_TIMEOUT";
/**
 * SDK `ProvErrorCodes.NO_PROVISION_STATE_TO_RESUME` — a Wi-Fi retry was asked
 * for with no completed association to resume from.
 */
export const SDK_NO_PROVISION_STATE_TO_RESUME_ERROR =
  "NO_PROVISION_STATE_TO_RESUME";
/**
 * SDK `errorCode` when user↔node mapping verify fails because the
 * node id from the device is unknown to this backend/project.
 */
export const SDK_ERROR_CODE_NODES_DO_NOT_EXIST = "100015";
/** SDK `description` paired with `SDK_ERROR_CODE_NODES_DO_NOT_EXIST`. */
export const SDK_ERROR_DESC_NODES_DO_NOT_EXIST = "Nodes do not exist";
export const CAMERA_TYPE_FRONT = "front";
export const CAMERA_TYPE_BACK = "back";
/**
 * expo-camera `pictureSize` for QR scanners. Lower than default `High` so
 * AVCaptureSession uses a lighter preset (preview + barcode frames).
 */
export const CAMERA_PICTURE_SIZE_QR = "640x480";
/**
 * Delay before mounting `CameraView` after navigation / gate checks settle.
 * iOS starts AVCapture during the transition if mounted immediately → jank.
 */
export const QR_CAMERA_MOUNT_DELAY_IOS_MS = 220;
/** Android can mount promptly after interactions. */
export const QR_CAMERA_MOUNT_DELAY_ANDROID_MS = 0;
/** Brief unmount gap when remounting after Scan Again. */
export const QR_CAMERA_REMOUNT_GAP_MS = 50;
/** Guide frame width as a fraction of window width. */
export const QR_SCANNER_GUIDE_WIDTH_RATIO = 0.8;

// Constants for challenge-response communication
export const ESP_CHALLENGE_RESPONSE_CONSTANTS = {
  // Device communication endpoints (only challenge-response needed)
  CH_RESP_ENDPOINT: "ch_resp",
  // Challenge-response capability
  CHALLENGE_RESPONSE_CAPABILITY: "ch_resp",
};
export const TRANSPORT_BLE = "TRANSPORT_BLE";
export const BLE = "BLE";

// Constants for polling
export const POLLING = {
  MAX_ATTEMPTS: 5,
  INTERVAL_MS: 2000,
  ENABLE_LOGGING: true,
  DEFAULT_LABEL: "Polling",
  NODE_CONFIG_LABEL: "Node config",
};
// TIME SERIES CHART: WINDOWS (server aggregation buckets shared by RainMaker classic DynamoDB, classic Timestream and Neo)
export const TS_WINDOW_HOURLY = "hourly";
export const TS_WINDOW_DAILY = "daily";
export const TS_WINDOW_WEEKLY = "weekly";
export const TS_WINDOW_MONTHLY = "monthly";
export const TS_WINDOWS = [
  TS_WINDOW_HOURLY,
  TS_WINDOW_DAILY,
  TS_WINDOW_WEEKLY,
  TS_WINDOW_MONTHLY,
] as const;
/** Chart tab that plots unaggregated samples instead of a window. */
export const TS_MODE_RAW = "raw";

// TIME SERIES CHART: BUCKET STATISTICS (the aggregator dropdown)
export const TS_STAT_AVG = "avg";
export const TS_STAT_MIN = "min";
export const TS_STAT_MAX = "max";
export const TS_STAT_COUNT = "count";
export const TS_STAT_SUM = "sum";
export const TS_STAT_FIRST = "first";
export const TS_STAT_LAST = "last";
/** Latest absolute meter reading of a cumulative (energy-style) parameter. */
export const TS_STAT_READING = "reading";
export const TS_STATS = [
  TS_STAT_AVG,
  TS_STAT_MIN,
  TS_STAT_MAX,
  TS_STAT_COUNT,
  TS_STAT_SUM,
  TS_STAT_FIRST,
  TS_STAT_LAST,
  TS_STAT_READING,
] as const;

// TIME SERIES CHART: PROVIDER IDENTIFIERS (which backend read model serves a param)
export const TS_PROVIDER_RM_TIMESTREAM = "rm-timestream";
export const TS_PROVIDER_RM_DYNAMO = "rm-dynamo";
export const TS_PROVIDER_NEO = "neo";

// TIME SERIES CHART: RANGE UNITS (calendar units a chart range is aligned to and stepped by)
export const TS_RANGE_UNIT_HOUR = "hour";
export const TS_RANGE_UNIT_DAY = "day";
export const TS_RANGE_UNIT_WEEK = "week";
export const TS_RANGE_UNIT_MONTH = "month";

// TIME SERIES CHART: CALENDAR
/** How many years back the custom range calendar can scroll. */
export const TS_CALENDAR_LOOKBACK_YEARS = 5;

// TIME SERIES CHART: BACKEND STATUS VALUES
/** Classic DynamoDB aggregates mark the in-progress window with this status. */
export const TS_BUCKET_STATUS_LIVE = "latest";

// Chart Types
export const CHART_TYPE_BAR = "bar";
export const CHART_TYPE_LINE = "line";

// WebRTC Connection State constants
export const WEBRTC_CONNECTION_STATE = {
  CONNECTED: "connected",
  CONNECTING: "connecting",
  DISCONNECTED: "disconnected",
  CLOSED: "closed",
  FAILED: "failed",
} as const;

// WebRTC Signaling Client Event Names
export const WEBRTC_SIGNALING_EVENTS = {
  OPEN: "open",
  SDP_ANSWER: "sdpAnswer",
  ICE_CANDIDATE: "iceCandidate",
  CLOSE: "close",
  ERROR: "error",
} as const;

// WebRTC Translation Keys
export const WEBRTC_TRANSLATION_KEYS = {
  ERROR_HEADER: "layout.shared.errorHeader",
  CONNECTION_FAILED: "device.camera.errors.connectionFailed",
} as const;

// WebRTC Default Messages
export const WEBRTC_DEFAULT_MESSAGES = {
  ERROR: "Error",
  CONNECTION_FAILED: "Connection failed",
} as const;

// WebRTC Media constants
export const WEBRTC_MEDIA_KIND_VIDEO = "video";
export const WEBRTC_MEDIA_KIND_AUDIO = "audio";
export const WEBRTC_TRANSCEIVER_DIRECTION_RECVONLY = "recvonly";
export const WEBRTC_TRANSCEIVER_DIRECTION_SENDRECV = "sendrecv";
/** Auto-hide delay (ms) for the in-video media controls overlay after a tap. */
export const CAMERA_CONTROLS_AUTO_HIDE_MS = 3000;
/** Delay (ms) before re-applying loudspeaker routing after WebRTC audio connects (iOS). */
export const WEBRTC_LOUDSPEAKER_ROUTE_DELAY_MS = 500;
/**
 * Max wait (ms) for a local-control SDP answer before falling back to cloud KVS signaling.
 * Covers the full local handshake: secure session connect + mic getUserMedia +
 * fragmented offer send (several round-trips) + answer poll.
 */
export const WEBRTC_LOCAL_FALLBACK_TIMEOUT_MS = 15000;

// Local-control WebRTC signaling (esp_local_ctrl) constants
export const ESPRM_WEBRTC_SIGNAL_ENDPOINT = "webrtc_signal";
export const WEBRTC_LOCAL_POLL_INTERVAL_FAST_MS = 100;
export const WEBRTC_LOCAL_POLL_INTERVAL_SLOW_MS = 200;
export const WEBRTC_LOCAL_POLL_TIMEOUT_MS = 30000;
export const WEBRTC_LOCAL_MAX_POLL_FAILURES = 5;
/**
 * Peer-id prefix MUST start with `local-`: the firmware keys on it to route the
 * SDP answer back over the local-control channel (vs the cloud KVS channel).
 * The CLI uses `local-cli-`; we use `local-app-`.
 */
export const WEBRTC_LOCAL_PEER_ID_PREFIX = "local-app-";

// AGENT CHAT WEBSOCKET
export const AGENT_WS_MESSAGE_TYPE_USER = "user";
export const AGENT_WS_MESSAGE_TYPE_ASSISTANT = "assistant";
export const AGENT_WS_MESSAGE_TYPE_ASSISTANT_DELTA = "assistant_delta";
export const AGENT_WS_MESSAGE_TYPE_THINKING = "thinking";
export const AGENT_WS_MESSAGE_TYPE_THINKING_DELTA = "thinking_delta";
export const AGENT_WS_MESSAGE_TYPE_TOOL_CALL_INFO = "tool_call_info";
export const AGENT_WS_MESSAGE_TYPE_TOOL_RESULT_INFO = "tool_result_info";
export const AGENT_WS_MESSAGE_TYPE_TRANSACTION_END = "transaction_end";
export const AGENT_WS_MESSAGE_TYPE_HANDSHAKE_ACK = "handshake_ack";
export const AGENT_WS_MESSAGE_TYPE_HANDSHAKE = "handshake";
export const AGENT_WS_MESSAGE_TYPE_USAGE_INFO = "usage_info";
export const AGENT_WS_MESSAGE_TYPE_TIMEOUT = "timeout";
export const AGENT_WS_MESSAGE_TYPE_SYSTEM = "system";
export const AGENT_WS_CONTENT_TYPE_TEXT = "text";
export const AGENT_WS_CONTENT_TYPE_JSON = "json";
export const AGENT_WS_CONTENT_TYPE_MULTIMODAL = "multimodal";
export const AGENT_CHAT_MESSAGE_TYPE_THINKING = "thinking";
export const AGENT_CHAT_MESSAGE_TYPE_THINKING_INDICATOR = "thinking_indicator";
export const AGENT_CHAT_THINKING_INDICATOR_MESSAGE_ID = "__thinking-indicator__";
export const AGENT_CHAT_MESSAGE_TYPE_TOOL = "tool";
export const AGENT_CHAT_MESSAGE_TYPE_SYSTEM = "system";
export const AGENT_CHAT_MESSAGE_TYPE_ASSISTANT = "assistant";
export const AGENT_CHAT_TOOL_PREFIX_EXECUTING = "Executing tool";
export const AGENT_CHAT_TOOL_PREFIX_RESULT = "Tool result";
export const AGENT_CHAT_THINKING_PREFIX = "Thinking:";
export const AGENT_CHAT_THINKING_INDICATOR_DELAY_MS = 1000;
export const AGENT_MEDIA_TYPE_IMAGE = "image";
export const AGENT_MEDIA_TYPE_VIDEO = "video";
export const AGENT_MEDIA_TYPE_DOCUMENT = "document";
export const AGENT_CHAT_MESSAGE_ROLE_USER = "user";
export const AGENT_CHAT_MESSAGE_ROLE_ASSISTANT = "assistant";
export const HTTP_METHOD_PUT = "PUT";
export const IMAGE_MIME_TYPE_JPEG = "image/jpeg";
export const IMAGE_MIME_TYPE_PNG = "image/png";
export const IMAGE_MIME_TYPE_WEBP = "image/webp";
export const IMAGE_MIME_TYPE_GIF = "image/gif";
/** Prefix for all raster/image MIME types (clipboard and file input). */
export const IMAGE_MIME_TYPE_PREFIX = "image/";
/** JSON document MIME type. */
export const JSON_MIME_TYPE = "application/json";
/** Plain-text clipboard MIME type. */
export const TEXT_MIME_TYPE_PLAIN = "text/plain";

// QR IMAGE DECODE (web Barcode Detector / jsQR)
/** Barcode Detector API format for QR payloads. */
export const QR_IMAGE_BARCODE_FORMAT = "qr_code";
/** Canvas 2D context id used when decoding a QR image. */
export const QR_IMAGE_CANVAS_CONTEXT_2D = "2d";
/** Longest image edge (px) before downscaling for QR decode. */
export const QR_IMAGE_DECODE_MAX_EDGE = 1600;
/** Source-error code when no QR is found in an image. */
export const QR_IMAGE_SOURCE_ERROR_NO_QR = "NO_QR";

/** WebRTC getStats() report `type` values used by camera stats parsing. */
export const WEBRTC_STATS_REPORT_TYPE = {
  INBOUND_RTP: "inbound-rtp",
  TRACK: "track",
  CODEC: "codec",
} as const;

// GALLERY / FILE LIST (CDF getFiles + media classification)
/** RainMaker file list entity type for node-scoped files. */
export const GALLERY_FILE_ENTITY_TYPE_NODE = "node";
/** Classified media kind: image. */
export const GALLERY_MEDIA_TYPE_IMAGE = "image";
/** Classified media kind: video. */
export const GALLERY_MEDIA_TYPE_VIDEO = "video";
/** Classified media kind: neither image nor video. */
export const GALLERY_MEDIA_TYPE_OTHER = "other";
/** Grid filter that shows every media kind. */
export const GALLERY_FILTER_ALL = "all";
/** Filename prefix used by firmware for still snapshots. */
export const GALLERY_NAME_PREFIX_SNAPSHOT = "snapshot";
/** Filename prefix used by firmware for video clips. */
export const GALLERY_NAME_PREFIX_CLIP = "clip";
/** Extensions treated as images when MIME type is missing. */
export const GALLERY_IMAGE_EXTENSIONS = [
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "bmp",
] as const;
/** Extensions treated as videos when MIME type is missing. */
export const GALLERY_VIDEO_EXTENSIONS = [
  "mp4",
  "mkv",
  "webm",
  "mov",
  "m4v",
] as const;

// CAMERA CMD-RESP (jpeg-capture / snapshot upload)
/** Framework command id (0x1001) carried by every cmd-resp request. */
export const CAMERA_SNAPSHOT_COMMAND_ID = 4097;
/** Device-side response timeout (seconds) the cmd-resp framework waits for. */
export const NODE_CMD_DEFAULT_TIMEOUT = 1000;
/** Camera command name understood by the firmware. */
export const CAMERA_CMD_JPEG_CAPTURE = "jpeg-capture";
/** `jpeg-capture` arg that tells the device to upload the snapshot to RainMaker storage. */
export const CAMERA_CMD_ARG_UPLOAD = "--upload";
/** `jpeg-capture` arg flag selecting JPEG quality (1-100); lower = smaller file. */
export const CAMERA_CMD_ARG_QUALITY = "--quality";
/** `jpeg-capture` arg flag selecting capture resolution as `[width, height]`. */
export const CAMERA_CMD_ARG_RES = "--res";
/**
 * `jpeg-capture` arg flag carrying the agent id. Together with `--conv-id` it
 * lets the firmware target the agent `media/upload-url` endpoint.
 */
export const CAMERA_CMD_ARG_AGENT_ID = "--agent-id";
/**
 * `jpeg-capture` arg flag carrying the agent conversation id. The firmware
 * uploads the snapshot into this conversation via the agent media upload flow.
 */
export const CAMERA_CMD_ARG_CONV_ID = "--conv-id";
/**
 * Capture quality (JPEG, 1-100) used for cloud snapshots. Kept low to shrink the
 * file so device upload + phone download/re-upload stay fast.
 */
export const CAMERA_CAPTURE_QUALITY = "30";
/** Capture resolution (`[width, height]`) used for cloud snapshots. 720p. */
export const CAMERA_CAPTURE_RESOLUTION: [number, number] = [1280, 720];
/** Status-polling interval for an in-flight cmd-resp request. */
export const NODE_CMD_POLL_INTERVAL_MS = 2000;
/** Max poll attempts before treating cmd-resp as timed out client-side. */
export const NODE_CMD_POLL_MAX_ATTEMPTS = 15;
/** `pollUntilReady` label for camera snapshot cmd-resp status waits. */
export const NODE_CMD_POLL_LABEL_SNAPSHOT = "camera snapshot cmd-resp";
/** Terminal cmd-resp status: success. */
export const NODE_CMD_STATUS_SUCCESS = "success";
/** Terminal cmd-resp status: failure. */
export const NODE_CMD_STATUS_FAILURE = "failure";
/** Terminal cmd-resp status: timed out. */
export const NODE_CMD_STATUS_TIMED_OUT = "timed_out";
/** Threshold (bytes) above which a snapshot size is shown in MB rather than KB. */
export const SNAPSHOT_SIZE_MB_THRESHOLD = 1024 * 1024;

// MATTER DATA VALUE TYPES (Apple MTRDataValueDictionary / CHIP TLV wire shape)
export const MATTER_DATA_VALUE_TYPE_NULL = "Null";
export const MATTER_DATA_VALUE_TYPE_BOOLEAN = "Boolean";
export const MATTER_DATA_VALUE_TYPE_UNSIGNED_INTEGER = "UnsignedInteger";
export const MATTER_DATA_VALUE_TYPE_SIGNED_INTEGER = "SignedInteger";
export const MATTER_DATA_VALUE_TYPE_FLOAT = "Float";
export const MATTER_DATA_VALUE_TYPE_DOUBLE = "Double";
export const MATTER_DATA_VALUE_TYPE_UTF8_STRING = "UTF8String";
export const MATTER_DATA_VALUE_TYPE_OCTET_STRING = "OctetString";
export const MATTER_DATA_VALUE_TYPE_STRUCTURE = "Structure";
export const MATTER_DATA_VALUE_TYPE_ARRAY = "Array";

// LANGUAGE / i18n
/** Supported locale (ISO 639-1) for English bundle. */
export const LANGUAGE_CODE_EN = "en";
/** Supported locale (ISO 639-1) for Simplified Chinese bundle. */
export const LANGUAGE_CODE_ZH = "zh";
/** Sentinel value used in persisted storage / UI to mean "follow device language". */
export const LANGUAGE_CODE_SYSTEM = "system";
/** Fallback when device locale does not match any supported bundle. */
export const LANGUAGE_DEFAULT = LANGUAGE_CODE_EN;
/** AsyncStorage key for the user-selected language override. */
export const LANGUAGE_STORAGE_KEY = "@app/language";

/** ISO codes shipped as full translation bundles (must match `i18n.ts` resources). */
export const SUPPORTED_LANGUAGE_CODES = [
  LANGUAGE_CODE_EN,
  LANGUAGE_CODE_ZH,
] as const;
export type SupportedLanguageCode = (typeof SUPPORTED_LANGUAGE_CODES)[number];

/**
 * Maps regional / script-tagged BCP-47 codes (e.g. `zh-CN`, `zh-Hans`, `en-US`) to one of the
 * `SUPPORTED_LANGUAGE_CODES`. Anything not listed falls back to `LANGUAGE_DEFAULT`.
 */
export const LANGUAGE_REGIONAL_MAP: Record<string, SupportedLanguageCode> = {
  en: LANGUAGE_CODE_EN,
  "en-US": LANGUAGE_CODE_EN,
  "en-GB": LANGUAGE_CODE_EN,
  zh: LANGUAGE_CODE_ZH,
  "zh-CN": LANGUAGE_CODE_ZH,
  "zh-Hans": LANGUAGE_CODE_ZH,
  "zh-Hans-CN": LANGUAGE_CODE_ZH,
  "zh-SG": LANGUAGE_CODE_ZH,
  "zh-Hant": LANGUAGE_CODE_ZH,
  "zh-TW": LANGUAGE_CODE_ZH,
  "zh-HK": LANGUAGE_CODE_ZH,
};
// AUTOMATION CARD CONDITION TAG SYMBOLS (display-only; picker/create flows keep their own labels)
/** Display symbol for equal condition on the automation card When tag. */
export const AUTOMATION_CONDITION_SYMBOL_EQUAL = "=";
/** Display symbol for not-equal condition on the automation card When tag. */
export const AUTOMATION_CONDITION_SYMBOL_NOT_EQUAL = "!=";
/** Display symbol for greater-than condition on the automation card When tag. */
export const AUTOMATION_CONDITION_SYMBOL_GREATER_THAN = ">";
/** Display symbol for less-than condition on the automation card When tag. */
export const AUTOMATION_CONDITION_SYMBOL_LESS_THAN = "<";
/** Display symbol for greater-than-or-equal condition on the automation card When tag. */
export const AUTOMATION_CONDITION_SYMBOL_GREATER_THAN_OR_EQUAL = ">=";
/** Display symbol for less-than-or-equal condition on the automation card When tag. */
export const AUTOMATION_CONDITION_SYMBOL_LESS_THAN_OR_EQUAL = "<=";

/** RMNeo+Matter compressed endpoint topology keys (`endpoint.c.s.<cluster>.c|a.<id>`). */
export const MATTER_TOPOLOGY_KEY_C = "c";
export const MATTER_TOPOLOGY_KEY_S = "s";
export const MATTER_TOPOLOGY_KEY_A = "a";

/** Fieldless On/Off command TLV (empty Structure). */
export const MATTER_EMPTY_STRUCTURE_TLV_HEX = "0x1518";

/** Default Matter attribute id (hex) when a param's `_matterPath` omits one. */
export const MATTER_DEFAULT_ATTRIBUTE_HEX = "0x0";

/** CDF / Matter light param names used in schedule encode/decode. */
export const MATTER_PARAM_NAME_POWER = "Power";
export const MATTER_PARAM_NAME_BRIGHTNESS = "Brightness";
export const MATTER_PARAM_NAME_CCT = "CCT";
export const MATTER_PARAM_NAME_COLOR_TEMPERATURE = "ColorTemperature";
export const MATTER_PARAM_NAME_HUE = "Hue";
export const MATTER_PARAM_NAME_SATURATION = "Saturation";
