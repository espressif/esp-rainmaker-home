/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { NativeModules } from "react-native";
import { ESPBleDiscoveryAdapter } from "../ESPBleDiscoveryAdapter";

const mockAddListener = jest.fn();
const mockRemove = jest.fn();

jest.mock("react-native", () => ({
  Platform: { OS: "android" },
  DeviceEventEmitter: {
    addListener: (...args: unknown[]) => mockAddListener(...args),
  },
  NativeEventEmitter: jest.fn(),
  NativeModules: {
    ESPBleDiscoveryModule: { startMonitor: jest.fn(), stopMonitor: jest.fn() },
  },
}));

jest.mock("@shared/utils/constants", () => ({
  BLE_DISCOVERY_UPDATE_EVENT: "BleDiscoveryUpdate",
  BLE_DISCOVERY_LOST_EVENT: "BleDiscoveryLost",
  BLE_DISCOVERY_SERVICE_TYPE: "ble",
}));

jest.mock("@espressif/rainmaker-base-sdk", () => ({
  BLE_DISCOVERY_DEFAULT_RADAR_INTERVAL_MS: 5000,
}));

const mockNative = NativeModules.ESPBleDiscoveryModule as {
  startMonitor: jest.Mock;
  stopMonitor: jest.Mock;
};

const SETTINGS = { namePrefix: "PROV_", radarIntervalMs: 5000 };

describe("ESPBleDiscoveryAdapter", () => {
  beforeEach(() => {
    mockNative.startMonitor.mockReset();
    mockNative.stopMonitor.mockReset();
    mockAddListener.mockReset();
    mockRemove.mockReset();
    mockAddListener.mockReturnValue({ remove: mockRemove });
  });

  afterEach(() => {
    ESPBleDiscoveryAdapter.stopMonitor();
  });

  it("starts the native monitor with settings", () => {
    ESPBleDiscoveryAdapter.startMonitor(SETTINGS, jest.fn());
    expect(mockNative.startMonitor).toHaveBeenCalledWith(SETTINGS);
    expect(mockAddListener).toHaveBeenCalledTimes(2);
  });

  it("maps Found/Lost native events into one onEvent callback", () => {
    const onEvent = jest.fn();
    let foundHandler: (p: { name: string; serviceType: string; rssi?: number }) => void =
      () => undefined;
    let lostHandler: (p: { name: string; serviceType: string }) => void = () =>
      undefined;
    mockAddListener.mockImplementation((event: string, handler: typeof foundHandler) => {
      if (event === "BleDiscoveryUpdate") foundHandler = handler;
      if (event === "BleDiscoveryLost") lostHandler = handler as typeof lostHandler;
      return { remove: mockRemove };
    });

    ESPBleDiscoveryAdapter.startMonitor(SETTINGS, onEvent);
    foundHandler({ name: "PROV_A", serviceType: "ble", rssi: -40 });
    lostHandler({ name: "PROV_A", serviceType: "ble" });

    expect(onEvent).toHaveBeenCalledWith({
      type: "found",
      name: "PROV_A",
      rssi: -40,
    });
    expect(onEvent).toHaveBeenCalledWith({ type: "lost", name: "PROV_A" });
  });

  it("ignores events without serviceType ble", () => {
    const onEvent = jest.fn();
    let foundHandler: (p: { name: string; serviceType: string }) => void = () =>
      undefined;
    mockAddListener.mockImplementation((event: string, handler: typeof foundHandler) => {
      if (event === "BleDiscoveryUpdate") foundHandler = handler;
      return { remove: mockRemove };
    });

    ESPBleDiscoveryAdapter.startMonitor(SETTINGS, onEvent);
    foundHandler({ name: "PROV_A", serviceType: "other" });
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("stopMonitor removes listeners and stops native", () => {
    ESPBleDiscoveryAdapter.startMonitor(SETTINGS, jest.fn());
    ESPBleDiscoveryAdapter.stopMonitor();
    expect(mockRemove).toHaveBeenCalled();
    expect(mockNative.stopMonitor).toHaveBeenCalled();
  });

  it("uses the default radar interval when settings omit it", () => {
    ESPBleDiscoveryAdapter.startMonitor({ namePrefix: "PROV_" }, jest.fn());
    expect(mockNative.startMonitor).toHaveBeenCalledWith({
      namePrefix: "PROV_",
      radarIntervalMs: 5000,
    });
  });

  it("uses the default name prefix when settings omit it", () => {
    ESPBleDiscoveryAdapter.startMonitor({ radarIntervalMs: 5000 }, jest.fn());
    expect(mockNative.startMonitor).toHaveBeenCalledWith({
      namePrefix: "PROV_",
      radarIntervalMs: 5000,
    });
  });

  it("replaces a non-positive radar interval with the default", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    ESPBleDiscoveryAdapter.startMonitor(
      { namePrefix: "PROV_", radarIntervalMs: 0 },
      jest.fn(),
    );
    expect(mockNative.startMonitor).toHaveBeenCalledWith({
      namePrefix: "PROV_",
      radarIntervalMs: 5000,
    });
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("removes listeners when native start fails", () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    mockNative.startMonitor.mockImplementation(() => {
      throw new Error("scan failed");
    });

    expect(() => ESPBleDiscoveryAdapter.startMonitor(SETTINGS, jest.fn())).not.toThrow();
    expect(mockRemove).toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("logs a listener error and still delivers the next event", () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const onEvent = jest
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("bad listener");
      });
    let foundHandler: (p: { name: string; serviceType: string; rssi?: number }) => void =
      () => undefined;
    let lostHandler: (p: { name: string; serviceType: string }) => void = () => undefined;
    mockAddListener.mockImplementation((event: string, handler: typeof foundHandler) => {
      if (event === "BleDiscoveryUpdate") foundHandler = handler;
      if (event === "BleDiscoveryLost") lostHandler = handler as typeof lostHandler;
      return { remove: mockRemove };
    });

    ESPBleDiscoveryAdapter.startMonitor(SETTINGS, onEvent);
    expect(() => foundHandler({ name: "PROV_A", serviceType: "ble", rssi: -40 })).not.toThrow();
    lostHandler({ name: "PROV_A", serviceType: "ble" });

    expect(onEvent).toHaveBeenCalledTimes(2);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
