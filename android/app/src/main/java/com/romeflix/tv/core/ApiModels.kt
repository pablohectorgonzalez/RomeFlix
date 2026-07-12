package com.romeflix.tv.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

/**
 * Data-transfer objects for the RomeFlix server REST API (base
 * `http://<host>[:80]/api`). Every field the server may omit is nullable or has a
 * default so the shared [kotlinx.serialization.json.Json] instance (configured
 * with ignoreUnknownKeys + coerceInputValues in AppContainer) never fails on a
 * partial payload. Shapes are calqued from server/src/api.js.
 */

/* ---------------- library ---------------- */

@Serializable
data class LibraryResponse(val rows: List<Row> = emptyList())

@Serializable
data class Row(
    val key: String,
    val title: String,
    val items: List<Card> = emptyList()
)

/**
 * Unified card: covers a local ItemSummary, a grouped show card (type = "show")
 * and a remote mesh entry (category = "mesh"). Only the fields relevant to each
 * variant are populated; the rest stay null/default.
 */
@Serializable
data class Card(
    val id: String,
    val type: String,
    val title: String,
    val year: Int? = null,
    val duration: Double? = null,
    val category: String? = null,
    val show: String? = null,
    val season: Int? = null,
    val episode: Int? = null,
    val progress: Progress? = null,
    // Grouped show card.
    val itemCount: Int? = null,
    val meta: SeriesMeta? = null,
    // TMDB/enrichment projection (server "de88566").
    val metaTitle: String? = null,
    val metaYear: Int? = null,
    val tmdbRating: Double? = null,
    val metaSource: String? = null,
    val genres: List<String> = emptyList(),
    val hasArt: Boolean = false,
    // Mesh (remote) entry.
    val nodeName: String? = null,
    val node8: String? = null,
    val hasThumb: Boolean = false
) {
    val isShow: Boolean get() = type == "show"
    val isMesh: Boolean get() = category == "mesh" || node8 != null
}

@Serializable
data class Progress(
    val position: Double,
    val duration: Double? = null
)

@Serializable
data class SeriesMeta(
    val title: String? = null,
    val overview: String = "",
    val genres: List<String> = emptyList(),
    val tmdbRating: Double? = null,
    val source: String? = null,
    val poster: Boolean = false,
    val backdrop: Boolean = false,
    val posterItemId: String? = null,
    val backdropItemId: String? = null
)

/* ---------------- status ---------------- */

@Serializable
data class Status(
    val name: String,
    val version: String,
    val mode: String,
    val scanning: Boolean = false,
    val drives: List<Drive> = emptyList(),
    val itemCount: Int = 0,
    val metadata: MetaStatus? = null,
    val mesh: MeshStatus? = null
)

@Serializable
data class Drive(
    val path: String,
    val label: String,
    val totalBytes: Long = 0,
    val freeBytes: Long = 0
)

@Serializable
data class MetaStatus(
    val enabled: Boolean = false,
    val provider: String? = null,
    val hasKey: Boolean = false,
    // Opaque enrichment progress snapshot; shape is server-internal so it is kept
    // as a raw JSON element rather than a typed model.
    val state: JsonElement? = null
)

/* ---------------- item detail, shows, search ---------------- */

/**
 * `GET /items/:id`. This is the full library item spread onto the response plus
 * `resumePosition`. For a remote id (`mesh:<node8>:<shareId>`) it is the shape
 * returned by the mesh companion's getRemoteItem. Every field is optional so a
 * local movie, a local episode and a remote item all deserialize cleanly.
 */
@Serializable
data class ItemDetail(
    val id: String,
    val type: String? = null,
    val title: String,
    val year: Int? = null,
    val duration: Double? = null,
    val category: String? = null,
    val show: String? = null,
    val season: Int? = null,
    val episode: Int? = null,
    val width: Int? = null,
    val height: Int? = null,
    val container: String? = null,
    val vcodec: String? = null,
    val acodec: String? = null,
    val size: Long? = null,
    val length: Long? = null,
    val resumePosition: Double? = null,
    val meta: ItemMeta? = null,
    // Enrichment projection that may ride along on a summary-shaped payload.
    val tmdbRating: Double? = null,
    val metaSource: String? = null,
    val genres: List<String> = emptyList(),
    val hasArt: Boolean = false,
    // Mesh (remote) item.
    val node8: String? = null,
    val nodeName: String? = null,
    val shareId: String? = null,
    val infoHash: String? = null,
    val name: String? = null,
    val hasThumb: Boolean = false
) {
    val isMesh: Boolean get() = node8 != null || shareId != null
}

/**
 * Per-item enrichment metadata (server enricher). Distinct from [SeriesMeta],
 * which is the show-level projection. Fields default so a `status != "ok"` meta
 * or a partial one never breaks decoding.
 */
@Serializable
data class ItemMeta(
    val source: String? = null,
    val status: String? = null,
    val tmdbId: Int? = null,
    val seriesTmdbId: Int? = null,
    val imdbId: String? = null,
    val title: String? = null,
    val year: Int? = null,
    val overview: String = "",
    val genres: List<String> = emptyList(),
    val tmdbRating: Double? = null,
    val poster: Boolean = false,
    val backdrop: Boolean = false
)

@Serializable
data class ShowDetail(
    val title: String,
    val seasons: List<Season> = emptyList(),
    val meta: SeriesMeta? = null
)

@Serializable
data class Season(
    val season: Int,
    val seasonName: String? = null,
    val episodes: List<Card> = emptyList()
)

@Serializable
data class SearchResponse(val items: List<Card> = emptyList())

/* ---------------- profiles ---------------- */

@Serializable
data class Profile(
    val id: String,
    val name: String,
    val avatar: String = "🙂", // 🙂 (server default)
    val createdAt: String? = null
)

@Serializable
data class ProfilesResponse(val profiles: List<Profile> = emptyList())

/** POST /profiles body. */
@Serializable
data class CreateProfileRequest(
    val name: String,
    val avatar: String? = null
)

/* ---------------- progress ---------------- */

/**
 * A single stored progress entry. `GET /progress?profile=<id>` returns a raw map
 * `{ itemId: ProgressEntry }`, so callers deserialize `Map<String, ProgressEntry>`.
 */
@Serializable
data class ProgressEntry(
    val position: Double,
    val duration: Double? = null,
    val updatedAt: String? = null
)

/** POST /progress body. */
@Serializable
data class ProgressUpdate(
    val profile: String,
    val item: String,
    val position: Double,
    val duration: Double
)

/* ---------------- generic ---------------- */

/** `{ "ok": true }` acknowledgements (POST/DELETE endpoints). */
@Serializable
data class OkResponse(val ok: Boolean = false)

/** `{ "error": "mensaje" }` — every server error body. */
@Serializable
data class ApiError(val error: String = "")

/** `POST /scan` and `POST /metadata/refresh` acknowledgement. */
@Serializable
data class StartedResponse(
    val started: Boolean = false
)
