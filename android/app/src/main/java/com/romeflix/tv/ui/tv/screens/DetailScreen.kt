@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalTvFoundationApi::class)

package com.romeflix.tv.ui.tv.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.foundation.ExperimentalTvFoundationApi
import androidx.tv.foundation.lazy.list.TvLazyColumn
import androidx.tv.foundation.lazy.list.TvLazyRow
import androidx.tv.foundation.lazy.list.items
import androidx.tv.foundation.lazy.list.itemsIndexed
import androidx.tv.material3.Border
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.components.MeshBadge
import com.romeflix.tv.ui.tv.components.PlaceholderPoster
import com.romeflix.tv.ui.tv.components.ProgressStrip
import com.romeflix.tv.ui.tv.components.RequestInitialFocus
import com.romeflix.tv.ui.tv.components.TvErrorScreen
import com.romeflix.tv.ui.tv.components.TvLoadingScreen
import com.romeflix.tv.ui.tv.components.TvPrimaryButton
import com.romeflix.tv.ui.tv.components.TvRatingBadge
import com.romeflix.tv.ui.tv.components.TvSecondaryButton
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors
import com.romeflix.tv.ui.tv.tvViewModel

@Composable
fun DetailRoute(itemId: String, onPlay: (itemId: String, startSeconds: Double) -> Unit) {
    val vm = tvViewModel(key = itemId) { deps: TvDependencies -> DetailViewModel(deps, itemId) }
    val state by vm.state.collectAsState()
    DetailScreen(state = state, onPlay = onPlay, onRetry = vm::retry)
}

@Composable
fun DetailScreen(
    state: DetailViewModel.UiState,
    onPlay: (itemId: String, startSeconds: Double) -> Unit,
    onRetry: () -> Unit,
) {
    when {
        state.loading -> TvLoadingScreen()
        state.error != null -> TvErrorScreen(state.error, onRetry = onRetry)
        else -> DetailContent(state, onPlay)
    }
}

@Composable
private fun DetailContent(
    state: DetailViewModel.UiState,
    onPlay: (itemId: String, startSeconds: Double) -> Unit,
) {
    val playFocus = remember { FocusRequester() }
    var selectedSeason by remember { mutableIntStateOf(0) }

    val allEpisodes = state.seasons.flatMap { it.episodes }
    val resumeEpisode = allEpisodes.firstOrNull { it.resumeSeconds != null }
    val firstEpisode = allEpisodes.firstOrNull()

    TvLazyColumn(
        modifier = Modifier.fillMaxSize().background(RomeFlixTvColors.Background),
        contentPadding = PaddingValues(bottom = 48.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        item(key = "header") {
            DetailHeader(
                state = state,
                playFocus = playFocus,
                onPrimary = {
                    when {
                        !state.isShow && state.playableId != null ->
                            onPlay(state.playableId, state.resumeSeconds ?: 0.0)
                        resumeEpisode != null ->
                            onPlay(resumeEpisode.id, resumeEpisode.resumeSeconds ?: 0.0)
                        firstEpisode != null ->
                            onPlay(firstEpisode.id, 0.0)
                    }
                },
                onFromStart = {
                    when {
                        !state.isShow && state.playableId != null -> onPlay(state.playableId, 0.0)
                        firstEpisode != null -> onPlay(firstEpisode.id, 0.0)
                    }
                },
            )
        }

        if (state.isShow && state.seasons.isNotEmpty()) {
            if (state.seasons.size > 1) {
                item(key = "seasons") {
                    TvLazyRow(
                        contentPadding = PaddingValues(horizontal = 48.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        itemsIndexed(items = state.seasons, key = { _, s -> s.number }) { index, season ->
                            SeasonChip(
                                label = season.label,
                                selected = index == selectedSeason,
                                onClick = { selectedSeason = index },
                            )
                        }
                    }
                }
            }
            val episodes = state.seasons.getOrNull(selectedSeason)?.episodes ?: emptyList()
            items(items = episodes, key = { it.id }) { ep ->
                EpisodeRow(
                    episode = ep,
                    onClick = { onPlay(ep.id, ep.resumeSeconds ?: 0.0) },
                )
            }
        }
    }

    RequestInitialFocus(playFocus)
}

@Composable
private fun DetailHeader(
    state: DetailViewModel.UiState,
    playFocus: FocusRequester,
    onPrimary: () -> Unit,
    onFromStart: () -> Unit,
) {
    Box(Modifier.fillMaxWidth().height(460.dp)) {
        if (state.backdropUrl != null) {
            AsyncImage(
                model = state.backdropUrl,
                contentDescription = state.title,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            Box(Modifier.fillMaxSize().background(RomeFlixTvColors.Surface))
        }
        Box(
            Modifier.fillMaxHeight().width(760.dp).background(
                Brush.horizontalGradient(
                    listOf(RomeFlixTvColors.Background, RomeFlixTvColors.Background.copy(alpha = 0f)),
                ),
            ),
        )
        Box(
            Modifier.fillMaxSize().background(
                Brush.verticalGradient(
                    0.5f to RomeFlixTvColors.Background.copy(alpha = 0f),
                    1f to RomeFlixTvColors.Background,
                ),
            ),
        )
        Column(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .padding(start = 48.dp, bottom = 28.dp, end = 48.dp)
                .widthIn(max = 720.dp),
        ) {
            if (state.isMesh) {
                MeshBadge(nodeName = null)
                Spacer(Modifier.height(8.dp))
            }
            Text(
                state.title,
                style = MaterialTheme.typography.displaySmall,
                color = RomeFlixTvColors.OnBackground,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.height(10.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                state.rating?.let { r ->
                    TvRatingBadge(rating = r, source = state.ratingSource, compact = false)
                    Spacer(Modifier.width(12.dp))
                }
                if (state.metaLine.isNotBlank()) {
                    Text(
                        state.metaLine,
                        style = MaterialTheme.typography.titleSmall,
                        color = RomeFlixTvColors.Muted,
                    )
                }
            }
            if (state.overview.isNotBlank()) {
                Spacer(Modifier.height(12.dp))
                Text(
                    state.overview,
                    style = MaterialTheme.typography.bodyLarge,
                    color = RomeFlixTvColors.OnBackground.copy(alpha = 0.88f),
                    maxLines = 4,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.height(20.dp))
            val hasResume = state.resumeSeconds != null || state.seasons.any { s -> s.episodes.any { it.resumeSeconds != null } }
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                TvPrimaryButton(
                    text = if (hasResume) "Reanudar" else "Reproducir",
                    leadingGlyph = "▶",
                    onClick = onPrimary,
                    focusRequester = playFocus,
                )
                if (hasResume) {
                    TvSecondaryButton(text = "Desde el inicio", onClick = onFromStart)
                }
            }
        }
    }
}

@Composable
private fun SeasonChip(label: String, selected: Boolean, onClick: () -> Unit) {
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
            modifier = Modifier.padding(horizontal = 18.dp, vertical = 10.dp),
        )
    }
}

@Composable
private fun EpisodeRow(episode: DetailViewModel.EpisodeUi, onClick: () -> Unit) {
    val shape = RoundedCornerShape(12.dp)
    Card(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 48.dp),
        shape = CardDefaults.shape(shape),
        scale = CardDefaults.scale(focusedScale = 1.02f),
        colors = CardDefaults.colors(
            containerColor = RomeFlixTvColors.Surface,
            focusedContainerColor = RomeFlixTvColors.SurfaceVariant,
        ),
        border = CardDefaults.border(
            focusedBorder = Border(BorderStroke(2.dp, RomeFlixTvColors.Accent), shape = shape),
        ),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .width(150.dp)
                    .aspectRatio(16f / 9f)
                    .clip(RoundedCornerShape(8.dp)),
            ) {
                if (episode.thumbUrl != null) {
                    AsyncImage(
                        model = episode.thumbUrl,
                        contentDescription = episode.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize(),
                    )
                } else {
                    PlaceholderPoster(episode.title)
                }
                episode.progressFraction?.let {
                    ProgressStrip(fraction = it, modifier = Modifier.align(Alignment.BottomCenter))
                }
            }
            Spacer(Modifier.width(18.dp))
            Column(Modifier.fillMaxWidth()) {
                Text(
                    episode.title,
                    style = MaterialTheme.typography.titleSmall,
                    color = RomeFlixTvColors.OnSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (episode.subtitle.isNotBlank()) {
                    Spacer(Modifier.height(4.dp))
                    Text(
                        episode.subtitle,
                        style = MaterialTheme.typography.bodySmall,
                        color = RomeFlixTvColors.Muted,
                    )
                }
            }
        }
    }
}
