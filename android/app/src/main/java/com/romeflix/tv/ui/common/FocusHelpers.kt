package com.romeflix.tv.ui.common

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.focusable
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.graphicsLayer

/**
 * Focus helpers shared by phone and TV. On phone these are inert (touch never
 * fires focus), so the same composables work on both form factors; on TV the
 * D-pad drives focus and the scale/callback give the Netflix-style "pop".
 */

/**
 * Grows the element while it holds focus and reports focus transitions. Apply
 * to a focusable/clickable root (e.g. a media card). The scale is animated.
 *
 * @param focusedScale scale factor applied while focused (1.08 ≈ subtle pop).
 * @param onFocusChanged invoked with the new focus state (draw a border, etc.).
 */
fun Modifier.focusScale(
    focusedScale: Float = 1.08f,
    onFocusChanged: (Boolean) -> Unit = {},
): Modifier = composed {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(
        targetValue = if (focused) focusedScale else 1f,
        label = "focusScale",
    )
    this
        .onFocusChanged {
            if (it.isFocused != focused) {
                focused = it.isFocused
                onFocusChanged(it.isFocused)
            }
        }
        .graphicsLayer {
            scaleX = scale
            scaleY = scale
        }
}

/**
 * Remembers a [FocusRequester] and requests initial focus on first composition.
 * TV screens use this to land focus on the first row/card so the D-pad has an
 * anchor; on phone the requested focus is harmless.
 */
@Composable
fun rememberInitialFocusRequester(request: Boolean = true): FocusRequester {
    val requester = remember { FocusRequester() }
    if (request) {
        androidx.compose.runtime.LaunchedEffect(Unit) {
            runCatching { requester.requestFocus() }
        }
    }
    return requester
}

/** Convenience: make an element focusable and attach a [FocusRequester]. */
fun Modifier.focusableWith(requester: FocusRequester): Modifier =
    this.focusRequester(requester).focusable()
