package com.romeflix.tv.p2p

import fi.iki.elonen.NanoHTTPD
import fi.iki.elonen.NanoHTTPD.IHTTPSession
import fi.iki.elonen.NanoHTTPD.Method
import fi.iki.elonen.NanoHTTPD.Response
import java.io.ByteArrayInputStream
import java.util.Locale

/**
 * Loopback HTTP bridge (NanoHTTPD on 127.0.0.1) that serves a torrent's media file
 * with HTTP Range support while it downloads, so Media3/ExoPlayer can play it — the
 * Android equivalent of peerflix's `engine.server`.
 *
 * Route: `GET /s/<infoHash>` (40 hex). The response streams through
 * [TorrentEngine.openReadStream], which gates on piece availability. Bound to
 * loopback only; there is no path-traversal surface (the infoHash is validated by a
 * strict regex and used only as a map key).
 *
 * Static NanoHTTPD helpers are called fully qualified (`NanoHTTPD.newFixedLengthResponse`,
 * `NanoHTTPD.MIME_PLAINTEXT`, `NanoHTTPD.SOCKET_READ_TIMEOUT`) so resolution does not
 * depend on Kotlin's handling of inherited Java statics.
 */
class LocalStreamServer(
    private val engine: TorrentEngine,
    port: Int = 0 // 0 = pick an ephemeral free port
) : NanoHTTPD("127.0.0.1", port) {

    fun startServer() {
        if (!wasStarted()) {
            start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
        }
    }

    fun stopServer() {
        stop()
    }

    fun baseUrl(): String = "http://127.0.0.1:$listeningPort"

    /** Local URL that plays the media file of the torrent with this infoHash. */
    fun urlFor(infoHash: String): String = "${baseUrl()}/s/$infoHash"

    override fun serve(session: IHTTPSession): Response {
        if (session.method != Method.GET && session.method != Method.HEAD) {
            return NanoHTTPD.newFixedLengthResponse(
                Response.Status.METHOD_NOT_ALLOWED, NanoHTTPD.MIME_PLAINTEXT, "Método no permitido"
            )
        }

        val match = ROUTE.matchEntire(session.uri)
            ?: return NanoHTTPD.newFixedLengthResponse(
                Response.Status.NOT_FOUND, NanoHTTPD.MIME_PLAINTEXT, "No encontrado"
            )
        val infoHash = match.groupValues[1].lowercase(Locale.ROOT)

        val total = engine.fileLength(infoHash)
        if (total <= 0) {
            return NanoHTTPD.newFixedLengthResponse(
                Response.Status.NOT_FOUND, NanoHTTPD.MIME_PLAINTEXT, "Ítem no disponible"
            )
        }

        val mime = mimeFor(engine.fileName(infoHash))
        val range = parseRange(session.headers["range"], total)

        // HEAD: advertise capabilities without a body. Give the response an
        // intrinsic content length of [total] (the empty stream yields no body
        // bytes) so NanoHTTPD emits a single, correct `Content-Length: total`. Do
        // NOT also addHeader("Content-Length", ...): NanoHTTPD already prints a
        // Content-Length line for a fixed-length response, so adding one to the
        // header map would emit the header twice.
        if (session.method == Method.HEAD) {
            val resp = NanoHTTPD.newFixedLengthResponse(
                Response.Status.OK, mime, ByteArrayInputStream(ByteArray(0)), total
            )
            resp.addHeader("Accept-Ranges", "bytes")
            return resp
        }

        if (range == null) {
            val stream = engine.openReadStream(infoHash, 0, total - 1)
            val resp = NanoHTTPD.newFixedLengthResponse(Response.Status.OK, mime, stream, total)
            resp.addHeader("Accept-Ranges", "bytes")
            return resp
        }

        val start = range.first
        val end = minOf(range.second, total - 1)
        if (start < 0 || start > end || start >= total) {
            val resp = NanoHTTPD.newFixedLengthResponse(
                Response.Status.RANGE_NOT_SATISFIABLE, NanoHTTPD.MIME_PLAINTEXT, "Rango no satisfacible"
            )
            resp.addHeader("Content-Range", "bytes */$total")
            return resp
        }

        val length = end - start + 1
        val stream = engine.openReadStream(infoHash, start, end)
        val resp = NanoHTTPD.newFixedLengthResponse(Response.Status.PARTIAL_CONTENT, mime, stream, length)
        resp.addHeader("Accept-Ranges", "bytes")
        resp.addHeader("Content-Range", "bytes $start-$end/$total")
        return resp
    }

    companion object {
        private val ROUTE = Regex("^/s/([a-fA-F0-9]{40})$")

        /**
         * Parse a single-range HTTP `Range` header against a known total size.
         * Returns inclusive `(start, end)` or null to mean "serve the whole file"
         * (also for multi-range / malformed headers). Mirrors `parseRange` in
         * `share/src/consumer.js`.
         */
        internal fun parseRange(header: String?, total: Long): Pair<Long, Long>? {
            if (header.isNullOrBlank()) return null
            val m = Regex("^bytes=(\\d*)-(\\d*)$").find(header.trim()) ?: return null
            val startStr = m.groupValues[1]
            val endStr = m.groupValues[2]
            val hasStart = startStr.isNotEmpty()
            val hasEnd = endStr.isNotEmpty()
            if (!hasStart && !hasEnd) return null

            return if (!hasStart) {
                val suffix = endStr.toLongOrNull() ?: return null
                val start = (total - suffix).coerceAtLeast(0)
                start to (total - 1)
            } else {
                val start = startStr.toLongOrNull() ?: return null
                val end = if (hasEnd) (endStr.toLongOrNull() ?: return null) else total - 1
                start to end
            }
        }

        private fun mimeFor(name: String): String {
            val ext = name.substringAfterLast('.', "").lowercase(Locale.ROOT)
            return when (ext) {
                "mp4", "m4v" -> "video/mp4"
                "mkv" -> "video/x-matroska"
                "webm" -> "video/webm"
                "avi" -> "video/x-msvideo"
                "mov" -> "video/quicktime"
                "ts" -> "video/mp2t"
                "flv" -> "video/x-flv"
                "wmv" -> "video/x-ms-wmv"
                else -> "application/octet-stream"
            }
        }
    }
}
