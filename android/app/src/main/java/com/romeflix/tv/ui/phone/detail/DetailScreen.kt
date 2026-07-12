package com.romeflix.tv.ui.phone.detail

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.romeflix.tv.core.Card
import com.romeflix.tv.core.ItemDetail
import com.romeflix.tv.core.Season
import com.romeflix.tv.core.SeriesMeta
import com.romeflix.tv.di.AppContainer
import com.romeflix.tv.ui.common.BackdropImage
import com.romeflix.tv.ui.common.ErrorState
import com.romeflix.tv.ui.common.LoadingState
import com.romeflix.tv.ui.common.PosterImage
import com.romeflix.tv.ui.common.PrimaryButton
import com.romeflix.tv.ui.common.ProgressBarThin
import com.romeflix.tv.ui.common.SecondaryButton
import com.romeflix.tv.ui.common.bottomScrimBrush
import com.romeflix.tv.ui.common.dotSeparated
import com.romeflix.tv.ui.common.formatRating
import com.romeflix.tv.ui.common.formatRuntime
import com.romeflix.tv.ui.common.progressFraction
import com.romeflix.tv.ui.common.ratingSourceLabel
import com.romeflix.tv.ui.phone.support.RfxIconButton
import com.romeflix.tv.ui.phone.support.viewModelFactory
import com.romeflix.tv.ui.theme.RfxAccent
import com.romeflix.tv.ui.theme.RfxOnBackground
import com.romeflix.tv.ui.theme.RfxOnSurfaceVariant
import com.romeflix.tv.ui.theme.RfxSurface
import com.romeflix.tv.ui.theme.RfxSurfaceElevated

@Composable
fun DetailScreen(
    container: AppContainer,
    itemId: String,
    onPlay: (String, Double) -> Unit,
    onOpenItem: (String) -> Unit,
    onBack: () -> Unit,
) {
    val vm: DetailViewModel =
        viewModel(key = itemId, factory = viewModelFactory { DetailViewModel(container, itemId) })
    val state by vm.state.collectAsState()

    Box(modifier = Modifier.fillMaxSize()) {
        when (val s = state) {
            is DetailUiState.Loading -> LoadingState(Modifier.fillMaxSize(), "Cargando…")
            is DetailUiState.Error -> ErrorState(s.message, onRetry = vm::load)
            is DetailUiState.Movie -> MovieDetail(s, vm, onPlay)
            is DetailUiState.Series -> SeriesDetail(s, vm, onPlay)
        }
        RfxIconButton(
            glyph = "‹",
            contentDescription = "Atrás",
            onClick = onBack,
            modifier = Modifier
                .align(Alignment.TopStart)
                .padding(8.dp),
        )
    }
}

/* -------------------------------- Movie / episode / mesh -------------------------------- */

@Composable
private fun MovieDetail(state: DetailUiState.Movie, vm: DetailViewModel, onPlay: (String, Double) -> Unit) {
    val detail = state.detail
    val resume = detail.resumePosition ?: 0.0
    val title = detail.meta?.title?.ifBlank { null } ?: detail.title
    val rating = detail.tmdbRating ?: detail.meta?.tmdbRating
    val ratingLabel = rating?.let { dotSeparated(ratingSourceLabel(detail.metaSource ?: detail.meta?.source), formatRating(it)) }
    val meta = dotSeparated(
        detail.year?.toString(),
        formatRuntime(detail.duration),
        ratingLabel,
    )
    val genres = detail.genres.ifEmpty { detail.meta?.genres ?: emptyList() }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState()),
    ) {
        DetailBackdrop(
            backdropUrl = vm.backdropUrl(state.baseUrl, detail.id),
            title = title,
            nodeName = detail.nodeName,
        )
        Column(
            modifier = Modifier.padding(horizontal = 20.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (meta.isNotBlank()) Text(meta, color = RfxOnSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
            if (genres.isNotEmpty()) {
                Text(genres.joinToString(" · "), color = RfxOnSurfaceVariant, style = MaterialTheme.typography.labelMedium)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (resume > 0.0) {
                    PrimaryButton(label = "Reanudar", glyph = "▶", onClick = { onPlay(detail.id, resume) })
                    SecondaryButton(label = "Desde el inicio", onClick = { onPlay(detail.id, 0.0) })
                } else {
                    PrimaryButton(label = "Reproducir", glyph = "▶", onClick = { onPlay(detail.id, 0.0) })
                }
            }
            detail.meta?.overview?.takeIf { it.isNotBlank() }?.let { overview ->
                Text(overview, color = RfxOnBackground, style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}

/* -------------------------------- Series -------------------------------- */

@Composable
private fun SeriesDetail(state: DetailUiState.Series, vm: DetailViewModel, onPlay: (String, Double) -> Unit) {
    val show = state.show
    val meta = show.meta
    var seasonIndex by remember { mutableIntStateOf(0) }
    val season = show.seasons.getOrNull(seasonIndex)
    val backdropId = meta?.backdropItemId ?: meta?.posterItemId ?: show.seasons.firstOrNull()?.episodes?.firstOrNull()?.id

    LazyColumn(modifier = Modifier.fillMaxSize()) {
        item(key = "series-header") {
            Column {
                DetailBackdrop(
                    backdropUrl = backdropId?.let { vm.backdropUrl(state.baseUrl, it) },
                    title = show.title,
                    nodeName = null,
                )
                Column(
                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    seriesMetaLine(meta)?.let { Text(it, color = RfxOnSurfaceVariant, style = MaterialTheme.typography.bodyMedium) }
                    meta?.genres?.takeIf { it.isNotEmpty() }?.let {
                        Text(it.joinToString(" · "), color = RfxOnSurfaceVariant, style = MaterialTheme.typography.labelMedium)
                    }
                    meta?.overview?.takeIf { it.isNotBlank() }?.let {
                        Text(it, color = RfxOnBackground, style = MaterialTheme.typography.bodyMedium)
                    }
                }
                if (show.seasons.size > 1) {
                    SeasonSelector(
                        seasons = show.seasons,
                        selectedIndex = seasonIndex,
                        onSelect = { seasonIndex = it },
                    )
                }
            }
        }

        items(items = season?.episodes ?: emptyList(), key = { it.id }) { episode ->
            EpisodeRow(
                episode = episode,
                thumbUrl = vm.thumbUrl(state.baseUrl, episode.id),
                onClick = { onPlay(episode.id, episode.progress?.position ?: 0.0) },
            )
        }
    }
}

@Composable
private fun SeasonSelector(seasons: List<Season>, selectedIndex: Int, onSelect: (Int) -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        seasons.forEachIndexed { index, season ->
            val selected = index == selectedIndex
            val label = season.seasonName ?: "Temporada ${season.season}"
            Text(
                text = label,
                color = if (selected) RfxOnBackground else RfxOnSurfaceVariant,
                style = MaterialTheme.typography.labelLarge,
                modifier = Modifier
                    .clip(RoundedCornerShape(50))
                    .background(if (selected) RfxAccent else RfxSurface)
                    .clickable { onSelect(index) }
                    .padding(horizontal = 14.dp, vertical = 8.dp),
            )
        }
    }
}

@Composable
private fun EpisodeRow(episode: Card, thumbUrl: String, onClick: () -> Unit) {
    val fraction = progressFraction(episode.progress, episode.duration)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            modifier = Modifier
                .size(width = 132.dp, height = 74.dp)
                .clip(RoundedCornerShape(6.dp))
                .background(RfxSurfaceElevated),
        ) {
            PosterImage(url = thumbUrl, contentDescription = episode.title, fallbackTitle = episode.title, modifier = Modifier.fillMaxSize())
            if (fraction != null) ProgressBarThin(fraction, Modifier.align(Alignment.BottomCenter))
        }
        Column(modifier = Modifier.weight(1f)) {
            val prefix = episode.episode?.let { "$it. " } ?: ""
            Text(
                text = prefix + episode.title,
                color = RfxOnBackground,
                style = MaterialTheme.typography.titleMedium,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            formatRuntime(episode.duration)?.let {
                Text(it, color = RfxOnSurfaceVariant, style = MaterialTheme.typography.labelMedium)
            }
        }
        Text("▶", color = RfxOnSurfaceVariant, style = MaterialTheme.typography.titleLarge)
    }
}

/* -------------------------------- shared bits -------------------------------- */

@Composable
private fun DetailBackdrop(backdropUrl: String?, title: String, nodeName: String?) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(260.dp),
    ) {
        BackdropImage(url = backdropUrl, contentDescription = title, modifier = Modifier.fillMaxSize())
        Box(modifier = Modifier.fillMaxSize().background(bottomScrimBrush()))
        Column(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .padding(horizontal = 20.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            nodeName?.let {
                Text(
                    text = "⇆ $it",
                    color = RfxOnBackground,
                    style = MaterialTheme.typography.labelMedium,
                    modifier = Modifier
                        .clip(RoundedCornerShape(50))
                        .background(RfxAccent)
                        .padding(horizontal = 8.dp, vertical = 3.dp),
                )
            }
            Text(
                text = title,
                color = RfxOnBackground,
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

private fun seriesMetaLine(meta: SeriesMeta?): String? {
    if (meta == null) return null
    val ratingLabel = meta.tmdbRating?.let { dotSeparated(ratingSourceLabel(meta.source), formatRating(it)) }
    return ratingLabel?.ifBlank { null }
}
