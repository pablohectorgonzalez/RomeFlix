package com.romeflix.tv.data.api

import com.romeflix.tv.core.RomeFlixConstants

/**
 * URL construction for the endpoints ExoPlayer and Coil fetch directly (the byte
 * stream and the artwork). Thin normalisation over the shared builders in
 * [RomeFlixConstants]: those require a base URL that already ends in `/api/`,
 * whereas callers here may pass a bare origin, ".../api" or ".../api/". This
 * object accepts any of those forms.
 *
 * Item ids are 12-hex local ids or `mesh:<node8>:<shareId>` (colons, no slashes)
 * — both are valid single path segments, left intact in the URL.
 */
object MediaUrls {

    /** Normalise any server base into an API base ending in `/api/`. */
    fun apiBase(baseUrl: String): String {
        val trimmed = baseUrl.trim().trimEnd('/')
        val withApi = if (trimmed.endsWith("/" + RomeFlixConstants.API_PATH)) trimmed else "$trimmed/${RomeFlixConstants.API_PATH}"
        return "$withApi/"
    }

    /** Playable stream URL, with optional resume offset and transcode quality. */
    fun stream(baseUrl: String, itemId: String, startSeconds: Double = 0.0, quality: String = "max"): String =
        RomeFlixConstants.streamUrl(apiBase(baseUrl), itemId, startSeconds, quality)

    /** HLS master playlist for adaptive (ABR) playback of a server item. */
    fun hlsMaster(baseUrl: String, itemId: String): String =
        RomeFlixConstants.hlsMasterUrl(apiBase(baseUrl), itemId)

    fun poster(baseUrl: String, itemId: String): String =
        RomeFlixConstants.posterUrl(apiBase(baseUrl), itemId)

    fun backdrop(baseUrl: String, itemId: String): String =
        RomeFlixConstants.backdropUrl(apiBase(baseUrl), itemId)

    fun thumb(baseUrl: String, itemId: String): String =
        RomeFlixConstants.thumbUrl(apiBase(baseUrl), itemId)
}
