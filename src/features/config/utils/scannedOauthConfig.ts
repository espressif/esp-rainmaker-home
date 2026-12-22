/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/** Required fields of a scanned `oauthConfig` block. */
const SCANNED_OAUTH_REQUIRED_FIELDS = [
  "authorizeUrl",
  "tokenUrl",
  "revokeUrl",
  "clientId",
] as const;

/**
 * Keeps only the known fields of a scanned `oauthConfig` block. Returns
 * undefined for a missing, null or incomplete block, so the rest of the
 * config still validates.
 * @param raw - The scanned `oauthConfig` value
 * @returns The block's known fields, or undefined
 */
export function normalizeScannedOauthConfig(
  raw: unknown
): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const block = raw as Record<string, unknown>;
  const complete = SCANNED_OAUTH_REQUIRED_FIELDS.every(
    (field) => typeof block[field] === "string" && block[field] !== ""
  );
  if (!complete) return undefined;
  return {
    authorizeUrl: block.authorizeUrl,
    tokenUrl: block.tokenUrl,
    revokeUrl: block.revokeUrl,
    clientId: block.clientId,
    ...(block.resource ? { resource: block.resource } : {}),
  };
}
