@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.romeflix.tv.ui.tv.theme

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.darkColorScheme

/**
 * RomeFlix brand palette for the 10-foot UI. Values mirror `ui/theme`
 * (the phone `androidx.compose.material3` theme) and the binding contract
 * (dark #0b0b0f / accent #e50914). A separate TV theme is required because
 * `androidx.tv.material3` uses its own [androidx.tv.material3.ColorScheme],
 * incompatible with the phone Material 3 color scheme.
 */
object RomeFlixTvColors {
    val Background = Color(0xFF0B0B0F)
    val Surface = Color(0xFF16161D)
    val SurfaceVariant = Color(0xFF23232D)
    val Accent = Color(0xFFE50914)
    val AccentBright = Color(0xFFF6121D)
    val OnAccent = Color(0xFFFFFFFF)
    val OnBackground = Color(0xFFF3F3F5)
    val OnSurface = Color(0xFFF3F3F5)
    val Muted = Color(0xFF9A9AA6)
    val Border = Color(0xFF2E2E3A)
    val ProgressTrack = Color(0x33FFFFFF)
    val Scrim = Color(0xCC000000)
    val ScrimSoft = Color(0x66000000)
    val RatingGold = Color(0xFFF5C518)
    val MeshTint = Color(0xFF3DA5FF)
}

private val RomeFlixTvColorScheme = darkColorScheme(
    primary = RomeFlixTvColors.Accent,
    onPrimary = RomeFlixTvColors.OnAccent,
    primaryContainer = RomeFlixTvColors.AccentBright,
    onPrimaryContainer = RomeFlixTvColors.OnAccent,
    secondary = RomeFlixTvColors.SurfaceVariant,
    onSecondary = RomeFlixTvColors.OnSurface,
    background = RomeFlixTvColors.Background,
    onBackground = RomeFlixTvColors.OnBackground,
    surface = RomeFlixTvColors.Surface,
    onSurface = RomeFlixTvColors.OnSurface,
    surfaceVariant = RomeFlixTvColors.SurfaceVariant,
    onSurfaceVariant = RomeFlixTvColors.Muted,
)

/** Wraps [content] in the RomeFlix TV Material 3 theme. */
@Composable
fun RomeFlixTvTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = RomeFlixTvColorScheme,
        content = content,
    )
}
