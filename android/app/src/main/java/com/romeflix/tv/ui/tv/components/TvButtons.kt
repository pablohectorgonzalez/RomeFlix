@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.romeflix.tv.ui.tv.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Text
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors

/**
 * Request focus once when this composable enters composition. Use for the
 * primary action of a screen so the D-pad starts somewhere sensible.
 */
@Composable
fun RequestInitialFocus(focusRequester: FocusRequester) {
    LaunchedEffect(focusRequester) {
        runCatching { focusRequester.requestFocus() }
    }
}

/** Solid accent call-to-action. [leadingGlyph] renders before the label (e.g. "▶"). */
@Composable
fun TvPrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    leadingGlyph: String? = null,
    focusRequester: FocusRequester? = null,
) {
    Button(
        onClick = onClick,
        modifier = if (focusRequester != null) modifier.focusRequester(focusRequester) else modifier,
        colors = ButtonDefaults.colors(
            containerColor = RomeFlixTvColors.Accent,
            contentColor = RomeFlixTvColors.OnAccent,
            focusedContainerColor = RomeFlixTvColors.OnAccent,
            focusedContentColor = RomeFlixTvColors.Background,
        ),
    ) {
        ButtonContent(text, leadingGlyph)
    }
}

/** Secondary outlined action for the same rows as [TvPrimaryButton]. */
@Composable
fun TvSecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    leadingGlyph: String? = null,
    focusRequester: FocusRequester? = null,
) {
    OutlinedButton(
        onClick = onClick,
        modifier = if (focusRequester != null) modifier.focusRequester(focusRequester) else modifier,
        colors = ButtonDefaults.colors(
            containerColor = RomeFlixTvColors.SurfaceVariant,
            contentColor = RomeFlixTvColors.OnSurface,
            focusedContainerColor = RomeFlixTvColors.OnBackground,
            focusedContentColor = RomeFlixTvColors.Background,
        ),
    ) {
        ButtonContent(text, leadingGlyph)
    }
}

@Composable
private fun ButtonContent(text: String, leadingGlyph: String?) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
        if (leadingGlyph != null) {
            Text(leadingGlyph, style = MaterialTheme.typography.titleMedium)
            androidx.compose.foundation.layout.Spacer(Modifier.padding(horizontal = 4.dp))
        }
        Text(text, style = MaterialTheme.typography.titleSmall)
    }
}
