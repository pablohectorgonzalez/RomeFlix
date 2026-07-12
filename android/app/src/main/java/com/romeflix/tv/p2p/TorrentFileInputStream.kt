package com.romeflix.tv.p2p

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.RandomAccessFile

/**
 * A blocking [InputStream] over a bounded byte range `[start, end]` of a torrent's
 * media file. Before reading bytes inside a piece it asks the [TorrentEngine] to
 * fetch that piece (moving the high-priority window) and blocks until the piece is
 * on disk, so a Range read never returns undownloaded (sparse, zero-filled) bytes.
 *
 * Reads are chunked at piece boundaries to keep the priority window advancing with
 * the reader. The engine's reader count is retained for the stream's lifetime so
 * the torrent is not swept or evicted while it is being played.
 */
internal class TorrentFileInputStream(
    private val engine: TorrentEngine,
    private val infoHash: String,
    private val file: File,
    private val start: Long,
    private val end: Long
) : InputStream() {

    private var pos: Long = start
    private var raf: RandomAccessFile? = null
    private val single = ByteArray(1)

    init {
        engine.retain(infoHash)
    }

    private fun raf(): RandomAccessFile {
        var r = raf
        if (r == null) {
            r = RandomAccessFile(file, "r")
            raf = r
        }
        return r
    }

    override fun read(): Int {
        val n = read(single, 0, 1)
        return if (n <= 0) -1 else single[0].toInt() and 0xff
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int {
        if (pos > end) return -1
        if (len <= 0) return 0

        if (!engine.ensureByteAvailable(infoHash, pos, READ_TIMEOUT_MS)) {
            throw IOException("Tiempo de espera agotado esperando datos del enjambre")
        }

        val untilPieceEnd = engine.bytesUntilPieceBoundary(infoHash, pos)
        val untilRangeEnd = end - pos + 1
        val toRead = minOf(len.toLong(), minOf(untilPieceEnd, untilRangeEnd)).toInt()
        if (toRead <= 0) return -1

        val r = raf()
        r.seek(pos)
        val n = r.read(b, off, toRead)
        if (n <= 0) return -1
        pos += n
        return n
    }

    override fun available(): Int {
        val remaining = end - pos + 1
        return when {
            remaining <= 0 -> 0
            remaining > Int.MAX_VALUE -> Int.MAX_VALUE
            else -> remaining.toInt()
        }
    }

    override fun close() {
        try {
            raf?.close()
        } catch (t: Throwable) {
            // ignore
        } finally {
            raf = null
            engine.release(infoHash)
        }
    }

    companion object {
        private const val READ_TIMEOUT_MS = 60_000L
    }
}
