package com.romeflix.tv.ui.theme

import androidx.compose.ui.graphics.Color

/**
 * RomeFlix palette — Netflix-dark, fixed by the binding contract
 * (docs/ANDROID.md): base #0b0b0f, accent #e50914. Shared by phone and TV.
 * These top-level [Color] values are part of the stable ui/theme surface that
 * ui/tv reuses; do not rename them.
 */
val RfxBackground = Color(0xFF0B0B0F)
val RfxSurface = Color(0xFF15151B)
val RfxSurfaceElevated = Color(0xFF1E1E27)
val RfxSurfaceHover = Color(0xFF262631)

val RfxAccent = Color(0xFFE50914)
val RfxAccentPressed = Color(0xFFB00710)

val RfxOnBackground = Color(0xFFF4F4F6)
val RfxOnSurfaceVariant = Color(0xFFB5B5C0)
val RfxOnSurfaceFaint = Color(0xFF7A7A85)

val RfxOutline = Color(0xFF2C2C36)
val RfxProgressTrack = Color(0x33FFFFFF)
val RfxScrim = Color(0xCC000000)
val RfxScrimSoft = Color(0x99000000)

/** Star colour for rating badges (TMDB/MAL/AniList). */
val RfxRatingStar = Color(0xFFF5C518)
