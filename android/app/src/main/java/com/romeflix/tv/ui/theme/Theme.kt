package com.romeflix.tv.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable

/**
 * Dark colour scheme fixed by the contract. RomeFlix has no light theme — the
 * app is always Netflix-dark. Exposed so ui/tv can wrap its own tv-material
 * theme while sharing the exact same colours.
 */
val RfxColorScheme = darkColorScheme(
    primary = RfxAccent,
    onPrimary = RfxOnBackground,
    secondary = RfxAccent,
    onSecondary = RfxOnBackground,
    background = RfxBackground,
    onBackground = RfxOnBackground,
    surface = RfxSurface,
    onSurface = RfxOnBackground,
    surfaceVariant = RfxSurfaceElevated,
    onSurfaceVariant = RfxOnSurfaceVariant,
    outline = RfxOutline,
    error = RfxAccent,
    onError = RfxOnBackground,
)

/**
 * Root theme for the phone UI (and available to TV). Applies the RomeFlix dark
 * colours, typography and shapes to a Material3 [MaterialTheme].
 */
@Composable
fun RomeFlixTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = RfxColorScheme,
        typography = RfxTypography,
        shapes = RfxShapes,
        content = content,
    )
}
