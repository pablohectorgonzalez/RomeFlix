package com.romeflix.tv.player

import android.content.Context
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import com.romeflix.tv.core.Card
import com.romeflix.tv.core.PlaybackSource
import com.romeflix.tv.core.Quality
import com.romeflix.tv.data.api.MediaUrls
import com.romeflix.tv.data.api.StreamMode
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.util.Locale
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * Media3/ExoPlayer engine for RomeFlix. Wraps one [ExoPlayer] and turns a
 * [PlaybackSource] into playback, replicating the web player's timeline logic
 * (`web/js/player.js`):
 *
 *  - **direct** (server, byte-range), **mesh** (server; the Pi's peerflix proxy
 *    honours Range and ignores `?start`) and **mesh-direct** (P2P via the local
 *    jlibtorrent → NanoHTTPD bridge) seek natively; the timeline is ExoPlayer's.
 *  - **remux / transcode** (server) use a **virtual timeline**: the bar is drawn
 *    from the item's catalog `duration`, and a seek reloads
 *    `/stream/:id?start=N`, adding N as an [offset] to ExoPlayer's clock. This
 *    mirrors the web player ([StreamMode.usesVirtualTimeline]).
 *
 * The mode is discovered up front with a HEAD probe of `/stream/:id`, reading the
 * `X-RomeFlix-Mode` header (an unknown/unreachable header ⇒ virtual timeline).
 *
 * Headless by design: it exposes an observable [state], a [progress] stream the
 * UI persists on the ~10 s cadence, and one-shot [events]. Controls are drawn by
 * `ui/phone` / `ui/tv`, which bind [player] to a `PlayerView`.
 *
 * Construct on the main thread (ExoPlayer is single-thread affine); `di/AppContainer`
 * builds it in `createPlayer()` and hands the UI a fresh, unbound instance.
 */
@OptIn(UnstableApi::class)
class RomeFlixPlayer(
    context: Context,
    private val httpClient: OkHttpClient = OkHttpClient(),
    private val meshResolver: MeshStreamResolver? = null,
    private val mainDispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val ioDispatcher: CoroutineDispatcher = Dispatchers.IO
) {

    private val appContext = context.applicationContext
    private val scope = CoroutineScope(mainDispatcher + SupervisorJob())

    private val _state = MutableStateFlow(PlayerUiState())

    /** Observable snapshot the UI renders. */
    val state: StateFlow<PlayerUiState> = _state.asStateFlow()

    private val _progress = MutableSharedFlow<ProgressReport>(
        extraBufferCapacity = 16,
        onBufferOverflow = BufferOverflow.DROP_OLDEST
    )

    /** Position ticks (~10 s, on pause, on end, on release) for the UI to persist. */
    val progress: SharedFlow<ProgressReport> = _progress.asSharedFlow()

    private val _events = MutableSharedFlow<PlayerEvent>(
        extraBufferCapacity = 8,
        onBufferOverflow = BufferOverflow.DROP_OLDEST
    )

    /** One-shot navigation signals (e.g. "play next episode"). */
    val events: SharedFlow<PlayerEvent> = _events.asSharedFlow()

    /* ---------------- playback bookkeeping ---------------- */

    private var currentSource: PlaybackSource? = null
    private var meshUrl: String? = null
    private var currentItemId: String? = null
    private var nextEpisode: Card? = null

    /** Catalog/item duration used as the virtual-timeline length (seconds). */
    private var metaDuration: Double = 0.0

    /** Seconds skipped server-side on the virtual timeline (0 for native modes). */
    private var offset: Double = 0.0
    private var virtual: Boolean = false
    private var mode: StreamMode = StreamMode.UNKNOWN
    private var isMesh: Boolean = false
    private var quality: Quality = Quality.DEFAULT

    private var lastError: PlaybackException? = null
    private var endedEmitted: Boolean = false

    /** Guards the one-time native→virtual fallback (mirrors the web player). */
    private var upgraded: Boolean = false

    /** Remembers the level to restore when unmuting. */
    private var lastVolume: Float = 1f

    private var ticker: Job? = null

    /* ---------------- track selection state ---------------- */

    private data class TrackRef(val group: TrackGroup, val index: Int)

    private var currentTracks: Tracks = Tracks.EMPTY
    private val audioRefs = LinkedHashMap<String, TrackRef>()
    private val subtitleRefs = LinkedHashMap<String, TrackRef>()

    /* ---------------- ExoPlayer ---------------- */

    private val listener = object : Player.Listener {
        override fun onPlaybackStateChanged(playbackState: Int) {
            // Safety net (mirrors the web player): a server stream we believed was
            // `direct` that turns out not to be natively seekable is upgraded to the
            // virtual timeline once, and re-loaded server-side at the same point.
            // Mesh is excluded — the Pi's peerflix proxy ignores `?start`, so its
            // length is always the catalog duration on the native timeline, exactly
            // like the web player's `!isMesh` guard (web/js/player.js).
            if (playbackState == Player.STATE_READY && !virtual && !upgraded && !isMesh &&
                currentSource is PlaybackSource.Server && metaDuration > 0 &&
                !exoPlayer.isCurrentMediaItemSeekable
            ) {
                upgraded = true
                virtual = true
                if (mode == StreamMode.DIRECT || mode == StreamMode.UNKNOWN) mode = StreamMode.TRANSCODE
                _state.update {
                    it.copy(virtualTimeline = true, mode = mode, qualitySelectorAvailable = !isMesh)
                }
                loadStream(currentPosition())
                return
            }
            if (playbackState == Player.STATE_ENDED && !endedEmitted) {
                endedEmitted = true
                emitProgress(totalDuration()) // mark as watched-to-end
            }
            syncStatus()
            updatePositionState()
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (isPlaying) {
                endedEmitted = false
                ensureTicker()
            } else {
                emitProgress() // persist on pause
            }
            syncStatus()
        }

        override fun onPlayerError(error: PlaybackException) {
            lastError = error
            fail(classifyError(error), httpStatusOf(error))
        }

        override fun onTracksChanged(tracks: Tracks) {
            currentTracks = tracks
            rebuildTracks()
        }

        override fun onVolumeChanged(volume: Float) {
            _state.update { it.copy(volume = volume, muted = volume == 0f) }
        }
    }

    private val exoPlayer: ExoPlayer = run {
        val httpFactory = DefaultHttpDataSource.Factory()
            .setUserAgent(USER_AGENT)
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(CONNECT_TIMEOUT_MS)
            .setReadTimeoutMs(READ_TIMEOUT_MS)
        // Búfer grande para absorber los baches de un WiFi con señal débil: se
        // adelanta hasta ~3 min y, tras un corte, recarga 15 s antes de reanudar
        // (menos traqueteos repetidos que reanudar con solo 5 s).
        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(
                /* minBufferMs = */ 60_000,
                /* maxBufferMs = */ 180_000,
                /* bufferForPlaybackMs = */ 5_000,
                /* bufferForPlaybackAfterRebufferMs = */ 15_000,
            )
            .setPrioritizeTimeOverSizeThresholds(true)
            .build()
        ExoPlayer.Builder(appContext)
            .setMediaSourceFactory(DefaultMediaSourceFactory(httpFactory))
            .setLoadControl(loadControl)
            .build()
            .apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                        .setUsage(C.USAGE_MEDIA)
                        .build(),
                    /* handleAudioFocus = */ true
                )
                setHandleAudioBecomingNoisy(true)
                addListener(listener)
            }
    }

    /** The underlying player, for binding a `PlayerView` (media3-ui) in the UI. */
    val player: Player get() = exoPlayer

    /* ---------------- loading ---------------- */

    /**
     * Load and start [source]. [item] supplies the timeline length ([Card.duration]),
     * the header title/subtitle and the id used for progress reports. Pass [next]
     * to enable the "next episode" affordance, and [knownMode] to skip the HEAD
     * probe when the caller already resolved it (e.g. `ServerRepository.streamMode`).
     * [sourceHeight], when known, hides quality options above the source resolution.
     *
     * The resume point comes from [PlaybackSource.startSeconds]. Safe to call
     * repeatedly to switch items.
     */
    fun load(
        source: PlaybackSource,
        item: Card,
        next: Card? = null,
        knownMode: StreamMode? = null,
        sourceHeight: Int? = null
    ) {
        currentSource = source
        meshUrl = null
        currentItemId = item.id
        nextEpisode = next
        metaDuration = item.duration ?: 0.0
        offset = 0.0
        virtual = false
        mode = StreamMode.UNKNOWN
        isMesh = source is PlaybackSource.MeshDirect
        quality = Quality.DEFAULT
        lastError = null
        endedEmitted = false
        upgraded = false
        currentTracks = Tracks.EMPTY
        audioRefs.clear()
        subtitleRefs.clear()

        val (title, subtitle) = titleFor(item)
        _state.value = PlayerUiState(
            status = PlaybackStatus.BUFFERING,
            title = title,
            subtitle = subtitle,
            durationSeconds = metaDuration,
            quality = Quality.DEFAULT,
            availableQualities = qualitiesFor(sourceHeight),
            hasNext = next != null,
            isMesh = isMesh,
            volume = exoPlayer.volume,
            muted = exoPlayer.volume == 0f
        )
        ensureTicker()

        when (source) {
            is PlaybackSource.Server -> scope.launch {
                // Reproducción ADAPTATIVA por defecto (HLS/ABR): ExoPlayer mide el
                // ancho de banda y salta de calidad al vuelo, como Netflix/YouTube.
                // El seek es nativo dentro del HLS (pide los segmentos que necesita).
                mode = StreamMode.HLS
                virtual = false
                isMesh = false
                _state.update {
                    it.copy(
                        mode = StreamMode.HLS,
                        virtualTimeline = false,
                        isMesh = false,
                        qualitySelectorAvailable = true
                    )
                }
                loadStream(source.startSeconds)
            }

            is PlaybackSource.MeshDirect -> scope.launch {
                // P2P direct streams from the local bridge with Range support, so it
                // seeks natively like `direct` — never a server-side virtual timeline.
                isMesh = true
                virtual = false
                mode = StreamMode.MESH
                val resolver = meshResolver
                if (resolver == null) {
                    fail(PlaybackErrorKind.UNAVAILABLE)
                    return@launch
                }
                val url = runCatching { withContext(ioDispatcher) { resolver.localStreamUrl(source) } }
                    .getOrNull()
                if (url.isNullOrBlank()) {
                    fail(PlaybackErrorKind.NETWORK)
                    return@launch
                }
                meshUrl = url
                _state.update {
                    it.copy(
                        mode = StreamMode.MESH,
                        virtualTimeline = false,
                        isMesh = true,
                        qualitySelectorAvailable = false
                    )
                }
                loadStream(source.startSeconds)
            }
        }
    }

    private suspend fun probeMode(baseUrl: String, itemId: String): StreamMode =
        withContext(ioDispatcher) {
            runCatching {
                val request = Request.Builder().url(MediaUrls.stream(baseUrl, itemId)).head().build()
                httpClient.newCall(request).execute().use { response ->
                    StreamMode.fromHeader(response.header(StreamMode.HEADER))
                }
            }.getOrDefault(StreamMode.UNKNOWN)
        }

    /**
     * (Re)point ExoPlayer at [position] seconds. On the virtual timeline this bakes
     * `start=` into the URL (server-side seek) and tracks [offset]; natively it lets
     * ExoPlayer seek via Range from the initial position.
     */
    private fun loadStream(position: Double) {
        lastError = null
        endedEmitted = false
        _state.update {
            it.copy(status = PlaybackStatus.BUFFERING, error = null, errorStatus = null)
        }

        var pos = position.coerceAtLeast(0.0)
        val total = totalDuration()
        // Never ask for a start at/after the end (an empty stream); clamp like the web player.
        if (total > 2 && pos > total - 1) pos = total - 1

        val source = currentSource ?: return
        val url: String
        val startMs: Long
        if (virtual) {
            offset = floor(pos).coerceAtLeast(0.0)
            url = when (source) {
                is PlaybackSource.Server -> MediaUrls.stream(source.baseUrl, source.itemId, offset, quality.param)
                is PlaybackSource.MeshDirect -> meshUrl ?: return // defensive: mesh-direct is never virtual
            }
            startMs = 0L
        } else {
            offset = 0.0
            url = when (source) {
                is PlaybackSource.Server ->
                    if (mode == StreamMode.HLS) MediaUrls.hlsMaster(source.baseUrl, source.itemId)
                    else MediaUrls.stream(source.baseUrl, source.itemId)
                is PlaybackSource.MeshDirect -> meshUrl ?: return
            }
            startMs = if (pos > 0.5) (pos * 1000).toLong() else 0L
        }

        exoPlayer.setMediaItem(MediaItem.fromUri(url), startMs)
        exoPlayer.prepare()
        exoPlayer.playWhenReady = true
        updatePositionState()
    }

    /* ---------------- transport controls ---------------- */

    fun play() {
        exoPlayer.play()
    }

    fun pause() {
        exoPlayer.pause()
    }

    fun togglePlay() {
        if (exoPlayer.isPlaying) exoPlayer.pause() else exoPlayer.play()
    }

    /** Restart from the beginning (the "Ver de nuevo" action after [PlaybackStatus.ENDED]). */
    fun replay() {
        seekTo(0.0)
        exoPlayer.play()
    }

    /** Seek to an absolute position on the (virtual or native) timeline, in seconds. */
    fun seekTo(seconds: Double) {
        val total = totalDuration()
        val upper = if (total > 2) total - 1 else seconds.coerceAtLeast(0.0)
        val target = seconds.coerceIn(0.0, upper)
        if (virtual) {
            emitProgress() // save the point we are leaving before reloading server-side
            loadStream(target)
        } else {
            exoPlayer.seekTo((target * 1000).toLong())
            updatePositionState()
        }
    }

    /** Jump by [deltaSeconds] relative to the current position (negative rewinds). */
    fun skip(deltaSeconds: Double) {
        seekTo(currentPosition() + deltaSeconds)
    }

    fun rewind() = skip(-SKIP_SECONDS)

    fun fastForward() = skip(SKIP_SECONDS)

    /* ---------------- quality (server transcode/remux only) ---------------- */

    /**
     * Change the transcode quality. No-op unless the current stream uses the
     * virtual timeline and is not mesh (mesh streams the original file as-is).
     * Reloads the stream at the current position with the new `quality`.
     */
    fun setQuality(quality: Quality) {
        if (quality == this.quality) return
        // HLS/ABR: no se recarga el stream; se fija el techo de resolución y el
        // selector adaptativo elige la mejor variante por debajo de él. "Máxima"
        // (param no numérico) quita el techo → adaptación libre en toda la escalera.
        if (mode == StreamMode.HLS) {
            this.quality = quality
            _state.update { it.copy(quality = quality) }
            val maxHeight = quality.param.toIntOrNull()
            val builder = exoPlayer.trackSelectionParameters.buildUpon()
            if (maxHeight == null) builder.clearVideoSizeConstraints()
            else builder.setMaxVideoSize(Int.MAX_VALUE, maxHeight)
            exoPlayer.trackSelectionParameters = builder.build()
            return
        }
        if (!virtual || isMesh) return
        this.quality = quality
        _state.update { it.copy(quality = quality) }
        loadStream(currentPosition())
    }

    /* ---------------- track selection ---------------- */

    /** Select an audio track by [TrackInfo.id]. */
    fun selectAudioTrack(id: String) {
        val ref = audioRefs[id] ?: return
        exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters.buildUpon()
            .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, false)
            .setOverrideForType(TrackSelectionOverride(ref.group, ref.index))
            .build()
    }

    /** Select a subtitle track by [TrackInfo.id], or pass `null` to turn subtitles off. */
    fun selectSubtitleTrack(id: String?) {
        val builder = exoPlayer.trackSelectionParameters.buildUpon()
        if (id == null) {
            builder.clearOverridesOfType(C.TRACK_TYPE_TEXT)
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
        } else {
            val ref = subtitleRefs[id] ?: return
            builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                .setOverrideForType(TrackSelectionOverride(ref.group, ref.index))
        }
        exoPlayer.trackSelectionParameters = builder.build()
    }

    fun disableSubtitles() = selectSubtitleTrack(null)

    /* ---------------- volume ---------------- */

    fun setVolume(volume: Float) {
        val v = volume.coerceIn(0f, 1f)
        if (v > 0f) lastVolume = v
        exoPlayer.volume = v
    }

    fun setMuted(muted: Boolean) {
        if (muted) {
            if (exoPlayer.volume > 0f) lastVolume = exoPlayer.volume
            exoPlayer.volume = 0f
        } else {
            exoPlayer.volume = if (lastVolume > 0f) lastVolume else 1f
        }
    }

    fun toggleMute() = setMuted(exoPlayer.volume > 0f)

    /* ---------------- next episode / retry ---------------- */

    /** Ask the UI to advance to the next episode (see [PlayerEvent.PlayNextRequested]). */
    fun playNext() {
        val next = nextEpisode ?: return
        emitProgress()
        _events.tryEmit(PlayerEvent.PlayNextRequested(next))
    }

    /** Retry the current item after an error, from the last known position. */
    fun retry() {
        lastError = null
        _state.update { it.copy(error = null, errorStatus = null) }
        loadStream(currentPosition())
    }

    /** Emit a progress report right now (e.g. from a lifecycle `onStop`). */
    fun flushProgress() = emitProgress()

    /** Release ExoPlayer and stop all work. The instance must not be used afterwards. */
    fun release() {
        emitProgress()
        ticker?.cancel()
        ticker = null
        scope.cancel()
        exoPlayer.removeListener(listener)
        exoPlayer.release()
    }

    /* ---------------- timeline helpers ---------------- */

    private fun totalDuration(): Double {
        if (!virtual) {
            val d = exoPlayer.duration
            if (d != C.TIME_UNSET && d > 0) return d / 1000.0
        }
        return metaDuration
    }

    private fun currentPosition(): Double {
        val cp = exoPlayer.currentPosition
        val seconds = if (cp == C.TIME_UNSET) 0.0 else cp / 1000.0
        return offset + seconds.coerceAtLeast(0.0)
    }

    private fun updatePositionState() {
        val total = totalDuration()
        val raw = currentPosition()
        val pos = if (total > 0) raw.coerceIn(0.0, total) else raw.coerceAtLeast(0.0)
        val buffered = if (virtual) {
            0.0
        } else {
            val bp = exoPlayer.bufferedPosition
            if (bp == C.TIME_UNSET) 0.0 else bp / 1000.0
        }
        _state.update {
            it.copy(positionSeconds = pos, durationSeconds = total, bufferedSeconds = buffered)
        }
    }

    private fun syncStatus() {
        val ps = exoPlayer.playbackState
        val status = when {
            lastError != null && ps == Player.STATE_IDLE -> PlaybackStatus.ERROR
            ps == Player.STATE_ENDED -> PlaybackStatus.ENDED
            ps == Player.STATE_BUFFERING -> PlaybackStatus.BUFFERING
            ps == Player.STATE_READY && exoPlayer.isPlaying -> PlaybackStatus.PLAYING
            ps == Player.STATE_READY -> PlaybackStatus.PAUSED
            else -> PlaybackStatus.IDLE
        }
        _state.update {
            it.copy(
                status = status,
                isPlaying = exoPlayer.isPlaying,
                networkLoading = isMesh && ps == Player.STATE_BUFFERING
            )
        }
    }

    /* ---------------- progress ---------------- */

    private fun ensureTicker() {
        if (ticker?.isActive == true) return
        ticker = scope.launch {
            var sinceSave = 0L
            while (isActive) {
                updatePositionState()
                if (exoPlayer.isPlaying) {
                    sinceSave += TICK_MS
                    if (sinceSave >= SAVE_INTERVAL_MS) {
                        sinceSave = 0L
                        emitProgress()
                    }
                } else {
                    sinceSave = 0L
                }
                delay(TICK_MS)
            }
        }
    }

    private fun emitProgress(positionOverride: Double? = null) {
        val id = currentItemId ?: return
        val total = totalDuration()
        val position = positionOverride ?: currentPosition()
        val d = total.roundToInt()
        val p = position.roundToInt()
        if (d <= 0 || p <= 0) return
        _progress.tryEmit(ProgressReport(id, p, d))
    }

    private fun fail(kind: PlaybackErrorKind, status: Int? = null) {
        _state.update {
            it.copy(
                status = PlaybackStatus.ERROR,
                error = kind,
                errorStatus = status,
                networkLoading = false
            )
        }
    }

    /* ---------------- tracks ---------------- */

    private fun rebuildTracks() {
        audioRefs.clear()
        subtitleRefs.clear()
        val audio = ArrayList<TrackInfo>()
        val subtitles = ArrayList<TrackInfo>()
        currentTracks.groups.forEachIndexed { groupIndex, group ->
            for (i in 0 until group.length) {
                if (!group.isTrackSupported(i)) continue
                val format = group.getTrackFormat(i)
                val id = "$groupIndex:$i"
                val selected = group.isTrackSelected(i)
                when (group.type) {
                    C.TRACK_TYPE_AUDIO -> {
                        audioRefs[id] = TrackRef(group.mediaTrackGroup, i)
                        audio.add(TrackInfo(id, audioLabel(format, audio.size), format.language, selected))
                    }

                    C.TRACK_TYPE_TEXT -> {
                        subtitleRefs[id] = TrackRef(group.mediaTrackGroup, i)
                        subtitles.add(TrackInfo(id, subtitleLabel(format, subtitles.size), format.language, selected))
                    }
                }
            }
        }
        _state.update {
            it.copy(
                audioTracks = audio,
                subtitleTracks = subtitles,
                subtitlesEnabled = subtitles.any { s -> s.selected }
            )
        }
    }

    private fun audioLabel(format: Format, ordinal: Int): String {
        format.label?.let { if (it.isNotBlank()) return it }
        val base = languageName(format.language) ?: "Pista ${ordinal + 1}"
        val channels = channelLabel(format.channelCount)
        return if (channels != null) "$base · $channels" else base
    }

    private fun subtitleLabel(format: Format, ordinal: Int): String {
        format.label?.let { if (it.isNotBlank()) return it }
        return languageName(format.language) ?: "Subtítulo ${ordinal + 1}"
    }

    private fun channelLabel(count: Int): String? = when {
        count == 1 -> "Mono"
        count == 2 -> "Estéreo"
        count == 6 -> "5.1"
        count == 8 -> "7.1"
        count > 0 && count != Format.NO_VALUE -> "$count canales"
        else -> null
    }

    private fun languageName(code: String?): String? {
        if (code.isNullOrBlank() || code.equals("und", ignoreCase = true)) return null
        return try {
            val name = Locale(code).getDisplayLanguage(Locale("es"))
            if (name.isBlank() || name.equals(code, ignoreCase = true)) code.uppercase()
            else name.replaceFirstChar { it.uppercase() }
        } catch (e: Exception) {
            code.uppercase()
        }
    }

    /* ---------------- misc ---------------- */

    private fun titleFor(item: Card): Pair<String, String?> =
        if (item.type == "episode" && !item.show.isNullOrBlank()) {
            val s = item.season?.toString() ?: "?"
            val e = item.episode?.toString() ?: "?"
            (item.show ?: item.title) to "T$s E$e · ${item.title}"
        } else {
            item.title to item.year?.toString()
        }

    private fun qualitiesFor(height: Int?): List<Quality> {
        val all = Quality.entries.toList()
        if (height == null || height <= 0) return all
        return all.filter { q -> q == Quality.MAX || (q.param.toIntOrNull() ?: 0) <= height }
    }

    private fun classifyError(error: PlaybackException): PlaybackErrorKind {
        val code = httpStatusOf(error)
        if (code != null) {
            return when (code) {
                503 -> PlaybackErrorKind.BUSY
                404, 410 -> PlaybackErrorKind.UNAVAILABLE
                else -> PlaybackErrorKind.GENERIC
            }
        }
        var cause: Throwable? = error.cause
        while (cause != null) {
            if (cause is IOException) return PlaybackErrorKind.NETWORK
            cause = cause.cause
        }
        return PlaybackErrorKind.GENERIC
    }

    private fun httpStatusOf(error: PlaybackException): Int? {
        var cause: Throwable? = error.cause
        while (cause != null) {
            if (cause is InvalidResponseCodeException) return cause.responseCode
            cause = cause.cause
        }
        return null
    }

    companion object {
        /** How often the player reports progress while playing. */
        private const val SAVE_INTERVAL_MS = 10_000L

        /** Position/state refresh cadence for the seek bar. */
        private const val TICK_MS = 500L

        /** Seek step for rewind/forward, in seconds. */
        const val SKIP_SECONDS = 10.0

        private const val USER_AGENT = "RomeFlix-Android"
        private const val CONNECT_TIMEOUT_MS = 15_000
        private const val READ_TIMEOUT_MS = 30_000
    }
}
