package com.romeflix.tv.ui.tv.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.core.Card
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.model.formatDuration
import com.romeflix.tv.ui.tv.model.showSlug
import com.romeflix.tv.ui.tv.model.toTvItem
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class DetailViewModel(
    private val deps: TvDependencies,
    private val itemId: String,
) : ViewModel() {

    data class EpisodeUi(
        val id: String,
        val title: String,
        val subtitle: String,
        val thumbUrl: String?,
        val progressFraction: Float?,
        val resumeSeconds: Double?,
    )

    data class SeasonUi(val number: Int, val label: String, val episodes: List<EpisodeUi>)

    data class UiState(
        val loading: Boolean = true,
        val error: String? = null,
        val isShow: Boolean = false,
        val title: String = "",
        val backdropUrl: String? = null,
        val overview: String = "",
        val genres: List<String> = emptyList(),
        val rating: Double? = null,
        val ratingSource: String? = null,
        val metaLine: String = "",
        val isMesh: Boolean = false,
        // movie / single item:
        val playableId: String? = null,
        val resumeSeconds: Double? = null,
        // show:
        val seasons: List<SeasonUi> = emptyList(),
    )

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    init {
        viewModelScope.launch { load() }
    }

    fun retry() = viewModelScope.launch { load() }

    private suspend fun load() {
        val base = deps.activeServer().first()?.baseUrl
        if (base == null) {
            _state.update { it.copy(loading = false, error = "No hay un servidor seleccionado.") }
            return
        }
        _state.update { it.copy(loading = true, error = null) }
        val profileId = deps.activeProfileId().first()

        if (itemId.startsWith("show:")) {
            loadShow(base, profileId)
        } else {
            loadItem(base, profileId)
        }
    }

    private suspend fun loadItem(base: String, profileId: String?) {
        deps.item(base, itemId, profileId).fold(
            onSuccess = { card ->
                val tv = card.toTvItem("detail", base, deps)
                val meta = buildList {
                    card.year?.let { add(it.toString()) }
                    formatDuration(card.duration)?.let { add(it) }
                    val g = tv.genres.take(3)
                    if (g.isNotEmpty()) add(g.joinToString(" · "))
                }.joinToString("   ·   ")
                _state.update {
                    it.copy(
                        loading = false,
                        isShow = false,
                        title = card.title,
                        backdropUrl = tv.backdropUrl,
                        overview = tv.overview,
                        genres = tv.genres,
                        rating = tv.rating,
                        ratingSource = tv.ratingSource,
                        metaLine = meta,
                        isMesh = tv.isMesh,
                        playableId = card.id,
                        resumeSeconds = card.progress?.position?.takeIf { p -> p > 1.0 },
                    )
                }
            },
            onFailure = { e ->
                _state.update { it.copy(loading = false, error = e.message ?: "No se pudo cargar el elemento.") }
            },
        )
    }

    private suspend fun loadShow(base: String, profileId: String?) {
        val slug = itemId.removePrefix("show:")
        val progressMap = profileId?.let { deps.progress(base, it).getOrNull() }.orEmpty()
        deps.show(base, slug).fold(
            onSuccess = { detail ->
                val meta = detail.meta
                val backdrop = meta?.backdropItemId?.let { deps.backdropUrl(base, it) }
                val genres = meta?.genres ?: emptyList()
                val seasons = detail.seasons.map { season ->
                    SeasonUi(
                        number = season.season,
                        label = season.seasonName ?: "Temporada ${season.season}",
                        episodes = season.episodes.map { ep -> ep.toEpisodeUi(base, progressMap) },
                    )
                }
                _state.update {
                    it.copy(
                        loading = false,
                        isShow = true,
                        title = detail.title,
                        backdropUrl = backdrop,
                        overview = meta?.overview.orEmpty(),
                        genres = genres,
                        rating = meta?.tmdbRating,
                        ratingSource = meta?.source,
                        metaLine = buildList {
                            add(if (seasons.size == 1) "1 temporada" else "${seasons.size} temporadas")
                            if (genres.isNotEmpty()) add(genres.take(3).joinToString(" · "))
                        }.joinToString("   ·   "),
                        seasons = seasons,
                    )
                }
            },
            onFailure = { e ->
                _state.update { it.copy(loading = false, error = e.message ?: "No se pudo cargar la serie.") }
            },
        )
    }

    private fun Card.toEpisodeUi(base: String, progressMap: Map<String, Double>): EpisodeUi {
        val epNum = episode
        val label = buildString {
            if (epNum != null) append("E$epNum  ")
            append(title)
        }
        val dur = duration
        val pos = progressMap[id]
        val fraction = if (pos != null && dur != null && dur > 0.0) {
            (pos / dur).coerceIn(0.0, 1.0).toFloat()
        } else {
            null
        }
        return EpisodeUi(
            id = id,
            title = label,
            subtitle = formatDuration(dur).orEmpty(),
            thumbUrl = if (hasThumb || hasArt) deps.thumbUrl(base, id) else null,
            progressFraction = fraction,
            resumeSeconds = pos?.takeIf { it > 1.0 },
        )
    }
}
