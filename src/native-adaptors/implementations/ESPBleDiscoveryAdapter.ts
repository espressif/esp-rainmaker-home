/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BLE_DISCOVERY_LOST_EVENT,
  BLE_DISCOVERY_SERVICE_TYPE,
  BLE_DISCOVERY_UPDATE_EVENT,
} from "@shared/utils/constants";
import {
  DeviceEventEmitter,
  NativeEventEmitter,
  NativeModules,
  Platform,
  type EmitterSubscription,
} from "react-native";
import {
  BLE_DISCOVERY_DEFAULT_RADAR_INTERVAL_MS,
  type BleDiscoveryEvent,
  type BleDiscoverySettings,
  type ESPBleDiscoveryAdapterInterface,
} from "@espressif/rainmaker-base-sdk";
import type {
  BleDiscoveryFoundPayload,
  BleDiscoveryLostPayload,
  BleDiscoveryMonitorSettings,
  ESPBleDiscoveryModuleInterface,
} from "../interfaces/ESPBleDiscoveryInterface";

const LOG_PREFIX = "[ESPBleDiscoveryAdapter]";
/** Name prefix when settings omit one; the same default `app.config.ts` writes for `BLE_NAME_PREFIX`. */
const DEFAULT_BLE_NAME_PREFIX = "PROV_";

const logger = {
  /**
   * Logs a non-fatal discovery warning.
   * @param message - Short description of the issue.
   * @param [detail] - Optional extra context (e.g. invalid interval value).
   */
  warn(message: string, detail?: unknown): void {
    if (detail === undefined) {
      console.warn(LOG_PREFIX, message);
      return;
    }
    console.warn(LOG_PREFIX, message, detail);
  },
  /**
   * Logs a discovery failure.
   * @param message - Short description of the failure.
   * @param error - Thrown value or other error detail.
   */
  error(message: string, error: unknown): void {
    console.error(LOG_PREFIX, message, error);
  },
};

const nativeModule = NativeModules.ESPBleDiscoveryModule as
  | ESPBleDiscoveryModuleInterface
  | undefined;

const eventEmitter =
  Platform.OS === "ios" && nativeModule
    ? new NativeEventEmitter(NativeModules.ESPBleDiscoveryModule)
    : DeviceEventEmitter;

let subscriptions: EmitterSubscription[] = [];

/** Listener that receives SDK-shaped found/lost discovery events. */
type DiscoveryListener = (event: BleDiscoveryEvent) => void;

/**
 * True when the native payload is a BLE discovery event with a non-empty name.
 * @param serviceType - Native service type string.
 * @param name - Advertised BLE name.
 * @returns Whether the payload should be forwarded to the SDK.
 */
function isBleDiscoveryEvent(serviceType: string | undefined, name: string | undefined): boolean {
  return serviceType === BLE_DISCOVERY_SERVICE_TYPE && typeof name === "string" && name.length > 0;
}

/**
 * Coerces caller settings into the native monitor contract.
 * @param settings - SDK discovery settings; may be null or omit a valid interval.
 * @returns Native monitor settings; absent prefix and interval fall back to the defaults.
 */
function toMonitorSettings(settings: BleDiscoverySettings | null | undefined): BleDiscoveryMonitorSettings {
  const namePrefix =
    typeof settings?.namePrefix === "string" ? settings.namePrefix : DEFAULT_BLE_NAME_PREFIX;
  const interval = settings?.radarIntervalMs;
  if (typeof interval === "number" && Number.isFinite(interval) && interval > 0) {
    return { namePrefix, radarIntervalMs: Math.floor(interval) };
  }
  if (interval !== undefined) {
    logger.warn("invalid radarIntervalMs; using default", interval);
  }
  return { namePrefix, radarIntervalMs: BLE_DISCOVERY_DEFAULT_RADAR_INTERVAL_MS };
}

/**
 * Maps a native found payload to an SDK found event, or `null` when invalid.
 * @param payload - Native {@link BLE_DISCOVERY_UPDATE_EVENT} payload.
 * @returns SDK found event, or `null` when the payload is not a BLE discovery name.
 */
function toFoundEvent(payload: BleDiscoveryFoundPayload | null | undefined): BleDiscoveryEvent | null {
  if (!payload || !isBleDiscoveryEvent(payload.serviceType, payload.name)) {
    return null;
  }
  const rssi = payload.rssi;
  return {
    type: "found",
    name: payload.name,
    ...(typeof rssi === "number" && Number.isFinite(rssi) ? { rssi } : {}),
  };
}

/**
 * Maps a native lost payload to an SDK lost event, or `null` when invalid.
 * @param payload - Native {@link BLE_DISCOVERY_LOST_EVENT} payload.
 * @returns SDK lost event, or `null` when the payload is not a BLE discovery name.
 */
function toLostEvent(payload: BleDiscoveryLostPayload | null | undefined): BleDiscoveryEvent | null {
  if (!payload || !isBleDiscoveryEvent(payload.serviceType, payload.name)) {
    return null;
  }
  return { type: "lost", name: payload.name };
}

/**
 * Invokes the discovery listener; listener throws are logged and do not escape.
 * @param onEvent - SDK discovery listener.
 * @param event - Found or lost event to deliver.
 */
function publish(onEvent: DiscoveryListener, event: BleDiscoveryEvent): void {
  try {
    onEvent(event);
  } catch (error) {
    logger.error("discovery listener failed", error);
  }
}

/** Removes and clears all active found/lost event subscriptions. */
function removeSubscriptions(): void {
  const current = subscriptions;
  subscriptions = [];
  for (const subscription of current) {
    try {
      subscription.remove();
    } catch (error) {
      logger.error("failed to remove discovery listener", error);
    }
  }
}

/**
 * Subscribes to native found/lost events and forwards valid ones to `onEvent`.
 * @param onEvent - SDK discovery listener.
 * @throws When the event emitter rejects the subscription.
 */
function subscribe(onEvent: DiscoveryListener): void {
  const added: EmitterSubscription[] = [];
  try {
    added.push(
      eventEmitter.addListener(
        BLE_DISCOVERY_UPDATE_EVENT,
        (payload: BleDiscoveryFoundPayload) => {
          const event = toFoundEvent(payload);
          if (event) {
            publish(onEvent, event);
          }
        },
      ),
    );
    added.push(
      eventEmitter.addListener(BLE_DISCOVERY_LOST_EVENT, (payload: BleDiscoveryLostPayload) => {
        const event = toLostEvent(payload);
        if (event) {
          publish(onEvent, event);
        }
      }),
    );
    subscriptions = added;
  } catch (error) {
    for (const subscription of added) {
      try {
        subscription.remove();
      } catch (removeError) {
        logger.error("failed to remove discovery listener", removeError);
      }
    }
    throw error;
  }
}

/** Stops the native radar when the module is present; native errors are logged. */
function stopNativeMonitor(): void {
  if (!nativeModule?.stopMonitor) {
    return;
  }
  try {
    nativeModule.stopMonitor();
  } catch (error) {
    logger.error("failed to stop discovery", error);
  }
}

/**
 * Bridges {@link ESPBleDiscoveryModule} to the SDK discovery contract.
 * Forwards payloads unchanged; it makes no decisions.
 */
export const ESPBleDiscoveryAdapter: ESPBleDiscoveryAdapterInterface = {
  /**
   * Starts BLE name discovery: stops any prior monitor, then listens and scans.
   * @param settings - Name prefix and radar interval for the native monitor.
   * @param onEvent - Callback for SDK found/lost events.
   */
  startMonitor(settings: BleDiscoverySettings, onEvent: DiscoveryListener): void {
    ESPBleDiscoveryAdapter.stopMonitor();

    if (!nativeModule?.startMonitor) {
      logger.warn("native module unavailable");
      return;
    }

    try {
      subscribe(onEvent);
      nativeModule.startMonitor(toMonitorSettings(settings));
    } catch (error) {
      removeSubscriptions();
      stopNativeMonitor();
      logger.error("failed to start discovery", error);
    }
  },

  /**
   * Stops BLE name discovery: removes listeners and stops the native radar.
   */
  stopMonitor(): void {
    removeSubscriptions();
    stopNativeMonitor();
  },
};

export default ESPBleDiscoveryAdapter;
