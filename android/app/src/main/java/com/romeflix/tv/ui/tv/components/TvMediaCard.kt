@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.romeflix.tv.ui.tv.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Border
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import com.romeflix.tv.ui.tv.model.TvCardItem
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors

/** Default poster width for Home rows. */
val TvCardWidth = 150.dp

/**
 * A focusable poster card for the 10-foot UI. Scales up and gains an accent
 * border when focused (D-pad); renders poster/thumb art via Coil with a
 * placeholder fallback, plus mesh badge, rating and resume-progress overlays.
 */
@Composable
fun TvMediaCard(
    item: TvCardItem,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    width: androidx.compose.ui.unit.Dp = TvCardWidth,
    onFocused: (TvCardItem) -> Unit = {},
    focusRequester: FocusRequester? = null,
) {
    var focused by remember { mutableStateOf(false) }
    val shape = RoundedCornerShape(10.dp)
    Column(modifier = modifier.width(width)) {
        Card(
            onClick = onClick,
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .let { if (focusRequester != null) it.focusRequester(focusRequester) else it }
                .onFocusChanged {
                    focused = it.isFocused
                    if (it.isFocused) onFocused(item)
                },
            shape = CardDefaults.shape(shape),
            scale = CardDefaults.scale(focusedScale = 1.08f),
            colors = CardDefaults.colors(containerColor = RomeFlixTvColors.Surface),
            border = CardDefaults.border(
                focusedBorder = Border(
                    border = BorderStroke(3.dp, RomeFlixTvColors.Accent),
                    shape = shape,
                ),
            ),
        ) {
            Box(Modifier.fillMaxSize()) {
                if (item.imageUrl != null) {
                    AsyncImage(
                        model = item.imageUrl,
                        contentDescription = item.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize(),
                    )
                } else {
                    PlaceholderPoster(item.title)
                }
                if (item.isMesh) {
                    MeshBadge(
                        nodeName = item.nodeName,
                        modifier = Modifier.align(Alignment.TopStart).padding(6.dp),
                    )
                }
                item.rating?.let { r ->
                    TvRatingBadge(
                        rating = r,
                        source = item.ratingSource,
                        modifier = Modifier.align(Alignment.TopEnd).padding(6.dp),
                    )
                }
                item.progressFraction?.let { f ->
                    ProgressStrip(fraction = f, modifier = Modifier.align(Alignment.BottomCenter))
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            item.title,
            style = MaterialTheme.typography.bodySmall,
            color = if (focused) RomeFlixTvColors.OnSurface else RomeFlixTvColors.Muted,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
