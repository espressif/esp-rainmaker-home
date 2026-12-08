/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { Linking } from "react-native";
import * as WebBrowser from "expo-web-browser";

import { openUrl } from "../common";

jest.mock("expo-web-browser", () => ({
  openBrowserAsync: jest.fn(),
}));

// `common.ts` reads region config through the constants module at import time,
// which only exists in a built app; the same mock the other suites use.
jest.mock("@shared/utils/constants", () => ({
  USER_PERMISSION: "user",
  POLLING: { MAX_ATTEMPTS: 3, INTERVAL_MS: 10, DEFAULT_LABEL: "poll", ENABLE_LOGGING: false },
}));

const URL = "https://rainmaker.espressif.com/zh/privacy-policy?region=china";
const openBrowserAsync = WebBrowser.openBrowserAsync as jest.Mock;

describe("openUrl", () => {
  let openURL: jest.SpyInstance;
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    openBrowserAsync.mockReset();
    openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    openURL.mockRestore();
    consoleError.mockRestore();
  });

  it("opens the URL in the in-app browser", async () => {
    openBrowserAsync.mockResolvedValue({ type: "opened" });

    await openUrl(URL);

    expect(openBrowserAsync).toHaveBeenCalledWith(URL);
    expect(openURL).not.toHaveBeenCalled();
  });

  it("falls back to the system browser when the in-app browser rejects", async () => {
    // Minified release builds hit this when the native options record fails to convert.
    openBrowserAsync.mockRejectedValue(
      new Error("Call to function 'ExpoWebBrowser.openBrowserAsync' has been rejected."),
    );

    await openUrl(URL);

    expect(openURL).toHaveBeenCalledWith(URL);
  });

  it("never throws, even when both browsers fail", async () => {
    openBrowserAsync.mockRejectedValue(new Error("in-app browser failed"));
    openURL.mockRejectedValue(new Error("no browser installed"));

    await expect(openUrl(URL)).resolves.toBeUndefined();
    expect(consoleError).toHaveBeenCalledTimes(2);
  });
});
