package com.romeflix.tv.ui.common

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.romeflix.tv.ui.theme.RfxAccent
import com.romeflix.tv.ui.theme.RfxOnBackground
import com.romeflix.tv.ui.theme.RfxOutline

/**
 * Primary (accent) action button. A leading glyph is passed as text so the app
 * needs no Material icon dependency (not in the contract's allowlist).
 */
@Composable
fun PrimaryButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    glyph: String? = null,
    enabled: Boolean = true,
) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier,
        colors = ButtonDefaults.buttonColors(
            containerColor = RfxAccent,
            contentColor = RfxOnBackground,
            disabledContainerColor = RfxAccent.copy(alpha = 0.4f),
            disabledContentColor = RfxOnBackground.copy(alpha = 0.5f),
        ),
    ) {
        ButtonContent(label, glyph)
    }
}

/** Secondary (outlined) action button. */
@Composable
fun SecondaryButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    glyph: String? = null,
    enabled: Boolean = true,
) {
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier,
        colors = ButtonDefaults.outlinedButtonColors(contentColor = RfxOnBackground),
        border = androidx.compose.foundation.BorderStroke(1.dp, RfxOutline),
    ) {
        ButtonContent(label, glyph)
    }
}

@Composable
private fun ButtonContent(label: String, glyph: String?) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (glyph != null) Text(glyph, color = Color.Unspecified)
        Text(label)
    }
}
