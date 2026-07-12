@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalTvFoundationApi::class)

package com.romeflix.tv.ui.tv.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.unit.dp
import androidx.tv.foundation.ExperimentalTvFoundationApi
import androidx.tv.foundation.PivotOffsets
import androidx.tv.foundation.lazy.list.TvLazyRow
import androidx.tv.foundation.lazy.list.itemsIndexed
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.romeflix.tv.ui.tv.model.TvCardItem
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors

/** Horizontal edge padding shared by rows and the hero so content lines up. */
val TvContentPadding = 48.dp

/**
 * A titled, D-pad-navigable row of [TvMediaCard]s. Cards keep a comfortable
 * pivot offset from the left edge so the focused item settles a short way in
 * rather than snapping to the screen edge.
 */
@Composable
fun TvMediaRow(
    title: String,
    items: List<TvCardItem>,
    onCardClick: (TvCardItem) -> Unit,
    modifier: Modifier = Modifier,
    onCardFocused: (TvCardItem) -> Unit = {},
    firstItemFocusRequester: FocusRequester? = null,
) {
    if (items.isEmpty()) return
    Column(modifier) {
        Text(
            title,
            style = MaterialTheme.typography.titleMedium,
            color = RomeFlixTvColors.OnBackground,
            modifier = Modifier.padding(start = TvContentPadding, bottom = 12.dp),
        )
        TvLazyRow(
            contentPadding = PaddingValues(horizontal = TvContentPadding),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            pivotOffsets = PivotOffsets(parentFraction = 0.08f),
        ) {
            itemsIndexed(items = items, key = { _, it -> it.id }) { index, item ->
                TvMediaCard(
                    item = item,
                    onClick = { onCardClick(item) },
                    onFocused = onCardFocused,
                    focusRequester = if (index == 0) firstItemFocusRequester else null,
                )
            }
        }
    }
}
