package com.romeflix.tv.data.api

import com.romeflix.tv.core.ItemMeta
import kotlinx.serialization.Serializable

/**
 * Transport DTOs for the few endpoints core/ does not model (the optional
 * metadata-correction routes and the mesh "share an item" body). Every shared
 * shape — LibraryResponse, Card, ItemDetail, Profile, ProgressEntry/Update,
 * Status, Show/SeasonDetail, mesh identity/peers/status, OkResponse,
 * StartedResponse — already lives in `com.romeflix.tv.core` and is reused as-is.
 *
 * All DTOs decode through the shared, lenient [kotlinx.serialization.json.Json]
 * (ignoreUnknownKeys), so unlisted server fields are tolerated.
 */

/* ---------------- metadata (TMDB / AniList correction) ---------------- */

/** POST /metadata/refresh body: whole library, or a single item when id is set. */
@Serializable
data class MetadataRefreshRequest(
    val id: String? = null,
    val force: Boolean = false
)

/** POST /metadata/enabled body. */
@Serializable
data class MetadataEnabledRequest(val enabled: Boolean)

/** GET /items/:id/matches → { candidates: [...] }. */
@Serializable
data class MatchesResponse(val candidates: List<MatchCandidate> = emptyList())

/** One TMDB match candidate (server enricher.matches shape). */
@Serializable
data class MatchCandidate(
    val tmdbId: Int,
    val type: String,
    val title: String,
    val year: Int? = null,
    val posterUrl: String? = null,
    val overview: String = ""
)

/** POST /items/:id/metadata body. `clear` wins; otherwise it is a manual match. */
@Serializable
data class SetMetadataRequest(
    val tmdbId: Int? = null,
    val type: String? = null,
    val lock: Boolean = true,
    val clear: Boolean = false
)

/** POST /items/:id/metadata → { ok, meta }. Reuses core [ItemMeta]. */
@Serializable
data class SetMetadataResponse(
    val ok: Boolean = false,
    val meta: ItemMeta? = null
)

/* ---------------- mesh management (Pi companion) ---------------- */

/** POST /mesh/shares body: ask the server's node to seed a local item. */
@Serializable
data class ShareItemRequest(val itemId: String)
