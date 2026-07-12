package com.romeflix.tv.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Shapes
import androidx.compose.ui.unit.dp

/**
 * Corner radii shared by phone and TV. [RfxShapes] feeds MaterialTheme;
 * [RfxCardShape] is exposed on its own because media cards clip their poster
 * with it directly (outside the MaterialTheme lookup) in ui/common.
 */
val RfxCardShape = RoundedCornerShape(8.dp)
val RfxPillShape = RoundedCornerShape(50)
val RfxSheetShape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp)

val RfxShapes = Shapes(
    extraSmall = RoundedCornerShape(4.dp),
    small = RoundedCornerShape(6.dp),
    medium = RoundedCornerShape(8.dp),
    large = RoundedCornerShape(12.dp),
    extraLarge = RoundedCornerShape(20.dp),
)
