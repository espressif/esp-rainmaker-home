/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

package com.app.ble

/**
 * Decides which advertised names are Found and which are Lost.
 *
 * A name is Found on its first sighting and Lost at the end of a whole pass
 * in which it was not seen. A connected name does not advertise, so it is
 * never Lost while connected.
 *
 * No Android imports and no clock: the caller reports adverts and pass ends.
 * Not thread-safe; the caller serializes access.
 */
class BleRadar(
    /** Changing it keeps every set; names that no longer match are Lost at the next pass end. */
    var namePrefix: String,
) {
    private val found = linkedSetOf<String>()
    private val seenThisPass = hashSetOf<String>()
    private val connected = hashSetOf<String>()

    /** Returns true when [name] is a first sighting to report as Found. */
    fun onAdvertisement(name: String): Boolean {
        if (!name.startsWith(namePrefix)) return false
        seenThisPass.add(name)
        return found.add(name)
    }

    /** Returns the names to report as Lost. */
    fun onPassEnd(): List<String> {
        val lost = found.filter { it !in seenThisPass && it !in connected }
        found.removeAll(lost.toSet())
        seenThisPass.clear()
        return lost
    }

    /** Starts a pass over without judging the one it replaces. */
    fun restartPass() {
        seenThisPass.clear()
    }

    /**
     * Returns true when [name] was not found yet and is to be reported as Found:
     * a session can open for a name that was never seen advertising.
     */
    fun onConnected(name: String): Boolean {
        connected.add(name)
        return found.add(name)
    }

    /** The caller follows this with [restartPass] so the name gets a whole pass to advertise. */
    fun onDisconnected(name: String) {
        connected.remove(name)
    }

    /** Returns every found name, to report as Lost. */
    fun onBluetoothOff(): List<String> {
        val lost = found.toList()
        reset()
        return lost
    }

    fun reset() {
        found.clear()
        seenThisPass.clear()
        connected.clear()
    }
}
