package com.romeflix.tv.ui.common

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.romeflix.tv.ui.theme.RfxAccent
import com.romeflix.tv.ui.theme.RfxOnBackground
import com.romeflix.tv.ui.theme.RfxOnSurfaceVariant
import com.romeflix.tv.ui.theme.RfxPillShape
import com.romeflix.tv.ui.theme.RfxProgressTrack
import com.romeflix.tv.ui.theme.RfxRatingStar
import com.romeflix.tv.ui.theme.RfxScrim

/**
 * Rating pill with its source labelled, e.g. "★ 7.8 TMDB" or "★ 8.1 MAL".
 * Labelling the source is a hard requirement of the contract so anime (MAL)
 * and film/series (TMDB) scores are never confused.
 */
@Composable
fun RatingBadge(
    rating: Double,
    source: String?,
    modifier: Modifier = Modifier,
) {
    val label = ratingSourceLabel(source)
    Row(
        modifier = modifier
            .clip(RfxPillShape)
            .background(RfxScrim)
            .padding(horizontal = 6.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Text("★", color = RfxRatingStar, fontSize = 11.sp)
        Text(
            text = formatRating(rating),
            color = RfxOnBackground,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
        )
        if (label != null) {
            Text(label, color = RfxOnSurfaceVariant, fontSize = 10.sp)
        }
    }
}

/**
 * Mesh-node insignia shown on items shared over the P2P network. The accent
 * pill plus the node name tells the user this title streams from a peer rather
 * than the local server.
 */
@Composable
fun NodeBadge(
    nodeName: String,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .clip(RfxPillShape)
            .background(RfxAccent)
            .padding(horizontal = 6.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Text("⇆", color = RfxOnBackground, fontSize = 10.sp)
        Text(
            text = nodeName,
            color = RfxOnBackground,
            fontSize = 10.sp,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/**
 * Thin red watch-progress bar. [fraction] is 0f..1f. Rendered on the bottom
 * edge of a media card and on the detail "Reanudar" affordance.
 */
@Composable
fun ProgressBarThin(
    fraction: Float,
    modifier: Modifier = Modifier,
) {
    @Suppress("DEPRECATION")
    LinearProgressIndicator(
        progress = fraction.coerceIn(0f, 1f),
        modifier = modifier
            .fillMaxWidth()
            .height(3.dp),
        color = RfxAccent,
        trackColor = RfxProgressTrack,
    )
}
