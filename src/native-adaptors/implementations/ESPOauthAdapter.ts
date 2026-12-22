/*
 * SPDX-FileCopyrightText: 2025 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { Platform } from "react-native";
import { PLATFORM_ANDROID } from "@shared/utils/constants";
import ESPOauthModule from "../interfaces/ESPOauthInterface";

/**
 * Whether the browser can be closed without the native module returning a
 * result. The Android browser tab returns none; the iOS sheet returns the
 * redirect or a cancel.
 */
const BROWSER_CLOSE_HAS_NO_RESULT = Platform.OS === PLATFORM_ANDROID;

/** The URL the browser was sent back to at the end of an auth session. */
export interface OAuthSessionResult {
  returnUrl: string;
}

/** PKCE code verifier and its base64url SHA-256 challenge. */
export interface OAuthPkcePair {
  codeVerifier: string;
  codeChallenge: string;
}

/**
 * ESPOauthAdapter provides OAuth authentication functionality for React Native applications.
 * This adapter handles the complete OAuth flow using native Android code including:
 * - Opening OAuth authorization URLs in the native browser
 * - Handling deep link redirects directly on the Android side
 * - Extracting authorization codes from redirect URLs
 * - Promise-based API for easy integration
 * - No dependency on React Native's Linking API
 */
export class ESPOauthAdapter {
  /** True while `getOauthCode` or `openAuthSession` waits for the browser redirect. */
  private waitingForBrowser = false;

  /** Ends a pending `openAuthSession` with null. */
  private endAuthSession: (() => void) | null = null;

  /**
   * Whether a browser that can be closed without a result is open and no
   * redirect has come back yet. Always false on iOS.
   * @returns True while `getOauthCode` or `openAuthSession` waits on Android.
   */
  isWaitingForBrowser(): boolean {
    return BROWSER_CLOSE_HAS_NO_RESULT && this.waitingForBrowser;
  }

  /**
   * Clears the wait for a request that was given up. A pending
   * `openAuthSession` returns null; the native module keeps only the newest
   * request, so an old `getOauthCode` promise may never settle.
   */
  stopWaitingForBrowser(): void {
    this.waitingForBrowser = false;
    this.endAuthSession?.();
    this.endAuthSession = null;
  }

  /**
   * Opens the authorization URL and returns the full redirect URL, for callers
   * that read the code, state and error from it themselves.
   * @param authorizeUrl The authorization URL to open
   * @param redirectUri The redirect URI registered for the request
   * @returns The redirect URL as `returnUrl`, or null when the person closes
   *   the page or `stopWaitingForBrowser` is called
   */
  async openAuthSession(
    authorizeUrl: string,
    redirectUri: string
  ): Promise<OAuthSessionResult | null> {
    this.waitingForBrowser = true;
    const stopped = new Promise<null>((resolve) => {
      this.endAuthSession = () => resolve(null);
    });
    try {
      const returnUrl = await Promise.race([
        ESPOauthModule.openAuthSession(authorizeUrl, redirectUri),
        stopped,
      ]);
      return returnUrl ? { returnUrl } : null;
    } finally {
      this.waitingForBrowser = false;
      this.endAuthSession = null;
    }
  }

  /**
   * Makes a PKCE pair: a random verifier and its SHA-256 challenge, both
   * base64url. Uses the `crypto` polyfill (`src/polyfills/init.ts`).
   * @returns The verifier and challenge
   */
  async generatePkcePair(): Promise<OAuthPkcePair> {
    const codeVerifier = toBase64Url(secureRandomBytes(32));
    const codeChallenge = base64ToBase64Url(
      crypto.createHash("sha256").update(codeVerifier).digest("base64")
    );
    return { codeVerifier, codeChallenge };
  }

  /**
   * Makes a random base64url value for the OAuth `state` parameter.
   * @returns The state value
   */
  async generateState(): Promise<string> {
    return toBase64Url(secureRandomBytes(16));
  }

  /**
   * Initiates the OAuth authorization flow.
   *
   * This method opens the OAuth authorization URL in the default browser
   * and waits for the deep link redirect to be handled by the native Android code.
   * The authorization code is extracted and returned directly.
   * @param requestURL The OAuth authorization URL to open
   * @returns Promise that resolves with the authorization code
   * @throws Error if the OAuth flow fails or times out
   */
  async getOauthCode(requestURL: string): Promise<string> {
    this.waitingForBrowser = true;
    try {
      // Call the native module which handles everything:
      // 1. Opens the URL in browser
      // 2. Waits for deep link redirect
      // 3. Extracts auth code from redirect
      // 4. Returns the auth code or throws error
      return await ESPOauthModule.getOauthCode(requestURL);
    } catch (error) {
      console.error("OAuth flow failed:", error);

      // Re-throw with more context if needed
      if (error instanceof Error) {
        throw error;
      } else {
        throw new Error(`OAuth flow failed: ${String(error)}`);
      }
    } finally {
      this.waitingForBrowser = false;
    }
  }
}

/** CSPRNG-backed random bytes from the Web Crypto polyfill. */
function secureRandomBytes(n: number): Uint8Array {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return bytes;
}

/** Base64url text, without padding, for the given bytes. */
function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const base64 =
    typeof btoa === "function"
      ? btoa(binary)
      : Buffer.from(binary, "binary").toString("base64");
  return base64ToBase64Url(base64);
}

/** Standard base64 to base64url: `+` to `-`, `/` to `_`, padding removed. */
function base64ToBase64Url(base64: string): string {
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Export a singleton instance for convenience
export const espOauthAdapter = new ESPOauthAdapter();
