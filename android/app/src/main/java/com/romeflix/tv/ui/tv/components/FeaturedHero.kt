@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.romeflix.tv.ui.tv.components

import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.background
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import com.romeflix.tv.ui.tv.model.TvCardItem
import com.romeflix.tv.ui.tv.model.subtitleLine
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors

/** Height of the Home immersive hero header. */
val HeroHeight = 440.dp

/**
 * Immersive "featured" header: a large backdrop that cross-fades as the user
 * moves focus through the rows below, with the focused item's title, meta and
 * synopsis over a left/bottom scrim. Preview-only — playback happens from the
 * detail screen, matching the row-driven immersive pattern.
 */
@Composable
fun FeaturedHero(item: TvCardItem?, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(HeroHeight)) {
        Crossfade(
            targetState = item?.backdropUrl,
            animationSpec = tween(400),
            label = "hero-backdrop",
        ) { url ->
            if (url != null) {
                AsyncImage(
                    model = url,
                    contentDescription = item?.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            } else {
                Box(
                    Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                listOf(RomeFlixTvColors.SurfaceVariant, RomeFlixTvColors.Background),
                            ),
                        ),
                )
            }
        }
        // Left scrim for text legibility.
        Box(
            Modifier
                .fillMaxHeight()
                .width(720.dp)
                .background(
                    Brush.horizontalGradient(
                        listOf(RomeFlixTvColors.Background, RomeFlixTvColors.Background.copy(alpha = 0f)),
                    ),
                ),
        )
        // Bottom scrim so rows blend into the hero.
        Box(
            Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        0.55f to RomeFlixTvColors.Background.copy(alpha = 0f),
                        1f to RomeFlixTvColors.Background,
                    ),
                ),
        )
        if (item != null) {
            Column(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .padding(start = TvContentPadding, bottom = 28.dp, end = TvContentPadding)
                    .widthIn(max = 640.dp),
            ) {
                Text(
                    item.title,
                    style = MaterialTheme.typography.displaySmall,
                    color = RomeFlixTvColors.OnBackground,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(8.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    item.rating?.let { r ->
                        TvRatingBadge(rating = r, source = item.ratingSource, compact = false)
                        Spacer(Modifier.width(12.dp))
                    }
                    val meta = item.subtitleLine()
                    if (meta.isNotBlank()) {
                        Text(
                            meta,
                            style = MaterialTheme.typography.titleSmall,
                            color = RomeFlixTvColors.Muted,
                        )
                    }
                }
                if (item.overview.isNotBlank()) {
                    Spacer(Modifier.height(10.dp))
                    Text(
                        item.overview,
                        style = MaterialTheme.typography.bodyMedium,
                        color = RomeFlixTvColors.OnBackground.copy(alpha = 0.86f),
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}
