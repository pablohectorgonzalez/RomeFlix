@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalTvFoundationApi::class)

package com.romeflix.tv.ui.tv.screens

import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn as AndroidOptIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import androidx.tv.foundation.ExperimentalTvFoundationApi
import androidx.tv.foundation.lazy.list.TvLazyRow
import androidx.tv.foundation.lazy.list.items
import androidx.tv.material3.Border
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.romeflix.tv.data.api.StreamMode
import com.romeflix.tv.player.PlaybackStatus
import com.romeflix.tv.player.PlayerUiState
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.components.TvDialog
import com.romeflix.tv.ui.tv.components.TvLoadingIndicator
import com.romeflix.tv.ui.tv.components.TvPrimaryButton
import com.romeflix.tv.ui.tv.components.TvSecondaryButton
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors
import com.romeflix.tv.ui.tv.tvViewModel

private val QUALITY_OPTIONS = listOf(
    "max" to "Máxima",
    "1080" to "1080p",
    "720" to "720p",
    "480" to "480p",
)

@Composable
fun PlayerRoute(itemId: String, startSeconds: Double, onBack: () -> Unit) {
    val vm = tvViewModel(key = "player:$itemId") { deps: TvDependencies ->
        PlayerViewModel(deps, itemId, startSeconds)
    }
    val state by vm.state.collectAsState()
    val loadError by vm.loadError.collectAsState()
    val nextId by vm.nextEpisodeId.collectAsState()

    PlayerScreen(
        state = state,
        loadError = loadError,
        nextEpisodeId = nextId,
        mediaPlayerProvider = { vm.mediaPlayer },
        onTogglePlay = vm::togglePlayPause,
        onSeekForward = vm::seekForward,
        onSeekBackward = vm::seekBackward,
        onQuality = vm::setQuality,
        onSelectAudio = vm::selectAudioTrack,
        onSelectSubtitle = vm::selectSubtitleTrack,
        onPlayNext = vm::playNext,
        onBack = {
            vm.onExit()
            onBack()
        },
    )
}

@AndroidOptIn(UnstableApi::class)
@Composable
fun PlayerScreen(
    state: PlayerUiState,
    loadError: String?,
    nextEpisodeId: String?,
    mediaPlayerProvider: () -> androidx.media3.common.Player,
    onTogglePlay: () -> Unit,
    onSeekForward: () -> Unit,
    onSeekBackward: () -> Unit,
    onQuality: (String) -> Unit,
    onSelectAudio: (String) -> Unit,
    onSelectSubtitle: (String?) -> Unit,
    onPlayNext: () -> Unit,
    onBack: () -> Unit,
) {
    var controlsVisible by remember { mutableStateOf(true) }
    var interactionTick by remember { mutableIntStateOf(0) }
    var showOptions by remember { mutableStateOf(false) }
    val rootFocus = remember { FocusRequester() }

    fun bumpControls() {
        controlsVisible = true
        interactionTick++
    }

    LaunchedEffect(interactionTick, controlsVisible, state.isPlaying) {
        if (controlsVisible && state.isPlaying && !showOptions) {
            kotlinx.coroutines.delay(4500)
            controlsVisible = false
        }
    }
    LaunchedEffect(showOptions) {
        if (!showOptions) runCatching { rootFocus.requestFocus() }
    }
    LaunchedEffect(Unit) { runCatching { rootFocus.requestFocus() } }

    // Evita que la TV se duerma durante la reproducción (mantiene la pantalla
    // encendida mientras se reproduce; la libera al pausar o al salir).
    val screenView = LocalView.current
    DisposableEffect(state.isPlaying) {
        screenView.keepScreenOn = state.isPlaying
        onDispose { screenView.keepScreenOn = false }
    }

    BackHandler { onBack() }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .focusRequester(rootFocus)
            .focusable()
            .onPreviewKeyEvent { event ->
                if (event.type != KeyEventType.KeyDown || showOptions) return@onPreviewKeyEvent false
                when (event.key) {
                    Key.DirectionLeft, Key.MediaRewind -> { onSeekBackward(); bumpControls(); true }
                    Key.DirectionRight, Key.MediaFastForward -> { onSeekForward(); bumpControls(); true }
                    Key.DirectionCenter, Key.Enter, Key.Spacebar,
                    Key.MediaPlayPause, Key.MediaPlay, Key.MediaPause -> {
                        onTogglePlay(); bumpControls(); true
                    }
                    Key.MediaNext -> { onPlayNext(); true }
                    Key.DirectionUp -> { showOptions = true; controlsVisible = true; true }
                    Key.DirectionDown -> { bumpControls(); true }
                    else -> false
                }
            },
    ) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    useController = false
                    setBackgroundColor(android.graphics.Color.BLACK)
                    player = mediaPlayerProvider()
                }
            },
            modifier = Modifier.fillMaxSize(),
        )

        if (state.status == PlaybackStatus.BUFFERING && loadError == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                TvLoadingIndicator()
            }
        }

        AnimatedVisibility(
            visible = controlsVisible && loadError == null,
            enter = fadeIn(),
            exit = fadeOut(),
        ) {
            PlayerControls(state = state)
        }

        if (loadError != null) {
            Box(
                Modifier.fillMaxSize().background(RomeFlixTvColors.Scrim),
                contentAlignment = Alignment.Center,
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        loadError,
                        style = MaterialTheme.typography.titleMedium,
                        color = RomeFlixTvColors.OnBackground,
                    )
                    Spacer(Modifier.height(16.dp))
                    TvPrimaryButton(text = "Volver", onClick = onBack)
                }
            }
        }
    }

    if (showOptions) {
        PlayerOptionsDialog(
            state = state,
            nextEpisodeId = nextEpisodeId,
            onDismiss = { showOptions = false },
            onQuality = { onQuality(it); showOptions = false },
            onSelectAudio = { onSelectAudio(it) },
            onSelectSubtitle = { onSelectSubtitle(it) },
            onPlayNext = { onPlayNext(); showOptions = false },
        )
    }

    // When playback ends, offer the next episode.
    if (state.status == PlaybackStatus.ENDED && nextEpisodeId != null && loadError == null) {
        TvDialog(title = "Episodio terminado", onDismiss = onBack) {
            Text(
                "¿Continuar con el siguiente episodio?",
                style = MaterialTheme.typography.bodyMedium,
                color = RomeFlixTvColors.Muted,
            )
            Spacer(Modifier.height(20.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                TvPrimaryButton(text = "Siguiente episodio", leadingGlyph = "▶", onClick = onPlayNext)
                TvSecondaryButton(text = "Salir", onClick = onBack)
            }
        }
    }
}

@Composable
private fun PlayerControls(state: PlayerUiState) {
    Box(
        Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    0.6f to Color.Transparent,
                    1f to Color(0xE6000000),
                ),
            ),
    ) {
        Column(
            Modifier
                .align(Alignment.BottomStart)
                .fillMaxWidth()
                .padding(horizontal = 48.dp, vertical = 32.dp),
        ) {
            SeekBar(
                fraction = if (state.durationSeconds > 0) {
                    (state.positionSeconds / state.durationSeconds).toFloat().coerceIn(0f, 1f)
                } else {
                    0f
                },
            )
            Spacer(Modifier.height(10.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    if (state.isPlaying) "⏸" else "▶",
                    style = MaterialTheme.typography.headlineSmall,
                    color = RomeFlixTvColors.OnBackground,
                )
                Spacer(Modifier.width(16.dp))
                Text(
                    "${fmtTime(state.positionSeconds)}  /  ${fmtTime(state.durationSeconds)}",
                    style = MaterialTheme.typography.titleSmall,
                    color = RomeFlixTvColors.OnBackground,
                )
                Spacer(Modifier.width(16.dp))
                ModeBadge(mode = state.mode)
                Spacer(Modifier.weight(1f))
                Text(
                    "OK pausa · ←/→ 10 s · ↑ opciones · Atrás salir",
                    style = MaterialTheme.typography.labelMedium,
                    color = RomeFlixTvColors.Muted,
                )
            }
        }
    }
}

@Composable
private fun SeekBar(fraction: Float) {
    Box(
        Modifier
            .fillMaxWidth()
            .height(6.dp)
            .clip(RoundedCornerShape(3.dp))
            .background(RomeFlixTvColors.ProgressTrack),
    ) {
        Box(
            Modifier
                .fillMaxWidth(fraction)
                .height(6.dp)
                .clip(RoundedCornerShape(3.dp))
                .background(RomeFlixTvColors.Accent),
        )
    }
}

@Composable
private fun ModeBadge(mode: StreamMode) {
    val label = when (mode) {
        StreamMode.DIRECT -> "Directo"
        StreamMode.REMUX -> "Remux"
        StreamMode.TRANSCODE -> "Transcode"
        StreamMode.MESH -> "P2P"
        StreamMode.HLS -> "Auto"
        StreamMode.UNKNOWN -> "Directo"
    }
    Box(
        Modifier
            .clip(RoundedCornerShape(6.dp))
            .background(RomeFlixTvColors.SurfaceVariant)
            .padding(horizontal = 10.dp, vertical = 4.dp),
    ) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = RomeFlixTvColors.Muted)
    }
}

@Composable
private fun PlayerOptionsDialog(
    state: PlayerUiState,
    nextEpisodeId: String?,
    onDismiss: () -> Unit,
    onQuality: (String) -> Unit,
    onSelectAudio: (String) -> Unit,
    onSelectSubtitle: (String?) -> Unit,
    onPlayNext: () -> Unit,
) {
    TvDialog(title = "Opciones de reproducción", onDismiss = onDismiss) {
        if (state.audioTracks.isNotEmpty()) {
            OptionSection("Audio") {
                items(items = state.audioTracks, key = { it.id }) { track ->
                    TrackChip(track.label, track.selected) { onSelectAudio(track.id) }
                }
            }
            Spacer(Modifier.height(14.dp))
        }

        OptionSection("Subtítulos") {
            item(key = "subs-off") {
                TrackChip("Desactivados", state.subtitleTracks.none { it.selected }) { onSelectSubtitle(null) }
            }
            items(items = state.subtitleTracks, key = { it.id }) { track ->
                TrackChip(track.label, track.selected) { onSelectSubtitle(track.id) }
            }
        }

        if (state.qualitySelectorAvailable) {
            Spacer(Modifier.height(14.dp))
            OptionSection("Calidad") {
                items(items = QUALITY_OPTIONS, key = { it.first }) { (value, label) ->
                    TrackChip(label, state.quality.param == value) { onQuality(value) }
                }
            }
        }

        if (nextEpisodeId != null) {
            Spacer(Modifier.height(20.dp))
            TvPrimaryButton(text = "Siguiente episodio", leadingGlyph = "▶", onClick = onPlayNext)
        }
    }
}

@Composable
private fun OptionSection(
    title: String,
    content: androidx.tv.foundation.lazy.list.TvLazyListScope.() -> Unit,
) {
    Text(title.uppercase(), style = MaterialTheme.typography.labelLarge, color = RomeFlixTvColors.Muted)
    Spacer(Modifier.height(8.dp))
    TvLazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp), content = content)
}

@Composable
private fun TrackChip(label: String, selected: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(10.dp)
    Card(
        onClick = onClick,
        shape = CardDefaults.shape(shape),
        scale = CardDefaults.scale(focusedScale = 1.05f),
        colors = CardDefaults.colors(
            containerColor = if (selected) RomeFlixTvColors.Accent else RomeFlixTvColors.SurfaceVariant,
        ),
        border = CardDefaults.border(
            focusedBorder = Border(BorderStroke(2.dp, RomeFlixTvColors.OnBackground), shape = shape),
        ),
    ) {
        Text(
            label,
            style = MaterialTheme.typography.titleSmall,
            color = RomeFlixTvColors.OnSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
        )
    }
}

private fun fmtTime(seconds: Double): String {
    if (seconds.isNaN() || seconds < 0) return "0:00"
    val total = seconds.toLong()
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}
