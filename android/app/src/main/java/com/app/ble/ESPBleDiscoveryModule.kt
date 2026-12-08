/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

package com.app.ble

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
import com.app.utils.ESPPermissionUtils
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.WritableMap
import com.facebook.react.common.LifecycleState
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager

/**
 * BLE discovery by name prefix, evaluated as a radar pass.
 *
 * Wires scan results, the pass timer, the app lifecycle, the Bluetooth state
 * and the control module to [BleRadar], which alone decides Found and Lost.
 *
 * Uses platform [android.bluetooth.le.BluetoothLeScanner] directly — not
 * [com.app.provisioning.ESPProvModule].
 *
 * Every entry point is synchronized on this module; callers arrive on the
 * native modules thread, the main thread and the control module's threads.
 */
class ESPBleDiscoveryModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), ReactPackage, LifecycleEventListener {

    companion object {
        private const val TAG = "ESPBleDiscovery"
        // Below the 300 s platform scan timeout seen on Samsung; AOSP uses 30 min.
        private const val SCAN_REFRESH_MS = 240_000L
        private const val SERVICE_TYPE = "ble"
        private const val EVENT_UPDATE = "BleDiscoveryUpdate"
        private const val EVENT_LOST = "BleDiscoveryLost"

        @Volatile
        private var shared: ESPBleDiscoveryModule? = null

        /** The control module is about to scan and connect. */
        fun pauseForControlConnect() {
            shared?.pause()
        }

        /** The control module's connect succeeded or failed. */
        fun resumeAfterControlConnect() {
            shared?.resume()
        }

        /** The control module opened a session with the device advertising [name]. */
        fun onConnected(name: String) {
            shared?.markConnected(name)
        }

        /** The control module's session with [name] ended, for any reason. */
        fun onDisconnected(name: String) {
            shared?.markDisconnected(name)
        }
    }

    private val mainHandler = Handler(Looper.getMainLooper())

    /** Null when not monitoring. */
    private var radar: BleRadar? = null
    private var radarIntervalMs = BleDiscoverySettings.DEFAULT_RADAR_INTERVAL_MS
    private var isPaused = false
    private var isScanning = false
    private var scanStartedAtMs = 0L
    private var missingPermissionLogged = false

    /** The pending pass end; a timer that is no longer this one must do nothing. */
    private var passTimer: Runnable? = null

    private val scanCallback = object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult?) {
            val name = result?.scanRecord?.deviceName ?: return
            onAdvertisement(name, result.rssi)
        }

        override fun onScanFailed(errorCode: Int) {
            Log.w(TAG, "BLE scan failed errorCode=$errorCode")
            onScanFailed()
        }
    }

    @Volatile
    private var btStateReceiverRegistered = false

    /** The platform drops the scan without a callback when Bluetooth turns off. */
    private val btStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != BluetoothAdapter.ACTION_STATE_CHANGED || !btStateReceiverRegistered) {
                return
            }
            when (intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR)) {
                BluetoothAdapter.STATE_OFF -> onBluetoothOff()
                BluetoothAdapter.STATE_ON -> onBluetoothOn()
            }
        }
    }

    override fun getName(): String = "ESPBleDiscoveryModule"

    override fun initialize() {
        super.initialize()
        reactContext.addLifecycleEventListener(this)
        try {
            ContextCompat.registerReceiver(
                reactContext,
                btStateReceiver,
                IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED),
                // Sent by the Bluetooth process; NOT_EXPORTED would block it below API 33.
                ContextCompat.RECEIVER_EXPORTED,
            )
            btStateReceiverRegistered = true
        } catch (e: Exception) {
            Log.w(TAG, "Bluetooth state receiver register failed: ${e.message}")
        }
    }

    override fun invalidate() {
        if (shared === this) shared = null
        btStateReceiverRegistered = false
        try {
            reactContext.unregisterReceiver(btStateReceiver)
        } catch (e: IllegalArgumentException) {
            Log.w(TAG, "Bluetooth state receiver unregister failed: ${e.message}")
        }
        reactContext.removeLifecycleEventListener(this)
        stopMonitor()
        super.invalidate()
    }

    init {
        shared = this
    }

    override fun createViewManagers(
        reactContext: ReactApplicationContext,
    ): MutableList<ViewManager<*, *>> = mutableListOf()

    override fun createNativeModules(
        reactContext: ReactApplicationContext,
    ): MutableList<com.facebook.react.bridge.NativeModule> = listOf(this).toMutableList()

    /**
     * @param settings `{ namePrefix: string, radarIntervalMs?: number }`.
     * Calling it while monitoring replaces the settings and restarts the pass.
     */
    @ReactMethod
    @Synchronized
    fun startMonitor(settings: ReadableMap) {
        val namePrefix = stringOrNull(settings, "namePrefix")
        if (namePrefix.isNullOrEmpty()) {
            Log.w(TAG, "startMonitor rejected: namePrefix is empty")
            return
        }
        radarIntervalMs = BleDiscoverySettings.radarIntervalMs(numberOrNull(settings, "radarIntervalMs"))
        val monitoring = radar
        if (monitoring == null) {
            radar = BleRadar(namePrefix)
        } else {
            monitoring.namePrefix = namePrefix
        }
        beginPass()
    }

    private fun stringOrNull(map: ReadableMap, key: String): String? =
        if (map.hasKey(key) && map.getType(key) == ReadableType.String) map.getString(key) else null

    private fun numberOrNull(map: ReadableMap, key: String): Double? =
        if (map.hasKey(key) && map.getType(key) == ReadableType.Number) map.getDouble(key) else null

    @ReactMethod
    @Synchronized
    fun stopMonitor() {
        endPass()
        radar?.reset()
        radar = null
    }

    @Synchronized
    private fun pause() {
        isPaused = true
        endPass()
    }

    @Synchronized
    private fun resume() {
        if (!isPaused) return
        isPaused = false
        beginPass()
    }

    @Synchronized
    private fun markConnected(name: String) {
        if (radar?.onConnected(name) == true) {
            emitFound(name, rssi = null)
        }
    }

    @Synchronized
    private fun markDisconnected(name: String) {
        val monitoring = radar ?: return
        monitoring.onDisconnected(name)
        beginPass()
    }

    @Synchronized
    override fun onHostResume() {
        beginPass()
    }

    @Synchronized
    override fun onHostPause() {
        endPass()
    }

    override fun onHostDestroy() = Unit

    @Synchronized
    private fun onBluetoothOff() {
        endPass()
        radar?.onBluetoothOff()?.forEach(::emitLost)
    }

    @Synchronized
    private fun onBluetoothOn() {
        // The platform dropped any earlier scan when Bluetooth turned off.
        isScanning = false
        beginPass()
    }

    @Synchronized
    private fun onAdvertisement(name: String, rssi: Int) {
        // A result that arrives after the scan stopped is dropped, as on iOS.
        if (!isScanning) return
        if (radar?.onAdvertisement(name) == true) {
            emitFound(name, rssi)
        }
    }

    /** The pass timer keeps running and starts the scan again at its next tick. */
    @Synchronized
    private fun onScanFailed() {
        isScanning = false
    }

    @Synchronized
    private fun onPassTimer(timer: Runnable) {
        if (passTimer !== timer) return
        if (isScanning) {
            radar?.onPassEnd()?.forEach(::emitLost)
            refreshScanIfAged()
        } else if (startScan()) {
            // Nothing was looked for while the scan was down, so nothing is Lost.
            radar?.restartPass()
        }
        mainHandler.postDelayed(timer, radarIntervalMs)
    }

    /**
     * Starts a whole new pass, scanning if allowed; stops scanning if not.
     * A scan that cannot start is tried again at each pass timer tick.
     */
    private fun beginPass() {
        stopPassTimer()
        if (!canScan()) {
            stopScan()
            return
        }
        if (!isScanning) startScan()
        radar?.restartPass()
        startPassTimer()
    }

    /** Stops scanning without judging the pass in progress. */
    private fun endPass() {
        stopPassTimer()
        stopScan()
    }

    private fun startPassTimer() {
        val timer = object : Runnable {
            override fun run() = onPassTimer(this)
        }
        passTimer = timer
        mainHandler.postDelayed(timer, radarIntervalMs)
    }

    private fun stopPassTimer() {
        passTimer?.let { mainHandler.removeCallbacks(it) }
        passTimer = null
    }

    private fun canScan(): Boolean {
        if (radar == null || isPaused) return false
        if (reactContext.lifecycleState != LifecycleState.RESUMED) return false
        if (bluetoothAdapter()?.isEnabled != true) return false
        return hasBlePermission()
    }

    private fun hasBlePermission(): Boolean {
        val granted = ESPPermissionUtils.isBlePermissionGranted(reactContext)
        if (!granted && !missingPermissionLogged) {
            Log.w(TAG, "BLE permission missing; not scanning")
        }
        missingPermissionLogged = !granted
        return granted
    }

    @SuppressLint("MissingPermission")
    private fun startScan(): Boolean {
        val scanner = bluetoothAdapter()?.bluetoothLeScanner ?: return false
        val settings = ScanSettings.Builder()
            // One missed pass means Lost, so listen continuously.
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build()
        try {
            scanner.startScan(null, settings, scanCallback)
        } catch (e: SecurityException) {
            Log.w(TAG, "BLE scan start refused: ${e.message}")
            return false
        }
        scanStartedAtMs = System.currentTimeMillis()
        isScanning = true
        return true
    }

    @SuppressLint("MissingPermission")
    private fun stopScan() {
        if (!isScanning) return
        isScanning = false
        try {
            bluetoothAdapter()?.bluetoothLeScanner?.stopScan(scanCallback)
        } catch (e: SecurityException) {
            Log.w(TAG, "BLE scan stop refused: ${e.message}")
        }
    }

    /**
     * Restarts an aged scan; the platform downgrades long unfiltered scans without a callback.
     * Runs between two passes and leaves the radar and the pass timer alone.
     */
    private fun refreshScanIfAged() {
        if (!isScanning) return
        if (System.currentTimeMillis() - scanStartedAtMs < SCAN_REFRESH_MS) return
        stopScan()
        startScan()
    }

    private fun bluetoothAdapter(): BluetoothAdapter? {
        val manager = reactContext.getSystemService(Context.BLUETOOTH_SERVICE)
            as? BluetoothManager
        return manager?.adapter
    }

    private fun emitFound(name: String, rssi: Int?) {
        val body = Arguments.createMap().apply {
            putString("name", name)
            putString("serviceType", SERVICE_TYPE)
            rssi?.let { putInt("rssi", it) }
        }
        sendEvent(EVENT_UPDATE, body)
    }

    private fun emitLost(name: String) {
        val body = Arguments.createMap().apply {
            putString("name", name)
            putString("serviceType", SERVICE_TYPE)
        }
        sendEvent(EVENT_LOST, body)
    }

    private fun sendEvent(eventName: String, params: WritableMap) {
        if (!reactContext.hasActiveReactInstance()) return
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }
}
