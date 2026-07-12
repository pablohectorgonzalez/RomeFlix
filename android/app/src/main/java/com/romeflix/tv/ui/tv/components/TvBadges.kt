@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.romeflix.tv.ui.tv.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.romeflix.tv.ui.tv.model.ratingSourceLabel
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors

/** Star rating pill, e.g. "★ 8.4". When [compact] is false the source label shows too. */
@Composable
fun TvRatingBadge(
    rating: Double,
    source: String?,
    modifier: Modifier = Modifier,
    compact: Boolean = true,
) {
    val label = ratingSourceLabel(source)
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(6.dp))
            .background(RomeFlixTvColors.Scrim)
            .padding(horizontal = 8.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("★", style = MaterialTheme.typography.labelSmall, color = RomeFlixTvColors.RatingGold)
        Text(
            "  ${formatRating(rating)}",
            style = MaterialTheme.typography.labelMedium,
            color = RomeFlixTvColors.OnSurface,
        )
        if (!compact && label != null) {
            Text(
                "  $label",
                style = MaterialTheme.typography.labelSmall,
                color = RomeFlixTvColors.Muted,
            )
        }
    }
}

private fun formatRating(rating: Double): String {
    val rounded = (rating * 10).toLong() / 10.0
    return if (rounded == rounded.toLong().toDouble()) "${rounded.toLong()}.0" else rounded.toString()
}

/** Small pill identifying an item that came from a P2P mesh node. */
@Composable
fun MeshBadge(nodeName: String?, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(6.dp))
            .background(RomeFlixTvColors.Scrim)
            .padding(horizontal = 8.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("⇄", style = MaterialTheme.typography.labelMedium, color = RomeFlixTvColors.MeshTint)
        if (!nodeName.isNullOrBlank()) {
            Text(
                "  $nodeName",
                style = MaterialTheme.typography.labelSmall,
                color = RomeFlixTvColors.OnSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** Red resume-progress strip pinned to the bottom of a poster. */
@Composable
fun ProgressStrip(fraction: Float, modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(4.dp)
            .background(RomeFlixTvColors.ProgressTrack),
    ) {
        Box(
            Modifier
                .fillMaxWidth(fraction.coerceIn(0f, 1f))
                .height(4.dp)
                .background(RomeFlixTvColors.Accent),
        )
    }
}

/** Poster fallback when no art/thumbnail exists: title over a subtle gradient. */
@Composable
fun PlaceholderPoster(title: String, modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(RomeFlixTvColors.SurfaceVariant, RomeFlixTvColors.Surface),
                ),
            ),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            title,
            style = MaterialTheme.typography.titleSmall,
            color = RomeFlixTvColors.Muted,
            textAlign = TextAlign.Center,
            maxLines = 3,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(12.dp),
        )
    }
}
