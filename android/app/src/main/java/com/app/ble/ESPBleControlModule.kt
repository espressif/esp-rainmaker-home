/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

package com.app.ble

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanResult
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import com.espressif.provisioning.DeviceConnectionEvent
import com.espressif.provisioning.ESPConstants
import com.espressif.provisioning.ESPDevice
import com.espressif.provisioning.ESPProvisionManager
import com.espressif.provisioning.listeners.BleScanListener
import com.espressif.provisioning.listeners.ResponseListener
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableNativeMap
import com.facebook.react.uimanager.ViewManager
import org.greenrobot.eventbus.EventBus
import org.greenrobot.eventbus.Subscribe
import org.greenrobot.eventbus.ThreadMode

/**
 * BLE control session for a provisioned node. Scans by BLE name, opens a GATT link
 * with Security 2, and sends protocomm data to handler endpoints.
 *
 * All state is touched on the native modules thread: ReactMethod calls run there,
 * and every library or EventBus callback is posted there with [onNativeQueue].
 *
 * Uses ESPProvision connect/session APIs — separate from [com.app.provisioning.ESPProvModule]
 * device maps, but shares the library singleton for BLE transport.
 */
class ESPBleControlModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), ReactPackage {

    companion object {
        private const val TAG = "ESPBleControl"
        private const val SET_PARAMS_ENDPOINT = "set_params"
        /** Time allowed for a whole connect: scan, GATT link and Security 2 session. */
        private const val CONNECT_TIMEOUT_MS = 15_000L
        /** Time allowed for one request to a node: a write, or one chunk of a read. */
        private const val REQUEST_TIMEOUT_MS = 10_000L
    }

    private class BleNodeSession(
        val nodeId: String,
        val advertisedBleName: String,
        val espDevice: ESPDevice,
    ) {
        /** Requests sent to the device whose callback has not come back yet. */
        var opsInFlight = 0
        /** Promise of the sendData / getData waiting for the device; rejected with ABORTED on close. */
        var pendingOpPromise: Promise? = null
        /** Set when the session is closed; callbacks that arrive later do nothing. */
        var aborted = false
    }

    private class PendingConnect(
        val nodeId: String,
        val advertisedBleName: String,
        val promise: Promise,
    ) {
        /** Set once the scan finds the peripheral; null while still scanning. */
        var espDevice: ESPDevice? = null
        /** Ends the connect with CONNECT_TIMEOUT when it is still pending. */
        var timeout: Runnable? = null
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val sessionsByNodeId = HashMap<String, BleNodeSession>()
    /** Set synchronously by `connect`, so a second connect is refused from the first call on. */
    private var pendingConnect: PendingConnect? = null
    private val provisionManager by lazy {
        ESPProvisionManager.getInstance(reactContext.applicationContext)
    }

    @Volatile
    private var aclReceiverRegistered = false

    /** Evicts a dead session on the platform ACL disconnect, not on its next use. */
    private val aclDisconnectReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != BluetoothDevice.ACTION_ACL_DISCONNECTED || !aclReceiverRegistered) {
                return
            }
            val device = IntentCompat.getParcelableExtra(
                intent,
                BluetoothDevice.EXTRA_DEVICE,
                BluetoothDevice::class.java,
            ) ?: return
            onNativeQueue { onAclDisconnected(device.address) }
        }
    }

    override fun getName(): String = "ESPBleControlModule"

    override fun initialize() {
        super.initialize()
        try {
            ContextCompat.registerReceiver(
                reactContext,
                aclDisconnectReceiver,
                IntentFilter(BluetoothDevice.ACTION_ACL_DISCONNECTED),
                // Sent by the Bluetooth process; NOT_EXPORTED would block it below API 33.
                ContextCompat.RECEIVER_EXPORTED,
            )
            aclReceiverRegistered = true
        } catch (e: Exception) {
            Log.w(TAG, "ACL disconnect receiver register failed: ${e.message}")
        }
    }

    override fun invalidate() {
        aclReceiverRegistered = false
        try {
            reactContext.unregisterReceiver(aclDisconnectReceiver)
        } catch (e: IllegalArgumentException) {
            Log.w(TAG, "ACL disconnect receiver unregister failed: ${e.message}")
        }
        super.invalidate()
    }

    override fun createViewManagers(
        reactContext: ReactApplicationContext,
    ): MutableList<ViewManager<*, *>> = mutableListOf()

    override fun createNativeModules(
        reactContext: ReactApplicationContext,
    ): MutableList<com.facebook.react.bridge.NativeModule> = listOf(this).toMutableList()

    /** Runs [block] on the native modules thread, where this module's state is used. */
    private fun onNativeQueue(block: () -> Unit) {
        try {
            reactContext.runOnNativeModulesQueueThread { block() }
        } catch (e: Exception) {
            Log.w(TAG, "native queue post failed: ${e.message}")
        }
    }

    // MARK: - Bridge methods

    @ReactMethod
    fun isConnected(nodeId: String, promise: Promise) {
        val session = resolveSession(nodeId)
        if (session != null && !isLinkUp(session)) {
            evictSession(session.nodeId)
            promise.resolve(false)
            return
        }
        promise.resolve(session != null)
    }

    /** Returns false only when the platform reports the GATT link as not connected. */
    @SuppressLint("MissingPermission")
    private fun isLinkUp(session: BleNodeSession): Boolean {
        return try {
            val manager = reactContext.getSystemService(Context.BLUETOOTH_SERVICE)
                as? BluetoothManager
            val device: BluetoothDevice? = session.espDevice.bluetoothDevice
            if (manager == null || device == null) {
                Log.w(TAG, "isLinkUp: no BluetoothManager or device for ${session.nodeId}")
                return true
            }
            manager.getConnectionState(device, BluetoothProfile.GATT) ==
                BluetoothProfile.STATE_CONNECTED
        } catch (e: SecurityException) {
            Log.w(TAG, "isLinkUp: permission error for ${session.nodeId}: ${e.message}")
            true
        }
    }

    /**
     * Closes the node's session and aborts its pending work: a connect, write or
     * read for this node is rejected with ABORTED.
     */
    @ReactMethod
    fun disconnect(nodeId: String, promise: Promise) {
        val canonicalId = resolveSession(nodeId)?.nodeId ?: nodeId
        if (pendingConnect?.nodeId == canonicalId) {
            clearPendingConnect(
                rejectCode = "ABORTED",
                rejectMessage = "BLE control connect aborted",
            )
        }
        evictSession(canonicalId)
        promise.resolve(null)
    }

    /**
     * The module that owns the live provision GATT session.
     * On the new architecture, lookup by class is null unless the module is annotated,
     * so the instance recorded at init is used first.
     */
    private fun provisionModule(): com.app.provisioning.ESPProvModule? {
        com.app.provisioning.ESPProvModule.current?.let { return it }
        val byName = reactApplicationContext.getNativeModule(com.app.provisioning.ESPProvModule.NAME)
        if (byName is com.app.provisioning.ESPProvModule) {
            return byName
        }
        return reactApplicationContext.getNativeModule(com.app.provisioning.ESPProvModule::class.java)
    }

    /**
     * Takes the open provisioning GATT session for `deviceName` and stores it
     * for `nodeId`, so `getData` / `sendData` can run without a second connect.
     */
    @ReactMethod
    fun getSession(nodeId: String, deviceName: String, promise: Promise) {
        onNativeQueue {
            val trimmedName = deviceName.trim()
            if (trimmedName.isEmpty()) {
                promise.reject("INVALID_BLE_NAME", "BLE device name is required")
                return@onNativeQueue
            }
            val existing = sessionsByNodeId[nodeId]
            if (existing != null) {
                if (isLinkUp(existing)) {
                    promise.resolve(null)
                    return@onNativeQueue
                }
                evictSession(nodeId)
            }

            val prov = provisionModule()
            if (prov == null) {
                Log.e(TAG, "getSession: ESPProvModule unavailable for $trimmedName")
                promise.reject(
                    "DEVICE_NOT_FOUND",
                    "Provisioning module is unavailable",
                )
                return@onNativeQueue
            }
            val espDevice = prov.releaseBleSessionForControl(trimmedName)
            if (espDevice == null) {
                promise.reject(
                    "DEVICE_NOT_FOUND",
                    "No established provisioning session for $trimmedName",
                )
                return@onNativeQueue
            }

            sessionsByNodeId[nodeId] = BleNodeSession(
                nodeId = nodeId,
                advertisedBleName = trimmedName,
                espDevice = espDevice,
            )
            ESPBleDiscoveryModule.onConnected(trimmedName)
            promise.resolve(null)
        }
    }

    /**
     * Scans for the node by BLE name and establishes a Security 2 session.
     *
     * @param nodeId Unique identifier of the node.
     * @param advertisedBleName BLE advertised name of the node.
     * @param pop Proof of possession for the session.
     * @param username Security 2 username, from the JS adaptor. Required.
     * @param promise Promise to resolve with connection status or reject on failure.
     */
    @ReactMethod
    fun connect(
        nodeId: String,
        advertisedBleName: String,
        pop: String?,
        username: String?,
        promise: Promise,
    ) {
        val existing = sessionsByNodeId[nodeId]
        if (existing != null) {
            if (isLinkUp(existing)) {
                promise.resolve(WritableNativeMap().apply { putString("status", "success") })
                return
            }
            evictSession(nodeId)
        }

        if (pendingConnect != null) {
            promise.reject("CONNECT_IN_PROGRESS", "Another BLE control connect is in progress")
            return
        }

        val trimmedBleName = advertisedBleName.trim()
        if (trimmedBleName.isEmpty()) {
            promise.reject("INVALID_BLE_NAME", "BLE device name is required")
            return
        }

        val resolvedUsername = username?.trim().orEmpty()
        if (resolvedUsername.isEmpty()) {
            promise.reject("INVALID_DATA", "BLE control username is required")
            return
        }

        startConnect(nodeId, trimmedBleName, pop?.trim().orEmpty(), resolvedUsername, promise)
    }

    /**
     * Sends params to the node.
     *
     * @param payload The params as JSON text, sent as it is.
     * @param options Reserved; nothing is read from it yet.
     * @param promise Resolves when the device has taken the write. The reply
     *   is not inspected.
     */
    @ReactMethod
    fun sendData(nodeId: String, payload: String, options: ReadableMap?, promise: Promise) {
        val session = usableSession(nodeId, promise) ?: return
        sendWithSession(
            session,
            SET_PARAMS_ENDPOINT,
            payload.toByteArray(Charsets.UTF_8),
            promise,
        ) {
            session.pendingOpPromise = null
            promise.resolve(null)
        }
    }

    /**
     * Reads a whole document from the node, asking for it piece by piece.
     *
     * @param payload `{ type }`, where type is `params` or `config`.
     * @param options `{ signed }`; when true the device returns the signed
     *   form, used to report the node to the cloud. Absent means false.
     * @param promise Resolves with the document's JSON text exactly as the
     *   device sent it, `""` when the device has none.
     */
    @ReactMethod
    fun getData(nodeId: String, payload: ReadableMap, options: ReadableMap?, promise: Promise) {
        val dataType = if (payload.hasKey("type")) payload.getString("type").orEmpty() else ""
        val signed = options != null && options.hasKey("signed") && options.getBoolean("signed")
        val type = BleControlDataType.fromName(dataType)
        if (type == null) {
            promise.reject("INVALID_DATA", "Unknown BLE control data type: $dataType")
            return
        }
        val session = usableSession(nodeId, promise) ?: return
        val timestampSeconds = if (signed) System.currentTimeMillis() / 1000 else null
        readNextChunk(session, type, BleControlDocumentReader(type, timestampSeconds), promise)
    }

    // MARK: - Connect

    @SuppressLint("MissingPermission")
    private fun startConnect(
        nodeId: String,
        bleName: String,
        pop: String,
        username: String,
        promise: Promise,
    ) {
        val pending = PendingConnect(nodeId = nodeId, advertisedBleName = bleName, promise = promise)
        pendingConnect = pending

        ESPBleDiscoveryModule.pauseForControlConnect()

        val timeout = Runnable {
            onNativeQueue {
                if (pendingConnect === pending) {
                    clearPendingConnect(
                        rejectCode = "CONNECT_TIMEOUT",
                        rejectMessage = "BLE control connect timed out",
                    )
                }
            }
        }
        pending.timeout = timeout
        mainHandler.postDelayed(timeout, CONNECT_TIMEOUT_MS)

        provisionManager.searchBleEspDevices(bleName, object : BleScanListener {
            override fun scanStartFailed() {
                onNativeQueue {
                    if (pendingConnect !== pending) return@onNativeQueue
                    clearPendingConnect(
                        rejectCode = "SCAN_FAILED",
                        rejectMessage = "BLE scan could not be started",
                    )
                }
            }

            override fun onFailure(e: Exception?) {
                Log.w(TAG, "BLE scan failed for $bleName: ${e?.message}")
                onNativeQueue {
                    if (pendingConnect !== pending || pending.espDevice != null) return@onNativeQueue
                    clearPendingConnect(
                        rejectCode = "SCAN_FAILED",
                        rejectMessage = "BLE scan failed: ${e?.message}",
                    )
                }
            }

            override fun onPeripheralFound(device: BluetoothDevice?, scanResult: ScanResult?) {
                onNativeQueue {
                    if (device == null || scanResult == null) return@onNativeQueue
                    if (pendingConnect !== pending || pending.espDevice != null) return@onNativeQueue

                    val scannedName = scanResult.scanRecord?.deviceName ?: return@onNativeQueue
                    val serviceUuid =
                        scanResult.scanRecord?.serviceUuids?.firstOrNull()?.toString()
                            ?: return@onNativeQueue
                    if (scannedName != bleName) return@onNativeQueue

                    provisionManager.stopBleScan()

                    val espDevice = ESPDevice(
                        reactContext,
                        ESPConstants.TransportType.TRANSPORT_BLE,
                        // BLE control is always Security 2.
                        ESPConstants.SecurityType.SECURITY_2,
                    )
                    espDevice.bluetoothDevice = device
                    espDevice.deviceName = bleName
                    espDevice.primaryServiceUuid = serviceUuid
                    if (pop.isNotEmpty()) {
                        espDevice.setProofOfPossession(pop)
                    }
                    espDevice.userName = username

                    pending.espDevice = espDevice
                    openLink(espDevice)
                }
            }

            override fun scanCompleted() {
                onNativeQueue {
                    if (pendingConnect !== pending || pending.espDevice != null) return@onNativeQueue
                    clearPendingConnect(
                        rejectCode = "DEVICE_NOT_FOUND",
                        rejectMessage = "BLE device not found: $bleName",
                    )
                }
            }
        })
    }

    @SuppressLint("MissingPermission")
    private fun openLink(espDevice: ESPDevice) {
        registerEventBus()
        espDevice.connectBLEDevice(
            espDevice.bluetoothDevice,
            espDevice.primaryServiceUuid,
        )
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onDeviceConnectionEvent(event: DeviceConnectionEvent) {
        onNativeQueue { handleDeviceConnectionEvent(event) }
    }

    private fun handleDeviceConnectionEvent(event: DeviceConnectionEvent) {
        val pending = pendingConnect ?: return
        val espDevice = pending.espDevice ?: return

        when (event.eventType) {
            ESPConstants.EVENT_DEVICE_CONNECTED -> {
                espDevice.initSession(object : ResponseListener {
                    override fun onSuccess(returnData: ByteArray?) {
                        onNativeQueue {
                            if (pendingConnect !== pending) {
                                // The connect was aborted or timed out; do not store a session.
                                try {
                                    espDevice.disconnectDevice()
                                } catch (e: Exception) {
                                    Log.w(TAG, "late connect success disconnect: ${e.message}")
                                }
                                return@onNativeQueue
                            }
                            sessionsByNodeId[pending.nodeId] = BleNodeSession(
                                nodeId = pending.nodeId,
                                advertisedBleName = pending.advertisedBleName,
                                espDevice = espDevice,
                            )
                            ESPBleDiscoveryModule.onConnected(pending.advertisedBleName)
                            val promise = pending.promise
                            clearPendingConnect()
                            promise.resolve(
                                WritableNativeMap().apply { putString("status", "success") },
                            )
                        }
                    }

                    override fun onFailure(e: Exception?) {
                        onNativeQueue {
                            if (pendingConnect !== pending) return@onNativeQueue
                            clearPendingConnect(
                                rejectCode = "SESSION_INIT_FAILED",
                                rejectMessage = e?.message ?: "Failed to initialize BLE session",
                            )
                        }
                    }
                })
            }

            ESPConstants.EVENT_DEVICE_DISCONNECTED,
            ESPConstants.EVENT_DEVICE_CONNECTION_FAILED,
            -> {
                clearPendingConnect(
                    rejectCode = "CONNECT_FAILED",
                    rejectMessage = "BLE control connect failed",
                )
            }
        }
    }

    /**
     * Ends the pending connect. With a reject code the promise is rejected and
     * a half-open link is closed; without one the connect succeeded.
     */
    private fun clearPendingConnect(
        rejectCode: String? = null,
        rejectMessage: String? = null,
    ) {
        val pending = pendingConnect
        pendingConnect = null
        pending?.timeout?.let { mainHandler.removeCallbacks(it) }
        unregisterEventBus()

        if (pending != null && rejectCode != null) {
            if (pending.espDevice == null) {
                try {
                    provisionManager.stopBleScan()
                } catch (e: Exception) {
                    Log.w(TAG, "stopBleScan error for ${pending.nodeId}: ${e.message}")
                }
            }
            // The node is not in sessionsByNodeId yet, so close the GATT link here.
            pending.espDevice?.let { device ->
                try {
                    device.disconnectDevice()
                } catch (e: Exception) {
                    Log.w(
                        TAG,
                        "pending connect disconnect error for ${pending.nodeId}: ${e.message}",
                    )
                }
            }
            pending.promise.reject(rejectCode, rejectMessage)
        }
        ESPBleDiscoveryModule.resumeAfterControlConnect()
    }

    // MARK: - Send and read

    /** Map key may be a RainMaker node id or the session's advertised BLE name. */
    private fun resolveSession(sessionKey: String): BleNodeSession? {
        sessionsByNodeId[sessionKey]?.let { return it }
        val trimmed = sessionKey.trim()
        if (trimmed.isEmpty()) return null
        return sessionsByNodeId.values.firstOrNull { it.advertisedBleName == trimmed }
    }

    /** Rejects the promise and returns null when the node has no usable session. */
    private fun usableSession(sessionKey: String, promise: Promise): BleNodeSession? {
        val session = resolveSession(sessionKey)
        if (session == null) {
            promise.reject("DEVICE_NOT_FOUND", "No BLE control session for $sessionKey")
            return null
        }
        if (!isLinkUp(session)) {
            evictSession(session.nodeId)
            promise.reject("SEND_FAILED", "BLE link is down for $sessionKey")
            return null
        }
        return session
    }

    private fun readNextChunk(
        session: BleNodeSession,
        type: BleControlDataType,
        reader: BleControlDocumentReader,
        promise: Promise,
    ) {
        sendWithSession(session, type.endpoint, reader.nextRequest(), promise) { reply ->
            val text = try {
                reader.accept(reply)
            } catch (e: BleControlReadException) {
                session.pendingOpPromise = null
                promise.reject("READ_FAILED", e.message)
                return@sendWithSession
            }
            if (text != null) {
                session.pendingOpPromise = null
                promise.resolve(text)
            } else {
                readNextChunk(session, type, reader, promise)
            }
        }
    }

    /**
     * Sends `data` and gives the reply bytes to `onReply`. The request has a time
     * limit; a failure or timeout closes the session and rejects `promise` with SEND_FAILED.
     */
    private fun sendWithSession(
        session: BleNodeSession,
        endpoint: String,
        data: ByteArray,
        promise: Promise,
        onReply: (ByteArray) -> Unit,
    ) {
        session.pendingOpPromise = promise
        session.opsInFlight++

        val timeout = Runnable {
            onNativeQueue {
                if (session.aborted) return@onNativeQueue
                failSession(session, "SEND_FAILED", "BLE request to node ${session.nodeId} timed out")
            }
        }
        mainHandler.postDelayed(timeout, REQUEST_TIMEOUT_MS)

        session.espDevice.sendDataToCustomEndPoint(
            endpoint,
            data,
            object : ResponseListener {
                override fun onSuccess(returnData: ByteArray?) {
                    onNativeQueue {
                        mainHandler.removeCallbacks(timeout)
                        session.opsInFlight--
                        if (session.aborted) return@onNativeQueue
                        onReply(returnData ?: ByteArray(0))
                    }
                }

                override fun onFailure(e: Exception?) {
                    onNativeQueue {
                        mainHandler.removeCallbacks(timeout)
                        session.opsInFlight--
                        if (session.aborted) return@onNativeQueue
                        failSession(session, "SEND_FAILED", e?.message ?: "Failed to send BLE data")
                    }
                }
            },
        )
    }

    /** Ends a session whose request failed: the waiting promise gets [code], the link is closed. */
    private fun failSession(session: BleNodeSession, code: String, message: String) {
        val promise = session.pendingOpPromise
        session.pendingOpPromise = null
        if (sessionsByNodeId[session.nodeId] === session) {
            sessionsByNodeId.remove(session.nodeId)
            closeSession(session)
        }
        promise?.reject(code, message)
    }

    // MARK: - Session bookkeeping

    private fun evictSession(nodeId: String) {
        val session = sessionsByNodeId.remove(nodeId) ?: return
        closeSession(session)
    }

    /** Aborts the session's pending request, closes the device and tells discovery. */
    private fun closeSession(session: BleNodeSession) {
        session.aborted = true
        val op = session.pendingOpPromise
        session.pendingOpPromise = null
        op?.reject("ABORTED", "BLE control operation aborted")
        try {
            session.espDevice.disconnectDevice()
        } catch (e: Exception) {
            Log.w(TAG, "close session disconnect error for ${session.nodeId}: ${e.message}")
        }
        ESPBleDiscoveryModule.onDisconnected(session.advertisedBleName)
    }

    private fun onAclDisconnected(address: String) {
        for (session in sessionsByNodeId.values.toList()) {
            if (session.espDevice.bluetoothDevice?.address != address) continue
            // A late broadcast must not evict a fresh session on the same device.
            if (isLinkUp(session)) continue
            // The request's own failure closes the session with SEND_FAILED.
            if (session.opsInFlight > 0) {
                ESPBleDiscoveryModule.onDisconnected(session.advertisedBleName)
                continue
            }
            if (sessionsByNodeId[session.nodeId] === session) {
                sessionsByNodeId.remove(session.nodeId)
                closeSession(session)
            }
        }
    }

    private fun registerEventBus() {
        try {
            if (!EventBus.getDefault().isRegistered(this)) {
                EventBus.getDefault().register(this)
            }
        } catch (e: Exception) {
            Log.w(TAG, "EventBus register failed: ${e.message}")
        }
    }

    private fun unregisterEventBus() {
        try {
            if (EventBus.getDefault().isRegistered(this)) {
                EventBus.getDefault().unregister(this)
            }
        } catch (e: Exception) {
            Log.w(TAG, "EventBus unregister failed: ${e.message}")
        }
    }
}
