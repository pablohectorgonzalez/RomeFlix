package com.romeflix.tv.ui.tv.model

import com.romeflix.tv.core.Card
import com.romeflix.tv.ui.tv.TvDependencies

/**
 * UI-facing DTOs owned by the TV module. They keep `ui/tv` decoupled from the
 * concrete repository/prefs/discovery types in `data/`: the `AppContainer`
 * adapter maps its internal types onto these when it implements
 * [com.romeflix.tv.ui.tv.TvDependencies].
 */

/** A RomeFlix server the client can talk to (discovered by mDNS or added by hand). */
data class TvServer(
    val name: String,
    val host: String,
    val port: Int,
    val baseUrl: String,
) {
    companion object {
        /** Build a `http://host[:port]/api` base URL from a host and port. */
        fun fromHostPort(name: String, host: String, port: Int): TvServer {
            val cleanHost = host.trim().removePrefix("http://").removePrefix("https://").trimEnd('/')
            val cleanPort = if (port <= 0) 80 else port
            val authority = if (cleanPort == 80) cleanHost else "$cleanHost:$cleanPort"
            return TvServer(
                name = name.ifBlank { cleanHost },
                host = cleanHost,
                port = cleanPort,
                baseUrl = "http://$authority/api",
            )
        }
    }
}

/** A viewing profile (avatar is an emoji). */
data class TvProfile(
    val id: String,
    val name: String,
    val avatar: String,
)

/** A directly-subscribed P2P mesh node (jlibtorrent), independent of any server. */
data class TvMeshNode(
    val id: String,
    val name: String,
    val itemCount: Int? = null,
    val online: Boolean = false,
)

/**
 * A card ready to render on TV: the raw [Card] plus resolved image URLs. The id
 * is namespaced by its row so the same media appearing in two rows never
 * produces duplicate lazy-list keys.
 */
data class TvCardItem(
    val id: String,
    val card: Card,
    val imageUrl: String?,
    val backdropUrl: String?,
) {
    val title: String get() = card.title
    val isShow: Boolean get() = card.type == "show"
    val isMesh: Boolean get() = card.category == "mesh" || card.node8 != null || card.nodeName != null
    val nodeName: String? get() = card.nodeName

    /** Poster art if present, otherwise a thumbnail, otherwise null (placeholder). */
    val rating: Double? get() = card.tmdbRating ?: card.meta?.tmdbRating
    val ratingSource: String? get() = card.metaSource ?: card.meta?.source
    val genres: List<String> get() = card.genres.ifEmpty { card.meta?.genres ?: emptyList() }
    val overview: String get() = card.meta?.overview.orEmpty()

    /** Fraction watched in [0,1], or null when there is no resumable progress. */
    val progressFraction: Float?
        get() {
            val p = card.progress ?: return null
            val dur = p.duration ?: card.duration ?: return null
            if (dur <= 0.0) return null
            return (p.position / dur).coerceIn(0.0, 1.0).toFloat()
        }
}

/** The raw item id (mesh ids and `show:` cards keep their namespaced prefix). */
val TvCardItem.rawId: String get() = card.id

/** Slug for `show:<slug>` cards, or null for non-show cards. */
fun Card.showSlug(): String? = if (type == "show") id.removePrefix("show:") else null

/**
 * Map a server [Card] to a [TvCardItem], resolving poster/backdrop URLs through
 * the dependency seam. [baseUrl] is null for pure-P2P items with no server to
 * serve art, in which case images fall back to the placeholder.
 */
fun Card.toTvItem(rowKey: String, baseUrl: String?, deps: TvDependencies): TvCardItem {
    val posterId = meta?.posterItemId ?: id
    val backdropId = meta?.backdropItemId ?: id
    val poster = when {
        baseUrl == null -> null
        hasArt || meta?.poster == true -> deps.posterUrl(baseUrl, posterId)
        hasThumb -> deps.thumbUrl(baseUrl, id)
        else -> null
    }
    val backdrop = when {
        baseUrl == null -> null
        meta?.backdrop == true || hasArt -> deps.backdropUrl(baseUrl, backdropId)
        hasThumb -> deps.thumbUrl(baseUrl, id)
        else -> null
    }
    return TvCardItem(id = "$rowKey:$id", card = this, imageUrl = poster, backdropUrl = backdrop)
}

/**
 * Slug for a show title, byte-identical to the server's `scanner.slugify`:
 * NFD-normalize, strip diacritics, lowercase, collapse non-alphanumerics to '-',
 * trim dashes. Used to build `/shows/:slug` requests for next-episode lookup.
 */
fun romeflixSlugify(text: String): String {
    val normalized = java.text.Normalizer
        .normalize(text, java.text.Normalizer.Form.NFD)
        .replace(Regex("[\\u0300-\\u036f]"), "")
        .lowercase()
    val slug = normalized
        .replace(Regex("[^a-z0-9]+"), "-")
        .replace(Regex("^-+|-+$"), "")
    return slug.ifEmpty { "sin-titulo" }
}

/** Human label for a metadata source id (tmdb/mal/anilist/jikan). */
fun ratingSourceLabel(source: String?): String? = when (source?.lowercase()) {
    null, "" -> null
    "tmdb" -> "TMDB"
    "mal", "myanimelist", "jikan" -> "MAL"
    "anilist" -> "AniList"
    else -> source.uppercase()
}

/** Format a duration in seconds as e.g. "1 h 42 min" or "42 min". */
fun formatDuration(seconds: Double?): String? {
    if (seconds == null || seconds <= 0.0) return null
    val total = seconds.toLong()
    val h = total / 3600
    val m = (total % 3600) / 60
    return when {
        h > 0 && m > 0 -> "$h h $m min"
        h > 0 -> "$h h"
        else -> "${m.coerceAtLeast(1)} min"
    }
}

/** Compact meta line for a card: "2024  ·  1 h 42 min  ·  8 episodios". */
fun TvCardItem.subtitleLine(): String {
    val parts = mutableListOf<String>()
    card.year?.let { parts += it.toString() }
    formatDuration(card.duration)?.let { parts += it }
    if (isShow) card.itemCount?.let { parts += if (it == 1) "1 episodio" else "$it episodios" }
    return parts.joinToString("   ·   ")
}
