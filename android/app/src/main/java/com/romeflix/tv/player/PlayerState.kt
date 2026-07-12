package com.romeflix.tv.player

import com.romeflix.tv.core.Card
import com.romeflix.tv.core.PlaybackSource
import com.romeflix.tv.core.Quality
import com.romeflix.tv.data.api.StreamMode

/**
 * Player state and events exposed by [RomeFlixPlayer]. The player is a headless
 * engine: it owns ExoPlayer and the virtual-timeline bookkeeping, and publishes
 * everything the UI needs to paint controls through [RomeFlixPlayer.state],
 * [RomeFlixPlayer.progress] and [RomeFlixPlayer.events]. No Compose/View code
 * lives here — `ui/phone` and `ui/tv` render this state.
 */

/** Coarse lifecycle of the current media, derived from ExoPlayer's playback state. */
enum class PlaybackStatus {
    /** No media loaded yet (fresh player or after a fatal load failure was cleared). */
    IDLE,

    /** Media is loading or the buffer is refilling (spinner). */
    BUFFERING,

    /** Actively playing. */
    PLAYING,

    /** Ready but paused by the user. */
    PAUSED,

    /** Reached the end of the media (offer replay / next episode). */
    ENDED,

    /** A fatal playback error; see [PlayerUiState.error]. */
    ERROR
}

/**
 * Why playback failed, so the UI can pick friendly Spanish copy. The server
 * returns a JSON `{ error }` body ExoPlayer cannot read, so the kind is inferred
 * from the transport failure instead.
 */
enum class PlaybackErrorKind {
    /** HTTP 503: the server is at its transcode limit. Retry usually works. */
    BUSY,

    /** HTTP 404/410: the file or remote item is not available. */
    UNAVAILABLE,

    /** Network/IO failure reaching the server or the local P2P bridge. */
    NETWORK,

    /** Anything else (decoder error, malformed stream, unknown). */
    GENERIC
}

/**
 * A selectable audio or subtitle track exposed by ExoPlayer. [id] is opaque and
 * only meaningful to [RomeFlixPlayer.selectAudioTrack] /
 * [RomeFlixPlayer.selectSubtitleTrack]; the UI shows [label].
 */
data class TrackInfo(
    val id: String,
    val label: String,
    val language: String? = null,
    val selected: Boolean = false
)

/**
 * A progress point the player emits (~every 10 s while playing, on pause, on end
 * and on release). The UI persists it via the repository — the player never
 * touches the network for progress. Values are whole seconds, matching the
 * server's `POST /progress` contract.
 */
data class ProgressReport(
    val itemId: String,
    val positionSeconds: Int,
    val durationSeconds: Int
)

/**
 * The full snapshot the UI renders. Position/duration are in seconds on the
 * *virtual* timeline: for remux/transcode/mesh they are `offset + player clock`,
 * so the seek bar always spans the whole item even though ExoPlayer only sees
 * the current server-side segment.
 */
data class PlayerUiState(
    val status: PlaybackStatus = PlaybackStatus.IDLE,
    val isPlaying: Boolean = false,
    /** Main line: show name for an episode, otherwise the title. */
    val title: String = "",
    /** Secondary line: "T{season} E{episode} · {title}" for episodes, else year. */
    val subtitle: String? = null,
    val positionSeconds: Double = 0.0,
    val durationSeconds: Double = 0.0,
    /** How far ExoPlayer has buffered (native modes only; 0 on the virtual timeline). */
    val bufferedSeconds: Double = 0.0,
    /** True when seeking reloads the stream URL with `?start=N` instead of a native seek. */
    val virtualTimeline: Boolean = false,
    /** Mode the server advertised via `X-RomeFlix-Mode` (UNKNOWN for P2P direct). */
    val mode: StreamMode = StreamMode.UNKNOWN,
    /** True for P2P/mesh playback (server `mesh` mode or a [PlaybackSource.MeshDirect]). */
    val isMesh: Boolean = false,
    /** Mesh buffering: the UI shows a "Cargando de la red…" hint while this is true. */
    val networkLoading: Boolean = false,
    val quality: Quality = Quality.DEFAULT,
    /** Quality only applies to server transcode/remux; hidden for direct and mesh. */
    val qualitySelectorAvailable: Boolean = false,
    val availableQualities: List<Quality> = Quality.entries.toList(),
    val audioTracks: List<TrackInfo> = emptyList(),
    val subtitleTracks: List<TrackInfo> = emptyList(),
    /** True when a subtitle track is currently selected. */
    val subtitlesEnabled: Boolean = false,
    val volume: Float = 1f,
    val muted: Boolean = false,
    val hasNext: Boolean = false,
    val error: PlaybackErrorKind? = null,
    /** HTTP status behind [error] when known (e.g. 503), for richer copy. */
    val errorStatus: Int? = null
)

/** One-shot signals the UI reacts to (navigation), distinct from the observable state. */
sealed interface PlayerEvent {
    /**
     * The user asked for the next episode. The UI resolves a [PlaybackSource] for
     * [next] (e.g. via `TvDependencies.resolvePlayback`) and calls
     * [RomeFlixPlayer.load] again.
     */
    data class PlayNextRequested(val next: Card) : PlayerEvent
}

/**
 * Integration seam with the `p2p/` module. For a [PlaybackSource.MeshDirect] the
 * player asks this resolver for a local, Range-capable HTTP URL served by the
 * jlibtorrent → NanoHTTPD bridge (`127.0.0.1:<port>`), then plays it natively.
 *
 * Implemented by the P2P engine and wired in by `di/AppContainer` when it builds
 * the player. When absent, mesh-direct playback fails cleanly with
 * [PlaybackErrorKind.UNAVAILABLE] instead of crashing.
 */
fun interface MeshStreamResolver {
    /**
     * Return a playable `http://127.0.0.1:.../…` URL for [source], starting the
     * torrent and the local server if needed. Runs on an IO dispatcher; may
     * suspend while the bridge comes up. Throwing is treated as a network error.
     */
    suspend fun localStreamUrl(source: PlaybackSource.MeshDirect): String
}
