package com.romeflix.tv.p2p

import com.frostwire.jlibtorrent.Priority
import com.frostwire.jlibtorrent.SessionManager
import com.frostwire.jlibtorrent.SettingsPack
import com.frostwire.jlibtorrent.Sha1Hash
import com.frostwire.jlibtorrent.TorrentHandle
import com.frostwire.jlibtorrent.TorrentInfo
import com.frostwire.jlibtorrent.alerts.AddTorrentAlert
import com.frostwire.jlibtorrent.alerts.Alert
import com.frostwire.jlibtorrent.alerts.AlertType
import com.frostwire.jlibtorrent.alerts.MetadataReceivedAlert
import com.frostwire.jlibtorrent.alerts.PieceFinishedAlert
import com.frostwire.jlibtorrent.alerts.TorrentFinishedAlert
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.URLEncoder
import java.util.Timer
import java.util.TimerTask
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/** Too many concurrent streams (equivalent to peerflix consumer's 503). */
class StreamLimitException(message: String) : IOException(message)

/** A torrent could not be added, resolved, or read. */
class TorrentException(message: String) : IOException(message)

/**
 * Native BitTorrent engine (the Android equivalent of peerflix), backed by
 * jlibtorrent. It joins the swarm for a magnet, downloads **sequentially** with a
 * high-priority window that follows the current read position, and exposes the
 * selected media file through [LocalStreamServer] so ExoPlayer can play it while
 * it downloads.
 *
 * All writes are confined to `<cacheDir>/streams/<infoHash>/`. The media cache is
 * bounded by [cacheLimitBytes] with LRU eviction of inactive items, and at most
 * [maxActive] torrents run concurrently (least-recently-used inactive torrents are
 * evicted to make room, otherwise a [StreamLimitException] is thrown).
 *
 * NOTE: jlibtorrent loads native `.so` libraries and requires a real device / a
 * matching-ABI emulator (arm64 or x86_64). This class cannot be exercised on a
 * host without the Android runtime — see `android/README.md`.
 */
class TorrentEngine(
    cacheDir: File,
    private val cacheLimitBytes: Long = DEFAULT_CACHE_LIMIT,
    private val maxActive: Int = DEFAULT_MAX_ACTIVE,
    private val trackers: List<String> = emptyList(),
    private val idleTimeoutMs: Long = DEFAULT_IDLE_TIMEOUT_MS
) {

    companion object {
        const val DEFAULT_CACHE_LIMIT = 8L * 1024 * 1024 * 1024 // 8 GiB
        const val DEFAULT_MAX_ACTIVE = 3
        const val DEFAULT_IDLE_TIMEOUT_MS = 5L * 60 * 1000

        private const val METADATA_TIMEOUT_MS = 60_000L
        private const val SETUP_WAIT_MS = 30_000L
        private const val SWEEP_INTERVAL_MS = 20_000L

        // Sequential streaming window: pieces at/after the read head are pulled
        // first, with staggered deadlines so the earliest are fetched soonest.
        private const val WINDOW_PIECES = 12
        private const val DEADLINE_STEP_MS = 700

        private val BTIH = Regex("xt=urn:btih:([A-Fa-f0-9]{40})")
    }

    private val streamsDir = File(cacheDir, "streams")
    private val session = SessionManager()
    private val torrents = ConcurrentHashMap<String, TorrentStream>()
    private val started = AtomicBoolean(false)
    private val addLock = Any()
    private var sweeper: Timer? = null

    // --- lifecycle --------------------------------------------------------------

    fun start() {
        if (!started.compareAndSet(false, true)) return
        streamsDir.mkdirs()
        session.addListener(alertListener)
        session.start()
        try {
            session.applySettings(buildSettings())
        } catch (t: Throwable) {
            // Non-fatal: defaults already enable DHT; settings are just tuning.
        }
        startSweeper()
    }

    fun stop() {
        if (!started.compareAndSet(true, false)) return
        sweeper?.cancel()
        sweeper = null
        for (ih in torrents.keys.toList()) removeTorrent(ih, deleteFiles = false)
        try {
            session.removeListener(alertListener)
        } catch (t: Throwable) {
            // ignore
        }
        session.stop()
    }

    private fun ensureStarted() {
        if (!started.get()) start()
    }

    private fun buildSettings(): SettingsPack {
        // Keep to the most stable SettingsPack setters. DHT + a generous
        // connection limit are what matter for reaching a home seeder; the active
        // torrent count is bounded by [maxActive] in our own bookkeeping.
        return SettingsPack()
            .enableDht(true)
            .connectionsLimit(200)
            .activeDownloads(maxActive + 2)
    }

    // --- public API -------------------------------------------------------------

    /**
     * Resolve a BEP44 mutable DHT item by its 32-byte ed25519 public key (empty
     * salt), blocking up to [timeoutSeconds]. Returns the stored value bytes, or
     * null if the DHT has no item / times out. Used to resolve a node's record
     * from its short code (the public key is derived from the code).
     */
    fun dhtGetMutable(publicKey: ByteArray, timeoutSeconds: Int): ByteArray? {
        ensureStarted()
        return try {
            val item = session.dhtGetItem(publicKey, ByteArray(0), timeoutSeconds) ?: return null
            val entry = item.item ?: return null
            // The value was stored as a raw byte string; recover it as bytes.
            entry.string()?.toByteArray(Charsets.UTF_8)
        } catch (t: Throwable) {
            null
        }
    }

    /**
     * Add (or reuse) a torrent for [magnet] and block until its metadata is ready
     * and the target file is selected. Returns the 40-hex infoHash used as the key
     * everywhere else. Throws [StreamLimitException] or [TorrentException].
     */
    fun openStream(magnet: String): String {
        ensureStarted()
        val infoHash = extractInfoHash(magnet)
            ?: throw TorrentException("Magnet inválido (falta el infoHash)")

        var ts = torrents[infoHash]
        if (ts == null) {
            synchronized(addLock) {
                ts = torrents[infoHash]
                if (ts == null) {
                    enforceActiveLimit()
                    val dir = File(streamsDir, infoHash)
                    dir.mkdirs()
                    val created = TorrentStream(infoHash, dir)
                    torrents[infoHash] = created
                    ts = created
                    try {
                        session.download(appendTrackers(magnet), dir)
                    } catch (t: Throwable) {
                        torrents.remove(infoHash)
                        throw TorrentException("No se pudo iniciar la transmisión")
                    }
                }
            }
        }

        val stream = ts!!
        if (!stream.awaitSetup(METADATA_TIMEOUT_MS)) {
            removeTorrent(infoHash, deleteFiles = true)
            throw TorrentException("No se recibieron los metadatos del torrent")
        }
        stream.touch()
        enforceCacheLimit()
        return infoHash
    }

    /**
     * Fully download a small signed-catalog torrent and return its bytes. The
     * torrent is removed (and its cache deleted) afterwards, since the catalog is
     * transient. Throws if the file exceeds [maxBytes] or does not complete in time.
     */
    fun fetchCatalog(magnet: String, maxBytes: Long, timeoutMs: Long): ByteArray {
        val infoHash = openStream(magnet)
        try {
            val ts = torrents[infoHash] ?: throw TorrentException("Catálogo no disponible")
            if (ts.fileLength > maxBytes) {
                throw TorrentException("El catálogo excede el tamaño permitido")
            }
            if (!ts.awaitComplete(timeoutMs)) {
                throw TorrentException("No se pudo descargar el catálogo del nodo")
            }
            return ts.fileOnDisk().readBytes()
        } finally {
            removeTorrent(infoHash, deleteFiles = true)
        }
    }

    /** Length in bytes of the selected media file, or 0 if not resolvable. */
    internal fun fileLength(infoHash: String): Long {
        val ts = torrents[infoHash] ?: return 0
        if (!ts.awaitSetup(SETUP_WAIT_MS)) return 0
        return ts.fileLength
    }

    /** Base name of the selected media file (for MIME sniffing), or empty. */
    internal fun fileName(infoHash: String): String {
        val ts = torrents[infoHash] ?: return ""
        if (!ts.awaitSetup(SETUP_WAIT_MS)) return ""
        return ts.fileName
    }

    /** Open a piece-gated read stream over `[start, end]` (inclusive) of the file. */
    internal fun openReadStream(infoHash: String, start: Long, end: Long): InputStream {
        val ts = torrents[infoHash] ?: throw TorrentException("Ítem no disponible")
        if (!ts.awaitSetup(SETUP_WAIT_MS)) throw TorrentException("Metadatos no disponibles")
        return TorrentFileInputStream(this, infoHash, ts.fileOnDisk(), start, end)
    }

    /** Block until the piece backing file byte [fileByte] is on disk, moving the
     *  priority window to it. Returns false on timeout / unknown torrent. */
    internal fun ensureByteAvailable(infoHash: String, fileByte: Long, timeoutMs: Long): Boolean {
        val ts = torrents[infoHash] ?: return false
        return ts.awaitByte(fileByte, timeoutMs)
    }

    /** Bytes from [fileByte] to the end of its piece (bounded by the file end). */
    internal fun bytesUntilPieceBoundary(infoHash: String, fileByte: Long): Long {
        val ts = torrents[infoHash] ?: return 0
        val within = (ts.fileOffset + fileByte) % ts.pieceLength
        val remainInPiece = ts.pieceLength - within
        val remainInFile = ts.fileLength - fileByte
        return minOf(remainInPiece, remainInFile).coerceAtLeast(0)
    }

    internal fun retain(infoHash: String) {
        torrents[infoHash]?.let {
            it.readers.incrementAndGet()
            it.touch()
        }
    }

    internal fun release(infoHash: String) {
        torrents[infoHash]?.let {
            it.readers.decrementAndGet()
            it.touch()
        }
    }

    // --- alerts -----------------------------------------------------------------

    private val alertListener = object : com.frostwire.jlibtorrent.AlertListener {
        override fun types(): IntArray? = null // subscribe to all alert types

        override fun alert(alert: Alert<*>) {
            try {
                when (alert.type()) {
                    AlertType.ADD_TORRENT -> {
                        val h = (alert as AddTorrentAlert).handle()
                        onHandle(h)
                        maybeSetup(h)
                    }
                    AlertType.METADATA_RECEIVED -> maybeSetup((alert as MetadataReceivedAlert).handle())
                    AlertType.PIECE_FINISHED -> {
                        val a = alert as PieceFinishedAlert
                        torrents[a.handle().infoHash().toHex()]?.markHave(a.pieceIndex())
                    }
                    AlertType.TORRENT_FINISHED -> {
                        val h = (alert as TorrentFinishedAlert).handle()
                        torrents[h.infoHash().toHex()]?.markAllHave()
                    }
                    else -> { /* ignore */ }
                }
            } catch (t: Throwable) {
                // Never let a single malformed alert break the dispatch loop.
            }
        }
    }

    private fun onHandle(h: TorrentHandle) {
        if (!h.isValid) return
        torrents[h.infoHash().toHex()]?.attach(h)
    }

    private fun maybeSetup(h: TorrentHandle) {
        if (!h.isValid) return
        val ts = torrents[h.infoHash().toHex()] ?: return
        val ti = h.torrentFile() ?: return // metadata not ready yet
        ts.setup(h, ti)
    }

    // --- torrent lifecycle helpers ---------------------------------------------

    private fun extractInfoHash(magnet: String): String? =
        BTIH.find(magnet)?.groupValues?.get(1)?.lowercase()

    private fun appendTrackers(magnet: String): String {
        if (trackers.isEmpty()) return magnet
        val sb = StringBuilder(magnet)
        for (t in trackers) {
            if (magnet.contains(t)) continue
            sb.append("&tr=").append(URLEncoder.encode(t, "UTF-8"))
        }
        return sb.toString()
    }

    private fun removeTorrent(infoHash: String, deleteFiles: Boolean) {
        val ts = torrents.remove(infoHash)
        if (ts == null) {
            if (deleteFiles) File(streamsDir, infoHash).deleteRecursively()
            return
        }
        // Drop the alert-backed handle (its native torrent_handle may already be
        // freed — calling is_valid()/remove() on it SIGSEGVs, which no try/catch can
        // trap). Remove via a FRESH handle looked up from the session instead: find()
        // returns a session-owned handle that is always safe to validate and remove.
        ts.handle = null
        try {
            if (session.isRunning) {
                val fresh = session.find(Sha1Hash(infoHash))
                if (fresh != null && fresh.isValid) session.remove(fresh)
            }
        } catch (t: Throwable) {
            // ignore
        }
        // Wake any waiters blocked on pieces so their reads fail fast.
        ts.wakeAll()
        if (deleteFiles) {
            try {
                ts.dir.deleteRecursively()
            } catch (t: Throwable) {
                // ignore
            }
        }
    }

    private fun enforceActiveLimit() {
        if (torrents.size < maxActive) return
        val inactive = torrents.values
            .filter { it.readers.get() <= 0 }
            .sortedBy { it.lastAccess }
        for (ts in inactive) {
            if (torrents.size < maxActive) break
            removeTorrent(ts.infoHash, deleteFiles = true)
        }
        if (torrents.size >= maxActive) {
            throw StreamLimitException(
                "Demasiadas transmisiones activas; inténtalo de nuevo en un momento"
            )
        }
    }

    // --- sweeper + LRU cache ----------------------------------------------------

    private fun startSweeper() {
        val t = Timer("romeflix-p2p-sweeper", true)
        t.scheduleAtFixedRate(object : TimerTask() {
            override fun run() {
                try {
                    sweep()
                } catch (th: Throwable) {
                    // never let the sweeper die
                }
            }
        }, SWEEP_INTERVAL_MS, SWEEP_INTERVAL_MS)
        sweeper = t
    }

    private fun sweep() {
        val now = System.currentTimeMillis()
        for (ts in torrents.values.toList()) {
            if (ts.readers.get() <= 0 && now - ts.lastAccess >= idleTimeoutMs) {
                // Tear down the idle engine but keep its cached pieces on disk for a
                // fast restart; the LRU pass below reclaims them under pressure.
                removeTorrent(ts.infoHash, deleteFiles = false)
            }
        }
        enforceCacheLimit()
    }

    private fun enforceCacheLimit() {
        if (cacheLimitBytes <= 0) return
        var usage = dirSize(streamsDir)
        if (usage <= cacheLimitBytes) return

        val active = torrents.values
            .filter { it.readers.get() > 0 }
            .map { it.infoHash }
            .toSet()

        val dirs = streamsDir.listFiles()?.filter { it.isDirectory && it.name !in active } ?: return
        val sorted = dirs.sortedBy { lastAccessOf(it) }
        for (d in sorted) {
            if (usage <= cacheLimitBytes) break
            val size = dirSize(d)
            torrents[d.name]?.let { removeTorrent(d.name, deleteFiles = false) }
            if (d.deleteRecursively()) usage -= size
        }
    }

    private fun lastAccessOf(dir: File): Long =
        torrents[dir.name]?.lastAccess ?: dir.lastModified()

    private fun dirSize(dir: File): Long {
        val entries = dir.listFiles() ?: return 0
        var total = 0L
        for (e in entries) {
            total += if (e.isDirectory) dirSize(e) else e.length()
        }
        return total
    }

    // --- per-torrent state ------------------------------------------------------

    /**
     * Per-torrent state and the sequential-download policy. Piece availability is
     * tracked from `piece_finished` / `torrent_finished` alerts, seeded once from
     * the status bitfield to account for already-cached pieces on a warm restart.
     */
    private inner class TorrentStream(val infoHash: String, val dir: File) {

        private val lock = Object()

        @Volatile var handle: TorrentHandle? = null
        @Volatile var setupDone: Boolean = false
            private set

        var fileIndex: Int = -1
            private set
        var fileLength: Long = 0
            private set
        var fileOffset: Long = 0
            private set
        var pieceLength: Long = 1
            private set
        var fileName: String = ""
            private set

        private var fileRelPath: String = ""
        private var savePath: String = ""
        private var firstPiece: Int = 0
        private var lastPiece: Int = -1
        private var numPieces: Int = 0
        private var have: BooleanArray = BooleanArray(0)
        private var windowStart: Int = -1

        val readers = AtomicInteger(0)

        @Volatile var lastAccess: Long = System.currentTimeMillis()
            private set

        fun touch() {
            lastAccess = System.currentTimeMillis()
        }

        fun attach(h: TorrentHandle) {
            handle = h
        }

        fun fileOnDisk(): File = File(savePath, fileRelPath)

        fun setup(h: TorrentHandle, ti: TorrentInfo) {
            synchronized(lock) {
                if (setupDone) return
                handle = h
                val files = ti.files()
                var bestIdx = 0
                var bestLen = -1L
                val n = files.numFiles()
                for (i in 0 until n) {
                    val len = files.fileSize(i)
                    if (len > bestLen) {
                        bestLen = len
                        bestIdx = i
                    }
                }
                fileIndex = bestIdx
                fileLength = bestLen.coerceAtLeast(0)
                fileOffset = files.fileOffset(bestIdx)
                fileRelPath = files.filePath(bestIdx)
                fileName = files.fileName(bestIdx)
                savePath = h.savePath()
                pieceLength = ti.pieceLength().toLong().coerceAtLeast(1)
                numPieces = ti.numPieces()
                firstPiece = (fileOffset / pieceLength).toInt()
                lastPiece = ((fileOffset + fileLength - 1) / pieceLength).toInt()
                have = BooleanArray(numPieces)

                seedHaveFromStatus(h)
                applyBasePriorities(h)
                setReadPositionLocked(0)

                setupDone = true
                lock.notifyAll()
            }
        }

        /**
         * Seed the have-map from the current piece bitfield, so pieces already on
         * disk (warm restart / resumed torrent) are not waited on forever.
         *
         * Uses `TorrentStatus.pieces()` -> `PieceIndexBitfield`. This is the single
         * jlibtorrent surface that most needs verification on a real device; if the
         * accessor differs in a given jlibtorrent build, only fresh downloads
         * (which rely on `piece_finished` alerts) are affected.
         */
        private fun seedHaveFromStatus(h: TorrentHandle) {
            try {
                val bitfield = h.status().pieces()
                val bits = minOf(numPieces, bitfield.size())
                for (i in 0 until bits) {
                    if (bitfield.getBit(i)) have[i] = true
                }
            } catch (t: Throwable) {
                // best-effort only
            }
        }

        private fun applyBasePriorities(h: TorrentHandle) {
            // Mirror the Node consumer's file.deselect() (consumer.js:168): every
            // piece defaults to IGNORE — nothing is background-prefetched — and only
            // the moving window (setReadPositionLocked) promotes the pieces actually
            // needed to SEVEN. This keeps on-disk cache growth bounded by the ranges
            // that are really streamed (plus whatever is already cached), so the LRU
            // limit can reclaim it, instead of LOW-fetching the entire file.
            val prios = Array(numPieces) { Priority.IGNORE }
            try {
                h.prioritizePieces(prios)
            } catch (t: Throwable) {
                // ignore
            }
        }

        fun markHave(index: Int) {
            synchronized(lock) {
                if (index in have.indices) have[index] = true
                lock.notifyAll()
            }
        }

        fun markAllHave() {
            synchronized(lock) {
                for (i in have.indices) have[i] = true
                lock.notifyAll()
            }
        }

        fun wakeAll() {
            synchronized(lock) { lock.notifyAll() }
        }

        fun awaitSetup(timeoutMs: Long): Boolean {
            val deadline = System.currentTimeMillis() + timeoutMs
            synchronized(lock) {
                while (!setupDone) {
                    val remaining = deadline - System.currentTimeMillis()
                    if (remaining <= 0) return false
                    lock.wait(remaining)
                }
                return true
            }
        }

        fun awaitByte(fileByte: Long, timeoutMs: Long): Boolean {
            val deadline = System.currentTimeMillis() + timeoutMs
            synchronized(lock) {
                while (!setupDone) {
                    val remaining = deadline - System.currentTimeMillis()
                    if (remaining <= 0) return false
                    lock.wait(remaining)
                }
                if (fileByte < 0 || fileByte >= fileLength) return false
                val piece = ((fileOffset + fileByte) / pieceLength).toInt()
                setReadPositionLocked(fileByte)
                while (piece in have.indices && !have[piece]) {
                    val remaining = deadline - System.currentTimeMillis()
                    if (remaining <= 0) return false
                    lock.wait(remaining)
                }
                touch()
                return true
            }
        }

        fun awaitComplete(timeoutMs: Long): Boolean {
            val deadline = System.currentTimeMillis() + timeoutMs
            synchronized(lock) {
                while (!setupDone) {
                    val remaining = deadline - System.currentTimeMillis()
                    if (remaining <= 0) return false
                    lock.wait(remaining)
                }
                prioritizeAllLocked()
                for (p in firstPiece..lastPiece) {
                    while (p in have.indices && !have[p]) {
                        val remaining = deadline - System.currentTimeMillis()
                        if (remaining <= 0) return false
                        lock.wait(remaining)
                    }
                }
                touch()
                return true
            }
        }

        private fun prioritizeAllLocked() {
            val h = handle ?: return
            for (p in firstPiece..lastPiece) {
                if (p in have.indices && !have[p]) {
                    try {
                        h.piecePriority(p, Priority.SEVEN)
                    } catch (t: Throwable) {
                        // ignore
                    }
                }
            }
        }

        /** Move the high-priority window to the piece backing [fileByte]. */
        private fun setReadPositionLocked(fileByte: Long) {
            val h = handle ?: return
            var startPiece = ((fileOffset + fileByte) / pieceLength).toInt()
            if (startPiece < firstPiece) startPiece = firstPiece

            // Demote the previous window's not-yet-downloaded pieces back to IGNORE
            // (not LOW): once the read head has moved past them we no longer want to
            // fetch or cache them, matching consumer.js's on-demand piece selection.
            val prev = windowStart
            if (prev >= 0) {
                for (k in 0 until WINDOW_PIECES) {
                    val p = prev + k
                    if (p in firstPiece..lastPiece && p in have.indices && !have[p] &&
                        (p < startPiece || p >= startPiece + WINDOW_PIECES)
                    ) {
                        try {
                            h.piecePriority(p, Priority.IGNORE)
                        } catch (t: Throwable) {
                            // ignore
                        }
                    }
                }
            }

            for (k in 0 until WINDOW_PIECES) {
                val p = startPiece + k
                if (p > lastPiece) break
                if (p in have.indices && !have[p]) {
                    try {
                        h.piecePriority(p, Priority.SEVEN)
                        h.setPieceDeadline(p, k * DEADLINE_STEP_MS)
                    } catch (t: Throwable) {
                        // ignore
                    }
                }
            }
            windowStart = startPiece
        }
    }
}
