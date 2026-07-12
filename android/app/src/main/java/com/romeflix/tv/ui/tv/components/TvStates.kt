@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.romeflix.tv.ui.tv.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors

/** Indeterminate brand spinner drawn with Canvas (no Material dependency). */
@Composable
fun TvLoadingIndicator(modifier: Modifier = Modifier, size: Dp = 44.dp) {
    val transition = rememberInfiniteTransition(label = "spinner")
    val angle by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 900, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "angle",
    )
    androidx.compose.foundation.Canvas(modifier = modifier.size(size)) {
        val stroke = Stroke(width = 4.dp.toPx(), cap = StrokeCap.Round)
        drawArc(
            color = RomeFlixTvColors.SurfaceVariant,
            startAngle = 0f,
            sweepAngle = 360f,
            useCenter = false,
            style = stroke,
        )
        drawArc(
            color = RomeFlixTvColors.Accent,
            startAngle = angle,
            sweepAngle = 90f,
            useCenter = false,
            style = stroke,
        )
    }
}

/** Full-screen centered loading state. */
@Composable
fun TvLoadingScreen(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        TvLoadingIndicator()
    }
}

/** Full-screen error with an optional retry action (focused by default). */
@Composable
fun TvErrorScreen(
    message: String,
    modifier: Modifier = Modifier,
    onRetry: (() -> Unit)? = null,
) {
    val retryFocus = remember { FocusRequester() }
    Box(modifier.fillMaxSize().padding(48.dp), contentAlignment = Alignment.Center) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text("⚠", style = MaterialTheme.typography.displaySmall, color = RomeFlixTvColors.Muted)
            Text(
                message,
                style = MaterialTheme.typography.titleMedium,
                color = RomeFlixTvColors.OnBackground,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 520.dp),
            )
            if (onRetry != null) {
                TvPrimaryButton(text = "Reintentar", onClick = onRetry, focusRequester = retryFocus)
                RequestInitialFocus(retryFocus)
            }
        }
    }
}

/** Friendly empty-state message with an optional icon glyph. */
@Composable
fun TvEmptyState(
    message: String,
    modifier: Modifier = Modifier,
    glyph: String = "🎬",
    action: (@Composable () -> Unit)? = null,
) {
    Box(modifier.fillMaxSize().padding(48.dp), contentAlignment = Alignment.Center) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(glyph, style = MaterialTheme.typography.displaySmall)
            Text(
                message,
                style = MaterialTheme.typography.titleMedium,
                color = RomeFlixTvColors.Muted,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 520.dp),
            )
            action?.invoke()
        }
    }
}
