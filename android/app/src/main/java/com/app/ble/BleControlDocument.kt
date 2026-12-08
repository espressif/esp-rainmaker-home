/*
 * SPDX-FileCopyrightText: 2026 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Apache-2.0
 */

package com.app.ble

import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction

/** A document read the device answered with something unusable. */
class BleControlReadException(message: String) : Exception(message)

/** Which document a read asks for. The values are the firmware's `DataType`. */
enum class BleControlDataType(val wireValue: Int, val endpoint: String) {
    PARAMS(0, "get_params"),
    CONFIG(1, "get_config");

    companion object {
        /** @return the type for the bridge name `params` or `config`, or null. */
        fun fromName(name: String): BleControlDataType? = when (name) {
            "params" -> PARAMS
            "config" -> CONFIG
            else -> null
        }
    }
}

/** One piece of a document, as the device sent it. */
class BleControlChunk(
    val status: Int,
    val offset: Int,
    val payload: ByteArray,
    val totalLen: Int,
)

/**
 * Encodes and decodes the `esp_rmaker_prov_local_ctrl` protobuf messages used
 * to read a document: `RMakerLocalCtrlPayload` with `CmdGetData` (field 10)
 * and `RespGetData` (field 11).
 */
object BleControlMessages {
    private const val MSG_TYPE_RESP_GET_DATA = 1
    private const val WIRE_VARINT = 0
    private const val WIRE_FIXED64 = 1
    private const val WIRE_BYTES = 2
    private const val WIRE_FIXED32 = 5

    /**
     * @param timestampSeconds Asks for a signed document when present.
     */
    fun encodeGetData(
        dataType: BleControlDataType,
        offset: Int,
        timestampSeconds: Long?,
    ): ByteArray {
        val command = ByteArrayOutputStream()
        if (dataType.wireValue != 0) {
            command.write(0x08)
            writeVarint(command, dataType.wireValue.toLong())
        }
        if (offset != 0) {
            command.write(0x10)
            writeVarint(command, offset.toLong())
        }
        if (timestampSeconds != null) {
            if (timestampSeconds != 0L) {
                command.write(0x18)
                writeVarint(command, timestampSeconds)
            }
            command.write(0x20)
            command.write(0x01)
        }

        val message = ByteArrayOutputStream()
        // Field 1 (msg) is TypeCmdGetData = 0, the default, so it is not written.
        message.write(0x52)
        writeVarint(message, command.size().toLong())
        message.write(command.toByteArray())
        return message.toByteArray()
    }

    /** @throws BleControlReadException when the bytes are not a `RespGetData`. */
    fun parseGetDataResponse(bytes: ByteArray): BleControlChunk {
        var messageType = 0
        var response: ByteArray? = null
        readFields(bytes) { field, varint, data ->
            when (field) {
                1 -> messageType = varint.toInt()
                11 -> response = data
            }
        }
        val responseBytes = response
        if (messageType != MSG_TYPE_RESP_GET_DATA || responseBytes == null) {
            throw BleControlReadException("Unexpected BLE control response type")
        }

        var status = 0
        var buffer: ByteArray? = null
        readFields(responseBytes) { field, varint, data ->
            when (field) {
                1 -> status = varint.toInt()
                2 -> buffer = data
            }
        }

        var offset = 0
        var payload = ByteArray(0)
        var totalLen = 0
        buffer?.let {
            readFields(it) { field, varint, data ->
                when (field) {
                    1 -> offset = varint.toInt()
                    2 -> payload = data ?: ByteArray(0)
                    3 -> totalLen = varint.toInt()
                }
            }
        }
        return BleControlChunk(status, offset, payload, totalLen)
    }

    private fun writeVarint(out: ByteArrayOutputStream, value: Long) {
        var rest = value
        while (rest and 0x7FL.inv() != 0L) {
            out.write(((rest and 0x7F) or 0x80).toInt())
            rest = rest ushr 7
        }
        out.write(rest.toInt())
    }

    /** Calls `onField` with the varint value or the bytes of every field. */
    private fun readFields(
        bytes: ByteArray,
        onField: (field: Int, varint: Long, data: ByteArray?) -> Unit,
    ) {
        var position = 0

        fun readVarint(): Long {
            var result = 0L
            var shift = 0
            while (true) {
                if (position >= bytes.size || shift > 63) {
                    throw BleControlReadException("Malformed BLE control response")
                }
                val byte = bytes[position++].toInt()
                result = result or ((byte and 0x7F).toLong() shl shift)
                if (byte and 0x80 == 0) return result
                shift += 7
            }
        }

        /** Moves past [count] bytes; the check is written so that it cannot overflow. */
        fun skip(count: Long) {
            if (count < 0 || count > bytes.size - position) {
                throw BleControlReadException("Malformed BLE control response")
            }
            position += count.toInt()
        }

        while (position < bytes.size) {
            val tag = readVarint().toInt()
            val field = tag ushr 3
            when (tag and 0x07) {
                WIRE_VARINT -> onField(field, readVarint(), null)
                WIRE_BYTES -> {
                    val length = readVarint()
                    val start = position
                    skip(length)
                    onField(field, 0L, bytes.copyOfRange(start, position))
                }
                WIRE_FIXED64 -> skip(8L)
                WIRE_FIXED32 -> skip(4L)
                else -> throw BleControlReadException("Malformed BLE control response")
            }
        }
    }
}

/**
 * Reads one document piece by piece. Ask for [nextRequest], send it to the
 * document's endpoint, and give the reply to [accept]; repeat until [accept]
 * returns the text.
 *
 * @param timestampSeconds Asks for a signed document when present. Only the
 *   first request carries it.
 */
class BleControlDocumentReader(
    private val dataType: BleControlDataType,
    private val timestampSeconds: Long?,
    private val maxDocumentBytes: Int = MAX_DOCUMENT_BYTES,
) {
    private val received = ByteArrayOutputStream()
    private var offset = 0

    fun nextRequest(): ByteArray = BleControlMessages.encodeGetData(
        dataType,
        offset,
        if (offset == 0) timestampSeconds else null,
    )

    /**
     * @return The document text when it is complete, `""` when the device
     *   reports an empty one, or null when another request is needed.
     * @throws BleControlReadException when the device reports a failure,
     *   answers a different offset, makes no progress, sends more than it
     *   announced, or announces more than the limit.
     */
    fun accept(response: ByteArray): String? {
        val endpoint = dataType.endpoint
        val chunk = BleControlMessages.parseGetDataResponse(response)

        if (chunk.status != STATUS_SUCCESS) {
            throw BleControlReadException(
                "Device rejected the read of $endpoint over BLE (status ${chunk.status})",
            )
        }
        if (chunk.offset != offset) {
            throw BleControlReadException(
                "Device answered offset ${chunk.offset}, expected $offset on $endpoint",
            )
        }
        if (chunk.totalLen == 0) {
            // No announced length: what has arrived is the whole document.
            received.write(chunk.payload)
            return text()
        }
        if (chunk.totalLen > maxDocumentBytes) {
            throw BleControlReadException(
                "Device announced ${chunk.totalLen} bytes on $endpoint, above the $maxDocumentBytes byte limit",
            )
        }
        if (chunk.payload.isEmpty()) {
            // Without progress the read would never end.
            throw BleControlReadException(
                "Device returned an empty chunk at offset $offset of ${chunk.totalLen} on $endpoint",
            )
        }

        received.write(chunk.payload)
        offset += chunk.payload.size
        if (offset > chunk.totalLen) {
            throw BleControlReadException(
                "Read of $endpoint overran: got $offset bytes, expected ${chunk.totalLen}",
            )
        }
        return if (offset == chunk.totalLen) text() else null
    }

    /**
     * Decodes the accumulated bytes as strict UTF-8.
     * Malformed sequences throw [BleControlReadException] (READ_FAILED), matching iOS.
     */
    private fun text(): String {
        val decoder = Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
        return try {
            decoder.decode(ByteBuffer.wrap(received.toByteArray())).toString()
        } catch (e: CharacterCodingException) {
            throw BleControlReadException(
                "Device sent text that is not UTF-8 on ${dataType.endpoint}",
            )
        }
    }

    companion object {
        /** Largest params or config document accepted from a device. */
        const val MAX_DOCUMENT_BYTES = 1024 * 1024
        private const val STATUS_SUCCESS = 0
    }
}
