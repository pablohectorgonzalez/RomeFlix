package com.romeflix.tv.ui.common

import com.romeflix.tv.core.Card
import com.romeflix.tv.core.Progress
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Small, pure formatting helpers shared by phone and TV UI. Kept free of
 * Compose so they can be unit-tested and reused anywhere.
 */

/** Human runtime from a duration in seconds, e.g. 6120.0 -> "1h 42m", 480.0 -> "8m". */
fun formatRuntime(seconds: Double?): String? {
    if (seconds == null || seconds <= 0) return null
    val total = seconds.roundToInt()
    val hours = total / 3600
    val minutes = (total % 3600) / 60
    return if (hours > 0) "${hours}h ${minutes}m" else "${minutes}m"
}

/** One-decimal rating, locale-stable, e.g. 7.8 -> "7.8". */
fun formatRating(rating: Double): String = String.format(Locale.US, "%.1f", rating)

/**
 * Display label for a metadata source. The server sends TMDB for films/series
 * and MAL/AniList (via Jikan) for anime. Returns null when there is nothing to
 * label so callers can omit the tag entirely.
 */
fun ratingSourceLabel(source: String?): String? = when (source?.lowercase(Locale.US)) {
    null, "" -> null
    "tmdb" -> "TMDB"
    "mal", "jikan", "myanimelist" -> "MAL"
    "anilist" -> "AniList"
    "imdb" -> "IMDb"
    else -> source.uppercase(Locale.US)
}

/**
 * Watch-progress as a 0f..1f fraction, or null when there is nothing to show.
 * Falls back to [fallbackDuration] (the item's own runtime) when the saved
 * progress entry has no duration of its own.
 */
fun progressFraction(progress: Progress?, fallbackDuration: Double? = null): Float? {
    if (progress == null) return null
    val duration = progress.duration ?: fallbackDuration ?: return null
    if (duration <= 0) return null
    return (progress.position / duration).coerceIn(0.0, 1.0).toFloat()
}

/**
 * Compact subtitle for a media card: episode count for series cards, otherwise
 * the year (falling back to the enriched meta year). Empty -> null.
 */
fun cardSubtitle(card: Card): String? = when {
    card.type == "show" && card.itemCount != null ->
        if (card.itemCount == 1) "1 episodio" else "${card.itemCount} episodios"
    card.year != null -> card.year.toString()
    else -> null
}

/** Rating shown on a card: item-level TMDB rating, else the series meta rating. */
fun cardRating(card: Card): Double? = card.tmdbRating ?: card.meta?.tmdbRating

/** Source label for a card's rating (item source first, then series meta). */
fun cardRatingSource(card: Card): String? = card.metaSource ?: card.meta?.source

/** Joins non-blank parts with a middle dot, e.g. "2021 · 1h 42m · TMDB 7.8". */
fun dotSeparated(vararg parts: String?): String =
    parts.filter { !it.isNullOrBlank() }.joinToString(" · ")
