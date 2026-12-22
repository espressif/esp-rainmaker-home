import fs from "fs";
import path from "path";
import { execSync } from "child_process";

/**
 * Region config files, one per region. Each holds native/build identity AND
 * the JS/runtime region config. For every region we prefer a LOCAL, gitignored
 * `.env.<region>` (a developer's real values) and fall back to the committed
 * `.env.<region>.example` template when the local file is absent (CI / fresh
 * checkout). Regardless of which region is built, BOTH are parsed here and
 * embedded under `extra.regionConfigs` so the single iOS binary can resolve its
 * region at runtime (config/region.config.ts). Region keys are identical across
 * the two regions.
 */
const REGION_ENV_FILES = {
  global: { local: ".env.global", example: ".env.global.example" },
  cn: { local: ".env.cn", example: ".env.cn.example" },
} as const;

/**
 * Resolves a region's env file: the local (gitignored, real-values) file if it
 * exists, otherwise the committed `.example` template.
 */
function resolveRegionEnvFile(pair: { local: string; example: string }): string {
  return fs.existsSync(path.join(__dirname, pair.local)) ? pair.local : pair.example;
}

/**
 * Minimal .env parser (KEY=VALUE lines, `#` comments, optional quotes).
 * Local so app.config has no dotenv dependency; fail-fast when the resolved
 * file is missing — the committed `.example` fallback means absence is a broken
 * checkout.
 */
function parseEnvFile(fileName: string): Record<string, string> {
  const filePath = path.join(__dirname, fileName);
  if (!fs.existsSync(filePath)) {
    throw new Error(
      `Missing region config file "${fileName}". The committed .example is a hard dependency — restore it before building.`
    );
  }
  const result: Record<string, string> = {};
  for (const rawLine of fs.readFileSync(filePath, "utf8").split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

/**
 * Parses a region's env, and — when a local override is in play — asserts it
 * still covers every key the committed template defines.
 *
 * The local file REPLACES the template wholesale; there is no per-key fallback.
 * So a key added to the template after a developer created their local file
 * silently resolves to `undefined`, which surfaces far from the cause (an SDK
 * rejecting an empty config, often only after a config-switch process restart).
 * Failing the build here names the missing keys instead.
 *
 * Keys the template leaves blank are developer-supplied by design (the release
 * keystore credentials), so only keys with a real template value are required.
 */
function loadRegionEnv(pair: { local: string; example: string }): Record<string, string> {
  const fileName = resolveRegionEnvFile(pair);
  const env = parseEnvFile(fileName);
  if (fileName !== pair.local) return env;

  const template = parseEnvFile(pair.example);
  const missing = Object.keys(template).filter((key) => template[key] !== "" && !(key in env));
  if (missing.length > 0) {
    throw new Error(
      `"${pair.local}" is missing ${missing.length} key(s) that "${pair.example}" defines: ` +
        `${missing.join(", ")}. The local file replaces the template wholesale — there is no ` +
        `per-key fallback — so these would resolve to undefined at runtime. Copy the lines ` +
        `across from "${pair.example}".`
    );
  }
  return env;
}

/** `true` unless the value is exactly "false" (same semantics as before). */
const flag = (v?: string): boolean => v !== "false";

/** `true` only when the value is exactly "true" (opt-in features). */
const optInFlag = (v?: string): boolean => v === "true";

const splitCsv = (v?: string): string[] =>
  (v || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** Prefix radar settings from `.env`. A blank or invalid value keeps the default. */
function bleDiscoveryFromEnv(): { namePrefix: string; radarIntervalMs: number } {
  const prefix = process.env.BLE_NAME_PREFIX?.trim();
  const rawInterval = process.env.BLE_RADAR_INTERVAL_MS?.trim();
  const interval = rawInterval === undefined || rawInterval === "" ? NaN : Number(rawInterval);
  return {
    namePrefix: prefix ? prefix : "PROV_",
    radarIntervalMs: Number.isSafeInteger(interval) && interval > 0 ? interval : 5000,
  };
}

/**
 * Maps one region env file onto the runtime region-config shape consumed via
 * config/region.config.ts `getRegionConfig()`. Reads only the JS-consumable
 * (region) keys; the native/build-identity keys that share the file are ignored
 * here — they are synced to Android/iOS by scripts/sync-env-to-*.js instead.
 */
function buildRegionConfig(env: Record<string, string>) {
  return {
    activeSdk: env.ACTIVE_SDK || "rainmaker-base-sdk",
    rmSdk: {
      baseUrl: env.BASE_URL,
      authUrl: env.THIRD_PARTY_AUTH_AUTH_URL,
      version: env.API_VERSION,
      clientId: env.THIRD_PARTY_AUTH_CLIENT_ID,
      redirectUrl: env.THIRD_PARTY_AUTH_REDIRECT_URL,
      claimUrl: env.CLAIM_URL || undefined,
    },
    rmneoSdk: {
      baseUrl: env.RMNEO_BASE_URL,
      userApiBase: env.RMNEO_USER_API_BASE,
      awsRegion: env.RMNEO_AWS_REGION,
      iotEndpoint: env.RMNEO_IOT_ENDPOINT,
      oauthConfig: {
        authorizeUrl: env.ESP_SSO_AUTHORIZE_URL || "",
        tokenUrl: env.ESP_SSO_TOKEN_URL || "",
        revokeUrl: env.ESP_SSO_REVOKE_URL || "",
        clientId: env.ESP_SSO_CLIENT_ID || "",
        redirectUri: env.THIRD_PARTY_AUTH_REDIRECT_URL || "",
        webClientId: env.ESP_SSO_WEB_CLIENT_ID || "",
        webRedirectUri: env.ESP_SSO_WEB_REDIRECT_URL || "",
        scopes: env.ESP_SSO_SCOPES || "openid email profile phone",
        resource: env.ESP_SSO_RESOURCE || "",
      },
    },
    websiteLinks: {
      website: env.WEBSITE_LINK,
      termsOfUse: env.TERMS_OF_USE_LINK,
      privacyPolicy: env.PRIVACY_POLICY_LINK,
    },
    // Region-level feature availability (disable-only layer; see
    // config/features.config.ts for the full cascade).
    features: {
      enableScenes: flag(env.ENABLE_SCENES),
      enableSchedules: flag(env.ENABLE_SCHEDULES),
      enableAutomations: flag(env.ENABLE_AUTOMATIONS),
      enableLocalControl: flag(env.ENABLE_LOCAL_CONTROL),
      enableBleControl: flag(env.ENABLE_BLE_CONTROL),
      enableNotifications: flag(env.ENABLE_NOTIFICATIONS),
      enableGroupSharing: flag(env.ENABLE_GROUP_SHARING),
      enableOta: flag(env.ENABLE_OTA),
      enableAiAgent: flag(env.ENABLE_AI_AGENT),
      enableThirdPartyAuth: flag(env.ENABLE_THIRD_PARTY_AUTH),
      enableNativeGoogleSignIn: flag(env.ENABLE_NATIVE_GOOGLE_SIGN_IN),
      enableNativeAppleSignIn: flag(env.ENABLE_NATIVE_APPLE_SIGN_IN),
      enableVoiceAssistants: flag(env.ENABLE_VOICE_ASSISTANTS),
      enableControlGroups: flag(env.ENABLE_CONTROL_GROUPS),
      enableOnNetworkProvisioning: flag(env.ENABLE_ON_NETWORK_PROVISIONING),
      enableSoftApProvisioning: optInFlag(env.ENABLE_SOFTAP_PROVISIONING),
      thirdPartyAuthProviders: flag(env.ENABLE_THIRD_PARTY_AUTH)
        ? splitCsv(env.THIRD_PARTY_AUTH_ENABLED_PROVIDERS)
        : [],
    },
  };
}

const globalRegionEnv = loadRegionEnv(REGION_ENV_FILES.global);
const cnRegionEnv = loadRegionEnv(REGION_ENV_FILES.cn);

const regionConfigs = {
  global: buildRegionConfig(globalRegionEnv),
  cn: buildRegionConfig(cnRegionEnv),
};

const webEnv = fs.existsSync(path.join(__dirname, ".env.web"))
  ? parseEnvFile(".env.web")
  : {};

/** Public FCM web config from `.env.web` (passed to `@modules/notification/web`). */
const firebaseWeb = {
  apiKey: webEnv.FIREBASE_WEB_API_KEY || process.env.FIREBASE_WEB_API_KEY || "",
  projectId: webEnv.FIREBASE_WEB_PROJECT_ID || process.env.FIREBASE_WEB_PROJECT_ID || "",
  messagingSenderId:
    webEnv.FIREBASE_WEB_MESSAGING_SENDER_ID ||
    process.env.FIREBASE_WEB_MESSAGING_SENDER_ID ||
    "",
  appId: webEnv.FIREBASE_WEB_APP_ID || process.env.FIREBASE_WEB_APP_ID || "",
  vapidKey: webEnv.FIREBASE_WEB_VAPID_KEY || process.env.FIREBASE_WEB_VAPID_KEY || "",
};

/**
 * Kept separate from `expo.version` because iOS CFBundleShortVersionString
 * must stay dotted-numeric. Precedence: CI env (`CI_COMMIT_SHORT_SHA` or
 * `APP_COMMIT_ID`), then local git, else empty string.
 */
function resolveCommitId(): string {
  const fromEnv = process.env.CI_COMMIT_SHORT_SHA || process.env.APP_COMMIT_ID;
  if (fromEnv) return fromEnv.trim();
  try {
    return execSync("git rev-parse --short HEAD", {
      cwd: __dirname,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return "";
  }
}

const commitId = resolveCommitId();

/**
 * Marketing version from package.json (single source of truth). Used for
 * `expo.version` / in-app display; native binaries are synced from the same
 * fields via prebuild scripts (`version` + `versionCode`).
 */
function readPackageVersion(): string {
  try {
    const raw = fs.readFileSync(path.join(__dirname, "package.json"), "utf8");
    const version = JSON.parse(raw)?.version;
    return typeof version === "string" && version ? version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function readPackageVersionCode(): number | undefined {
  try {
    const raw = fs.readFileSync(path.join(__dirname, "package.json"), "utf8");
    const code = JSON.parse(raw)?.versionCode;
    return typeof code === "number" ? code : undefined;
  } catch {
    return undefined;
  }
}

const packageVersion = readPackageVersion();
const packageVersionCode = readPackageVersionCode();

/**
 * Read from the compiled google-services.json so the id always tracks the FCM
 * project baked into THIS build. The template's placeholder id is treated as
 * unset — dev builds without a real Firebase config cannot receive push anyway.
 */
function readAndroidFcmProjectId(): string | undefined {
  try {
    const raw = fs.readFileSync(
      path.join(__dirname, "android/app/google-services.json"),
      "utf8"
    );
    const projectId = JSON.parse(raw)?.project_info?.project_id;
    return typeof projectId === "string" &&
      projectId &&
      projectId !== "placeholder-project-id"
      ? projectId
      : undefined;
  } catch {
    return undefined;
  }
}

export default {
  expo: {
    name: process.env.APP_NAME || "ESP RainMaker Home",
    slug: process.env.APP_SLUG || "esp-rainmaker-home",
    version: packageVersion,
    scheme: process.env.AGENTS_DEEP_LINK_SCHEME || "rainmaker",
    orientation: "portrait",
    icon: "./src/assets/images/logo.png",
    userInterfaceStyle: "automatic",
    ios: {
      supportsTablet: true,
      bundleIdentifier: process.env.IOS_APP_APPLICATION_ID || "com.espressif.novahome",
      associatedDomains: [
        `applinks:${process.env.AGENTS_DEEP_LINK_HOST || "agents.espressif.com"}`,
      ],
    },
    android: {
      adaptiveIcon: {
        foregroundImage: "./src/assets/images/logo.png",
        backgroundColor: "#ffffff"
      },
      intentFilters: [
        {
          action: "VIEW",
          autoVerify: true,
          data: [
            {
              scheme: "https",
              host: process.env.AGENTS_DEEP_LINK_HOST || "agents.espressif.com",
              pathPrefix: process.env.AGENTS_DEEP_LINK_PATH_PREFIX || "/try/agents",
            },
          ],
          category: ["BROWSABLE", "DEFAULT"],
        },
      ],
    },
    web: {
      bundler: "metro",
      output: "single",
      favicon: "./src/assets/images/logo.png"
    },
    runtimeVersion: { policy: "fingerprint" },
    // NOTE: `updates.url` below is inert — the OTA URL is per-platform and
    // lives in ios/APP/Supporting/Expo.plist and android/app/src/main/AndroidManifest.xml
    // (hand-maintained out of band from app.config.ts). Running `npx expo prebuild`
    // would overwrite both native files with the single value here, breaking OTA
    // on at least one platform. Long-term fix: move OTA URL config into a
    // per-platform config plugin or an env-driven variable.
    updates: {
      enabled: true,
      url: "https://app.rainmaker.espressif.com/ota/prod/global/ios/manifest.json",
      checkAutomatically: "ON_LOAD",
      fallbackToCacheTimeout: 0,
    },
    plugins: [
      "expo-router",
      "expo-updates",
      [
        "expo-splash-screen",
        {
          "image": "./src/assets/images/logo.png",
          "imageWidth": 200,
          "resizeMode": "contain",
          "backgroundColor": "#ffffff"
        }
      ],
      [
        "expo-camera",
        {
          "cameraPermission": "Allow $(PRODUCT_NAME) to access your camera",
          "microphonePermission": "Allow $(PRODUCT_NAME) to access your microphone",
          "recordAudioAndroid": true
        }
      ],
      [
        "expo-system-ui",
        {
          "userInterfaceStyle": "automatic"
        }
      ],
      "expo-font",
      "expo-web-browser",
      "expo-localization",
      [
        "expo-image-picker",
        {
          photosPermission:
            "Allow $(PRODUCT_NAME) to access your photos to attach images in chat",
        },
      ],
    ],
    experiments: {
      typedRoutes: true,
      // Versioned CDN path for `deploy:web` (e.g. /web/prod/global/6.1.0).
      // Empty for local `build:web` / `expo start --web` (served from domain root).
      ...(process.env.WEB_BASE_URL
        ? { baseUrl: process.env.WEB_BASE_URL.replace(/\/$/, "") }
        : {}),
    },
    extra: {
      router: {
        origin: false
      },
      eas: {
        projectId: "b020040e-1c36-426a-9528-042d4730d69e"
      },
      // Scan configuration (binary-level app capability)
      enableScanConfiguration: process.env.ENABLE_SCAN_CONFIGURATION !== 'false',
      // brand.json path, relative to a scanned deployment's client-outputs URL.
      // Unset or blank falls back to `brand/brand.json`.
      brandJsonPath: process.env.BRAND_JSON_PATH?.trim() || undefined,
      // Deployment region selector (global | cn | auto). `auto` lets the
      // single iOS binary resolve by device Region; Android flavors force one.
      appRegion: process.env.APP_REGION || 'auto',

      commitId,
      versionCode: packageVersionCode,

      // Region-scoped runtime config, one block per region with an identical
      // shape, built from the committed .env.global.example / .env.cn.example files. Consumed
      // via config/region.config.ts getRegionConfig(); legacy top-level
      // rmSdk / rmSdkCn / websiteLinks(Cn) / activeSdk keys are gone — there
      // is deliberately no fallback to them.
      regionConfigs,

      // Matter SDK (hardware/brand property — not region-varying)
      matterSdk: {
        vendorId: process.env.MATTER_VENDOR_ID,
      },

      bleControl: {
        defaultUsername: process.env.BLE_CONTROL_DEFAULT_USERNAME,
      },

      // BLE discovery (prefix radar), from BLE_NAME_PREFIX and
      // BLE_RADAR_INTERVAL_MS. A blank or invalid value keeps the default.
      bleDiscovery: bleDiscoveryFromEnv(),

      // RMNeo /v1/integrations selection: iOS matches by bundle id, Android
      // by Firebase project id. Web uses extra.firebaseWeb.projectId.
      push: {
        iosBundleId: process.env.IOS_APP_APPLICATION_ID || "com.espressif.novahome",
        androidFcmProjectId: readAndroidFcmProjectId(),
        webFirebaseProjectId: firebaseWeb.projectId || undefined,
      },

      firebaseWeb,

      // BINARY-level feature overrides (disable-only). Region availability
      // lives in regionConfigs.<region>.features; this layer disables what a
      // specific binary cannot support (e.g. notifications on the Android CN
      // binary, which ships without FCM). Absent keys default to enabled.
      features: {
        enableScenes: process.env.ENABLE_SCENES !== "false",
        enableSchedules: process.env.ENABLE_SCHEDULES !== "false",
        enableAutomations: process.env.ENABLE_AUTOMATIONS !== "false",
        enableLocalControl: process.env.ENABLE_LOCAL_CONTROL !== "false",
        enableNotifications: process.env.ENABLE_NOTIFICATIONS !== "false",
        enableGroupSharing: process.env.ENABLE_GROUP_SHARING !== "false",
        enableOta: process.env.ENABLE_OTA !== "false",
        enableAiAgent: process.env.ENABLE_AI_AGENT !== "false",
        enableThirdPartyAuth: process.env.ENABLE_THIRD_PARTY_AUTH !== "false",
        enableVoiceAssistants: process.env.ENABLE_VOICE_ASSISTANTS !== "false",
        enableCdfAutoSync: process.env.ENABLE_CDF_AUTOSYNC !== "false",
        enableControlGroups: process.env.ENABLE_CONTROL_GROUPS !== "false",
        enableOnNetworkProvisioning:
          process.env.ENABLE_ON_NETWORK_PROVISIONING !== "false",
        enableSoftApProvisioning: process.env.ENABLE_SOFTAP_PROVISIONING === "true",
        enableBackendSelector: process.env.ENABLE_BACKEND_SELECTOR !== "false",
      }

    }
  }
};
