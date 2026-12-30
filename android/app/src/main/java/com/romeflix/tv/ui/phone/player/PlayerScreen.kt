package com.romeflix.tv.ui.phone.player

import android.view.ViewGroup
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Forward10
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import com.romeflix.tv.data.api.StreamMode
import com.romeflix.tv.di.AppContainer
import com.romeflix.tv.player.PlaybackStatus
import com.romeflix.tv.player.PlayerUiState
import com.romeflix.tv.ui.theme.RfxAccent
import com.romeflix.tv.ui.theme.RfxOnBackground
import com.romeflix.tv.ui.theme.RfxOnSurfaceVariant
import com.romeflix.tv.ui.theme.RfxScrim
import java.util.Locale

private val QUALITIES = listOf("max" to "Máxima", "1080" to "1080p", "720" to "720p", "480" to "480p")

@Composable
fun PlayerScreen(
    container: AppContainer,
    itemId: String,
    startSeconds: Double,
    onBack: () -> Unit,
) {
    val vm: PlayerViewModel = viewModel(
        key = "player:$itemId",
        factory = com.romeflix.tv.ui.phone.support.viewModelFactory { PlayerViewModel(container, itemId, startSeconds) },
    )
    val state by vm.state.collectAsState()
    var controlsVisible by remember { mutableStateOf(true) }

    // Mantiene la pantalla encendida mientras se reproduce (evita que se apague
    // a mitad de la película); la libera al pausar o al salir del reproductor.
    val screenView = androidx.compose.ui.platform.LocalView.current
    androidx.compose.runtime.DisposableEffect(state.isPlaying) {
        screenView.keepScreenOn = state.isPlaying
        onDispose { screenView.keepScreenOn = false }
    }

    BackHandler { onBack() }

    // Auto-hide the controls a few seconds after they appear while playing.
    LaunchedEffect(controlsVisible, state.isPlaying) {
        if (controlsVisible && state.isPlaying) {
            kotlinx.coroutines.delay(4_000)
            controlsVisible = false
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .clickable { controlsVisible = !controlsVisible },
    ) {
        PlayerSurface(vm, Modifier.fillMaxSize())

        if (state.status == PlaybackStatus.BUFFERING) {
            CircularProgressIndicator(color = RfxAccent, modifier = Modifier.align(Alignment.Center))
        }

        if (controlsVisible) {
            PlayerControls(
                state = state,
                onBack = onBack,
                onTogglePlay = vm::togglePlay,
                onSeekTo = vm::seekTo,
                onSeekBy = vm::seekBy,
                onQuality = vm::setQuality,
                onAudio = vm::selectAudio,
                onSubtitle = vm::selectSubtitle,
            )
        }
    }
}

@OptIn(markerClass = [UnstableApi::class])
@Composable
private fun PlayerSurface(vm: PlayerViewModel, modifier: Modifier) {
    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            PlayerView(ctx).apply {
                useController = false
                layoutParams = ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                )
                player = vm.player.player
            }
        },
        onRelease = { it.player = null },
    )
}

@Composable
private fun PlayerControls(
    state: PlayerUiState,
    onBack: () -> Unit,
    onTogglePlay: () -> Unit,
    onSeekTo: (Double) -> Unit,
    onSeekBy: (Double) -> Unit,
    onQuality: (String) -> Unit,
    onAudio: (String) -> Unit,
    onSubtitle: (String?) -> Unit,
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(RfxScrim),
    ) {
        // Top bar: back + streaming mode badge.
        Row(
            modifier = Modifier
                .align(Alignment.TopStart)
                .fillMaxWidth()
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            GlyphButton("‹", onBack)
            if (state.mode != StreamMode.UNKNOWN) {
                Text(
                    text = modeLabel(state.mode),
                    color = RfxOnSurfaceVariant,
                    style = MaterialTheme.typography.labelMedium,
                    modifier = Modifier.padding(start = 8.dp),
                )
            }
        }

        // Center transport: -10s, play/pause, +10s.
        Row(
            modifier = Modifier.align(Alignment.Center),
            horizontalArrangement = Arrangement.spacedBy(28.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TransportButton(Icons.Filled.Replay10, "Retroceder 10 segundos") { onSeekBy(-10.0) }
            TransportButton(
                icon = if (state.isPlaying) Icons.Filled.Pause else Icons.Filled.PlayArrow,
                description = if (state.isPlaying) "Pausar" else "Reproducir",
                onClick = onTogglePlay,
            )
            TransportButton(Icons.Filled.Forward10, "Avanzar 10 segundos") { onSeekBy(10.0) }
        }

        // Bottom: seek bar + time + track/quality menus.
        Column(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            SeekBar(state = state, onSeekTo = onSeekTo)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "${formatTime(state.positionSeconds)} / ${formatTime(state.durationSeconds)}",
                    color = RfxOnBackground,
                    style = MaterialTheme.typography.labelMedium,
                )
                Box(modifier = Modifier.weight(1f))
                if (state.qualitySelectorAvailable) {
                    MenuButton(label = "Calidad", options = QUALITIES, selected = state.quality.param, onSelect = onQuality)
                }
                if (state.audioTracks.size > 1) {
                    MenuButton(
                        label = "Audio",
                        options = state.audioTracks.map { it.id to it.label },
                        selected = state.audioTracks.firstOrNull { it.selected }?.id,
                        onSelect = onAudio,
                    )
                }
                if (state.subtitleTracks.isNotEmpty()) {
                    MenuButton(
                        label = "Subtítulos",
                        options = listOf("" to "Ninguno") + state.subtitleTracks.map { it.id to it.label },
                        selected = state.subtitleTracks.firstOrNull { it.selected }?.id ?: "",
                        onSelect = { onSubtitle(it.ifBlank { null }) },
                    )
                }
            }
        }
    }
}

@Composable
private fun SeekBar(state: PlayerUiState, onSeekTo: (Double) -> Unit) {
    val duration = state.durationSeconds.takeIf { it > 0 } ?: 0.0
    var scrubbing by remember { mutableStateOf(false) }
    var scrubValue by remember { mutableFloatStateOf(0f) }
    val value = if (scrubbing) scrubValue else state.positionSeconds.toFloat()
    Slider(
        value = value.coerceIn(0f, duration.toFloat().coerceAtLeast(0f)),
        onValueChange = {
            scrubbing = true
            scrubValue = it
        },
        onValueChangeFinished = {
            onSeekTo(scrubValue.toDouble())
            scrubbing = false
        },
        valueRange = 0f..duration.toFloat().coerceAtLeast(1f),
        colors = SliderDefaults.colors(
            thumbColor = RfxAccent,
            activeTrackColor = RfxAccent,
            inactiveTrackColor = RfxOnSurfaceVariant.copy(alpha = 0.4f),
        ),
    )
}

@Composable
private fun GlyphButton(glyph: String, onClick: () -> Unit) {
    Text(
        text = glyph,
        color = RfxOnBackground,
        style = MaterialTheme.typography.headlineSmall,
        modifier = Modifier
            .clip(CircleShape)
            .clickable(onClick = onClick)
            .size(44.dp)
            .padding(8.dp),
    )
}

/**
 * Center transport control. A vector icon, not text: glyphs such as "↺10" wrapped
 * onto two lines inside the circle and got worse with a larger system font.
 */
@Composable
private fun TransportButton(icon: ImageVector, description: String, onClick: () -> Unit) {
    Icon(
        imageVector = icon,
        contentDescription = description,
        tint = RfxOnBackground,
        modifier = Modifier
            .clip(CircleShape)
            .clickable(role = Role.Button, onClick = onClick)
            .size(72.dp)
            .padding(10.dp),
    )
}

@Composable
private fun MenuButton(
    label: String,
    options: List<Pair<String, String>>,
    selected: String?,
    onSelect: (String) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    Box {
        Text(
            text = label,
            color = RfxOnBackground,
            style = MaterialTheme.typography.labelLarge,
            modifier = Modifier
                .clip(CircleShape)
                .clickable { open = true }
                .padding(horizontal = 10.dp, vertical = 6.dp),
        )
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { (id, text) ->
                DropdownMenuItem(
                    text = { Text(text, color = if (id == selected) RfxAccent else RfxOnBackground) },
                    onClick = {
                        onSelect(id)
                        open = false
                    },
                )
            }
        }
    }
}

private fun modeLabel(mode: StreamMode): String = when (mode) {
    StreamMode.DIRECT -> "Directo"
    StreamMode.REMUX -> "Remux"
    StreamMode.TRANSCODE -> "Transcodificando"
    StreamMode.MESH -> "Malla P2P"
    StreamMode.HLS -> "Auto"
    StreamMode.UNKNOWN -> ""
}

private fun formatTime(seconds: Double): String {
    if (seconds <= 0 || seconds.isNaN()) return "0:00"
    val total = seconds.toLong()
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) String.format(Locale.US, "%d:%02d:%02d", h, m, s)
    else String.format(Locale.US, "%d:%02d", m, s)
}
