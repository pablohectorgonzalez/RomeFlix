package com.romeflix.tv.ui.common

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.romeflix.tv.core.Card
import com.romeflix.tv.ui.theme.RfxBackground
import com.romeflix.tv.ui.theme.RfxOnBackground
import com.romeflix.tv.ui.theme.RfxOnSurfaceVariant

/**
 * Vertical gradient that fades a backdrop into the page background at the
 * bottom (and darkens the top a touch for legible overlaid text). Reusable as
 * an overlay on any [BackdropImage].
 */
fun bottomScrimBrush(): Brush = Brush.verticalGradient(
    0.0f to RfxBackground.copy(alpha = 0.35f),
    0.45f to RfxBackground.copy(alpha = 0.0f),
    0.80f to RfxBackground.copy(alpha = 0.75f),
    1.0f to RfxBackground,
)

/**
 * Hero banner: full-width backdrop, gradient scrim and overlaid title / meta /
 * genres with a primary action. Shared by phone Home and Detail; TV can reuse
 * it or supply its own. [meta] is a pre-built dot-separated line (year · runtime
 * · rating) and [content] lets callers append extra controls under the button.
 */
@Composable
fun HeroBanner(
    backdropUrl: String?,
    title: String,
    modifier: Modifier = Modifier,
    overview: String? = null,
    meta: String? = null,
    genres: List<String> = emptyList(),
    primaryLabel: String = "Reproducir",
    onPrimary: () -> Unit = {},
    content: @Composable (() -> Unit)? = null,
) {
    Box(modifier = modifier.fillMaxWidth()) {
        BackdropImage(
            url = backdropUrl,
            contentDescription = title,
            modifier = Modifier.fillMaxSize(),
        )
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(bottomScrimBrush()),
        )
        Column(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                text = title,
                color = RfxOnBackground,
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (meta != null) {
                Text(
                    text = meta,
                    color = RfxOnSurfaceVariant,
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
            if (genres.isNotEmpty()) {
                Text(
                    text = genres.joinToString(" · "),
                    color = RfxOnSurfaceVariant,
                    style = MaterialTheme.typography.labelMedium,
                )
            }
            if (overview != null) {
                Text(
                    text = overview,
                    color = RfxOnSurfaceVariant,
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = 560.dp),
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                PrimaryButton(label = primaryLabel, glyph = "▶", onClick = onPrimary)
                content?.invoke()
            }
        }
    }
}

/** Convenience: build a hero straight from a home [Card] (uses its enriched meta). */
@Composable
fun HeroBanner(
    card: Card,
    backdropUrl: String?,
    modifier: Modifier = Modifier,
    primaryLabel: String = "Reproducir",
    onPrimary: () -> Unit = {},
    content: @Composable (() -> Unit)? = null,
) {
    val rating = cardRating(card)?.let { "${ratingSourceLabel(cardRatingSource(card)) ?: ""} ${formatRating(it)}".trim() }
    val meta = dotSeparated(
        card.year?.toString(),
        formatRuntime(card.duration),
        rating,
    ).ifBlank { null }
    HeroBanner(
        backdropUrl = backdropUrl,
        title = card.meta?.title ?: card.title,
        modifier = modifier,
        overview = card.meta?.overview?.ifBlank { null },
        meta = meta,
        genres = card.genres.ifEmpty { card.meta?.genres ?: emptyList() },
        primaryLabel = primaryLabel,
        onPrimary = onPrimary,
        content = content,
    )
}
