/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

package com.app.ble

/** Settings of BLE discovery that can come from app config. No Android imports. */
object BleDiscoverySettings {
    /** Matches the `BLE_RADAR_INTERVAL_MS` default in app config. */
    const val DEFAULT_RADAR_INTERVAL_MS = 5_000L

    /** A whole number greater than 0 is kept; anything else uses the default. */
    fun radarIntervalMs(requestedMs: Double?): Long =
        requestedMs?.takeIf { it > 0.0 && it % 1.0 == 0.0 }?.toLong() ?: DEFAULT_RADAR_INTERVAL_MS
}
