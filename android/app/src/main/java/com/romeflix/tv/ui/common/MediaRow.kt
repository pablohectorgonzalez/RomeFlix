package com.romeflix.tv.ui.common

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.romeflix.tv.core.Card
import com.romeflix.tv.ui.theme.RfxOnBackground

/** Section header used above rows and content sections. */
@Composable
fun SectionHeader(
    title: String,
    modifier: Modifier = Modifier,
) {
    Text(
        text = title,
        color = RfxOnBackground,
        style = MaterialTheme.typography.titleMedium,
        modifier = modifier.padding(horizontal = 16.dp, vertical = 8.dp),
    )
}

/**
 * Horizontal, laterally scrolling row of [MediaCard]s under a section header.
 * Renders nothing when [items] is empty so callers can list every possible row
 * without guarding each one. Shared by phone and TV; TV supplies focus-driven
 * scrolling for free through the underlying [LazyRow].
 *
 * @param posterUrl resolves the poster URL for each card (data layer helper).
 * @param onItemClick invoked with the tapped/selected card.
 */
@Composable
fun MediaRow(
    title: String,
    items: List<Card>,
    posterUrl: (Card) -> String?,
    modifier: Modifier = Modifier,
    contentPadding: PaddingValues = PaddingValues(horizontal = 16.dp),
    cardWidth: androidx.compose.ui.unit.Dp = MediaCardWidth,
    onItemClick: (Card) -> Unit,
) {
    if (items.isEmpty()) return
    Column(modifier = modifier.fillMaxWidth()) {
        SectionHeader(title)
        LazyRow(
            contentPadding = contentPadding,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(items = items, key = { it.id }) { card ->
                MediaCard(
                    card = card,
                    posterUrl = posterUrl(card),
                    cardWidth = cardWidth,
                    onClick = { onItemClick(card) },
                )
            }
        }
    }
}
