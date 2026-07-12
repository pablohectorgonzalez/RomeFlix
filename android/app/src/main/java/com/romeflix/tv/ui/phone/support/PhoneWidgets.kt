package com.romeflix.tv.ui.phone.support

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextFieldColors
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.romeflix.tv.ui.theme.RfxAccent
import com.romeflix.tv.ui.theme.RfxOnBackground
import com.romeflix.tv.ui.theme.RfxOnSurfaceVariant
import com.romeflix.tv.ui.theme.RfxOutline

/** Shared outlined text-field colours matching the RomeFlix dark theme. */
@Composable
fun rfxTextFieldColors(): TextFieldColors = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = RfxAccent,
    unfocusedBorderColor = RfxOutline,
    focusedLabelColor = RfxAccent,
    unfocusedLabelColor = RfxOnSurfaceVariant,
    focusedTextColor = RfxOnBackground,
    unfocusedTextColor = RfxOnBackground,
    cursorColor = RfxAccent,
)

/**
 * Lightweight top bar: a back chevron, a title and optional trailing actions.
 * Built from primitives (no Material icon dependency, which the contract omits).
 */
@Composable
fun RfxTopBar(
    title: String,
    modifier: Modifier = Modifier,
    onBack: (() -> Unit)? = null,
    actions: @Composable (() -> Unit)? = null,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 8.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (onBack != null) {
            Text(
                text = "‹",
                color = RfxOnBackground,
                style = MaterialTheme.typography.headlineMedium,
                modifier = Modifier
                    .clip(CircleShape)
                    .clickable(onClick = onBack)
                    .size(40.dp)
                    .wrapContentSize(Alignment.Center),
            )
            Spacer(Modifier.size(4.dp))
        }
        Text(
            text = title,
            color = RfxOnBackground,
            style = MaterialTheme.typography.titleLarge,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier
                .weight(1f)
                .padding(horizontal = 4.dp),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
            actions?.invoke()
        }
    }
}

/** Round, text-glyph icon button used in top bars (search/settings/profile). */
@Composable
fun RfxIconButton(
    glyph: String,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Text(
        text = glyph,
        color = RfxOnBackground,
        style = MaterialTheme.typography.titleLarge,
        modifier = modifier
            .clip(CircleShape)
            .clickable(onClick = onClick)
            .size(40.dp)
            .wrapContentSize(Alignment.Center),
    )
}
