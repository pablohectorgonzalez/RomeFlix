@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.romeflix.tv.ui.tv.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors

/**
 * Home top bar: brand wordmark on the left, focusable Search/Settings actions
 * and the active-profile chip on the right. Lives as the first focusable row
 * of the Home column so the D-pad can reach it by scrolling up.
 */
@Composable
fun TvTopBar(
    profileAvatar: String?,
    profileName: String?,
    onSearch: () -> Unit,
    onSettings: () -> Unit,
    onSwitchProfile: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = TvContentPadding, vertical = 20.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            "RomeFlix",
            style = MaterialTheme.typography.headlineSmall,
            color = RomeFlixTvColors.Accent,
        )
        Spacer(Modifier.weight(1f))
        TvSecondaryButton(text = "Buscar", onClick = onSearch, leadingGlyph = "🔍")
        TvSecondaryButton(text = "Ajustes", onClick = onSettings, leadingGlyph = "⚙")
        if (profileName != null) {
            TvSecondaryButton(
                text = profileName,
                onClick = onSwitchProfile,
                leadingGlyph = profileAvatar ?: "👤",
            )
        }
    }
}
