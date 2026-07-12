package com.romeflix.tv.ui.common

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.romeflix.tv.core.Card
import com.romeflix.tv.ui.theme.RfxCardShape
import com.romeflix.tv.ui.theme.RfxOnBackground
import com.romeflix.tv.ui.theme.RfxOnSurfaceVariant

/** Default poster width for a media card; rows and grids can override it. */
val MediaCardWidth: Dp = 132.dp

/**
 * The core catalog tile, reused verbatim by phone and TV. Renders a 2:3 poster
 * (Coil, with initials fallback), a red watch-progress bar, a labelled rating
 * badge and — for items shared over the mesh — a node insignia. Grows and draws
 * a focus ring while focused (D-pad on TV; inert on touch).
 *
 * The caller resolves [posterUrl] (via the data layer's URL helper for local
 * items, or the mesh thumb URL for remote ones) so this component never touches
 * the repositories.
 */
@Composable
fun MediaCard(
    card: Card,
    posterUrl: String?,
    modifier: Modifier = Modifier,
    cardWidth: Dp = MediaCardWidth,
    onClick: () -> Unit = {},
) {
    var focused by remember { mutableStateOf(false) }
    val fraction = progressFraction(card.progress, card.duration)
    val rating = cardRating(card)
    val ratingSource = cardRatingSource(card)
    val subtitle = cardSubtitle(card)

    Column(
        modifier = modifier
            .width(cardWidth)
            .focusScale(onFocusChanged = { focused = it })
            .clickable(onClick = onClick),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .clip(RfxCardShape),
        ) {
            PosterImage(
                url = posterUrl,
                contentDescription = card.title,
                fallbackTitle = card.title,
                modifier = Modifier.fillMaxSize(),
            )

            card.nodeName?.let { node ->
                NodeBadge(
                    nodeName = node,
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .padding(6.dp),
                )
            }

            if (rating != null) {
                RatingBadge(
                    rating = rating,
                    source = ratingSource,
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(6.dp),
                )
            }

            if (fraction != null) {
                ProgressBarThin(
                    fraction = fraction,
                    modifier = Modifier.align(Alignment.BottomCenter),
                )
            }

            if (focused) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .border(BorderStroke(2.dp, RfxOnBackground), RfxCardShape),
                )
            }
        }

        Text(
            text = card.title,
            color = if (focused) RfxOnBackground else RfxOnSurfaceVariant,
            style = MaterialTheme.typography.bodySmall,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = 6.dp),
        )
        if (subtitle != null) {
            Text(
                text = subtitle,
                color = RfxOnSurfaceVariant.copy(alpha = 0.7f),
                style = MaterialTheme.typography.labelSmall,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
