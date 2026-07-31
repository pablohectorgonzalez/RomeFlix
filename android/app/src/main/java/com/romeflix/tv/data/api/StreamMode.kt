package com.romeflix.tv.data.api

/**
 * Playback mode the server selects for a given item, advertised on the
 * `X-RomeFlix-Mode` response header of GET /stream/:id (direct | remux |
 * transcode | mesh). The client reads it with a HEAD probe before building the
 * ExoPlayer MediaItem.
 *
 * `direct` supports native byte-range seeking, and `mesh` behaves the same way:
 * the peerflix-backed stream the Pi proxies honours Range and IGNORES `?start`
 * (see server/src/mesh.js `proxyStream`), so seeking is native with the catalog
 * `duration` as the length — identical to the web player, which treats mesh as
 * `direct` (web/js/player.js). Every other mode (`remux`, `transcode`, and an
 * unknown/unavailable header) uses the virtual timeline, where a seek reloads
 * the stream URL with `?start=N` and the offset is added to the player clock.
 * Consumed by both this data layer and `player/RomeFlixPlayer`.
 */
enum class StreamMode(val wire: String) {
    DIRECT("direct"),
    REMUX("remux"),
    TRANSCODE("transcode"),
    MESH("mesh"),
    HLS("hls"),
    UNKNOWN("unknown");

    /** True when the player must drive a virtual timeline instead of native seek.
     *  HLS seeks natively too: ExoPlayer requests the segments it needs. */
    val usesVirtualTimeline: Boolean
        get() = this != DIRECT && this != MESH && this != HLS

    companion object {
        /** Response header the server sets (mirrors RomeFlixConstants.MODE_HEADER). */
        const val HEADER = "X-RomeFlix-Mode"

        /** Parse a header value; anything unrecognised (or null) → [UNKNOWN]. */
        fun fromHeader(value: String?): StreamMode {
            val v = value?.trim()?.lowercase().orEmpty()
            return entries.firstOrNull { it.wire == v } ?: UNKNOWN
        }
    }
}
