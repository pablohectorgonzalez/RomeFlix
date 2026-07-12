package com.romeflix.tv.core

/**
 * Where a title's bytes come from — the hybrid source abstraction the player
 * builds a MediaItem from.
 *
 *  - [Server]     plays through a RomeFlix server `/stream/:id`; the server picks
 *                 direct/remux/transcode/mesh and advertises it via the
 *                 `X-RomeFlix-Mode` header (see [PlaybackMode]).
 *  - [MeshDirect] plays straight from the BitTorrent swarm via the local
 *                 jlibtorrent -> NanoHTTPD bridge, independent of any server.
 */
sealed interface PlaybackSource {
    val startSeconds: Double

    data class Server(
        val baseUrl: String,
        val itemId: String,
        override val startSeconds: Double = 0.0
    ) : PlaybackSource

    data class MeshDirect(
        val infoHash: String,
        val magnet: String,
        override val startSeconds: Double = 0.0
    ) : PlaybackSource
}

/**
 * The playback mode the server chose, read from the `X-RomeFlix-Mode` response
 * header. Only [DIRECT] supports native ExoPlayer (Range) seeking; the rest use
 * a virtual timeline (seek reloads the stream URL with `?start=N`).
 */
enum class PlaybackMode(val header: String) {
    DIRECT("direct"),
    REMUX("remux"),
    TRANSCODE("transcode"),
    MESH("mesh");

    /** True when seeking must reload the URL with a new `start` offset. */
    val usesVirtualTimeline: Boolean get() = this != DIRECT

    companion object {
        /** Parse a header value; defaults to [DIRECT] when absent/unknown. */
        fun fromHeader(value: String?): PlaybackMode {
            val v = value?.trim()?.lowercase().orEmpty()
            return entries.firstOrNull { it.header == v } ?: DIRECT
        }
    }
}

/**
 * Streaming quality requested via `?quality=` on `/stream/:id`. Only meaningful
 * for transcode; direct/remux ignore it. [MAX] asks the server not to downscale.
 */
enum class Quality(val param: String, val labelRes: Int) {
    MAX("max", com.romeflix.tv.R.string.quality_auto),
    P1080("1080", com.romeflix.tv.R.string.quality_1080),
    P720("720", com.romeflix.tv.R.string.quality_720),
    P480("480", com.romeflix.tv.R.string.quality_480);

    companion object {
        val DEFAULT = MAX
        fun fromParam(param: String?): Quality =
            entries.firstOrNull { it.param == param } ?: DEFAULT
    }
}
