/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

import { rejectWebUnsupported } from "@native-adaptors/utils/webPlatform";
import {
  OAUTH_CALLBACK_MESSAGE_TYPE,
  OAUTH_POPUP_BLOCKED_ERROR,
  OAUTH_POPUP_CLOSED_CHECK_MS,
  OAUTH_POPUP_TIMEOUT_ERROR,
  OAUTH_POPUP_TIMEOUT_MS,
} from "@shared/utils/constants";

/** The URL the browser was sent back to at the end of an auth session. */
export interface OAuthSessionResult {
  returnUrl: string;
}

/** PKCE code verifier and its base64url SHA-256 challenge. */
export interface OAuthPkcePair {
  codeVerifier: string;
  codeChallenge: string;
}

/** Window name of the sign-in popup, so a second sign-in reuses it. */
const POPUP_NAME = "esp_oauth_sign_in";
const POPUP_WIDTH = 480;
const POPUP_HEIGHT = 720;

/**
 * OAuth adapter for the web build. Opens the sign-in page in a popup and gets
 * the redirect URL from the callback page, which posts it to this window.
 */
export class ESPOauthAdapter {
  /** Ends a pending `openAuthSession` with null. */
  private endAuthSession: (() => void) | null = null;

  /**
   * Always false: the adapter sees the popup close by itself.
   * @returns False
   */
  isWaitingForBrowser(): boolean {
    return false;
  }

  /** Closes the popup of a pending `openAuthSession`, which returns null. */
  stopWaitingForBrowser(): void {
    this.endAuthSession?.();
  }

  /**
   * Not available on web.
   * @param _requestURL Unused
   * @returns Never; always rejects
   */
  async getOauthCode(_requestURL: string): Promise<string> {
    return rejectWebUnsupported("native OAuth");
  }

  /**
   * Opens the authorization URL in a popup and returns the URL of the
   * callback page it is sent back to.
   * @param authorizeUrl The authorization URL to open
   * @param redirectUri The redirect URI registered for the request
   * @returns The callback page URL as `returnUrl`, or null when the person
   *   closes the popup or `stopWaitingForBrowser` is called
   * @throws When the browser blocks the popup, or after
   *   `OAUTH_POPUP_TIMEOUT_MS` without a result
   */
  async openAuthSession(
    authorizeUrl: string,
    redirectUri: string
  ): Promise<OAuthSessionResult | null> {
    this.endAuthSession?.();
    const popup = window.open(authorizeUrl, POPUP_NAME, popupFeatures());
    if (!popup) {
      throw new Error(OAUTH_POPUP_BLOCKED_ERROR);
    }
    const redirectOrigin = new URL(redirectUri).origin;
    const redirectPage = withoutQuery(redirectUri);

    return new Promise<OAuthSessionResult | null>((resolve, reject) => {
      let settled = false;
      let closedSeen = false;

      const finish = (result: OAuthSessionResult | null, error?: Error) => {
        if (settled) return;
        settled = true;
        window.removeEventListener("message", onMessage);
        clearInterval(closedCheck);
        clearTimeout(timeout);
        if (this.endAuthSession === endThisSession) {
          this.endAuthSession = null;
        }
        if (!popup.closed) popup.close();
        if (error) reject(error);
        else resolve(result);
      };

      const onMessage = (event: MessageEvent) => {
        if (event.source !== popup || event.origin !== redirectOrigin) return;
        const data = event.data as { type?: unknown; url?: unknown } | null;
        if (data?.type !== OAUTH_CALLBACK_MESSAGE_TYPE) return;
        if (typeof data.url !== "string") return;
        if (withoutQuery(data.url) !== redirectPage) return;
        finish({ returnUrl: data.url });
      };

      // A closed popup ends the session with null on the check after the one
      // that saw it closed.
      const closedCheck = setInterval(() => {
        if (!popup.closed) return;
        if (closedSeen) finish(null);
        closedSeen = true;
      }, OAUTH_POPUP_CLOSED_CHECK_MS);

      const timeout = setTimeout(
        () => finish(null, new Error(OAUTH_POPUP_TIMEOUT_ERROR)),
        OAUTH_POPUP_TIMEOUT_MS
      );

      const endThisSession = () => finish(null);
      this.endAuthSession = endThisSession;
      window.addEventListener("message", onMessage);
    });
  }

  /**
   * Makes a PKCE pair: a random verifier and its SHA-256 challenge, both
   * base64url. Hashes synchronously with the `crypto` polyfill
   * (`src/polyfills/init.ts`), so `openAuthSession` still runs within the
   * click that Safari's popup blocker requires.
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
}

/** Popup size and position, centred on the current window. */
function popupFeatures(): string {
  const left = window.screenX + (window.outerWidth - POPUP_WIDTH) / 2;
  const top = window.screenY + (window.outerHeight - POPUP_HEIGHT) / 2;
  return [
    "popup",
    `width=${POPUP_WIDTH}`,
    `height=${POPUP_HEIGHT}`,
    `left=${Math.max(0, Math.round(left))}`,
    `top=${Math.max(0, Math.round(top))}`,
  ].join(",");
}

/** The URL without its query and fragment. */
function withoutQuery(url: string): string {
  return url.split(/[?#]/)[0];
}

/** Random bytes from Web Crypto. */
function secureRandomBytes(n: number): Uint8Array {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return bytes;
}

/** Base64url text, without padding, for the given bytes. */
function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return base64ToBase64Url(btoa(binary));
}

/** Base64url text, without padding, for the given base64 text. */
function base64ToBase64Url(base64: string): string {
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const espOauthAdapter = new ESPOauthAdapter();
