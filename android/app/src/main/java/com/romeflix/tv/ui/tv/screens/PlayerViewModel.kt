package com.romeflix.tv.ui.tv.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.core.Card
import com.romeflix.tv.core.Quality
import com.romeflix.tv.player.PlayerUiState
import com.romeflix.tv.player.RomeFlixPlayer
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.model.romeflixSlugify
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Owns the [RomeFlixPlayer] for one playback session. Resolves the concrete
 * [com.romeflix.tv.core.PlaybackSource] through the dependency seam, drives the
 * player, reports progress on a 10-second cadence and on pause, and resolves the
 * next episode for series binge-watching.
 *
 * The player itself handles the direct/native vs remux/transcode/mesh "virtual
 * timeline" seek semantics; this VM only issues seek-by-seconds commands.
 */
class PlayerViewModel(
    private val deps: TvDependencies,
    private val itemId: String,
    private val startSeconds: Double,
) : ViewModel() {

    private val player: RomeFlixPlayer = deps.createPlayer()

    /** The Media3 player, for binding to `PlayerView`. */
    val mediaPlayer get() = player.player

    val state: StateFlow<PlayerUiState> = player.state

    private val _loadError = MutableStateFlow<String?>(null)
    val loadError: StateFlow<String?> = _loadError.asStateFlow()

    private val _nextEpisodeId = MutableStateFlow<String?>(null)
    val nextEpisodeId: StateFlow<String?> = _nextEpisodeId.asStateFlow()

    private var baseUrl: String? = null
    private var profileId: String? = null
    private var currentItemId: String = itemId
    private var wasPlaying = false

    init {
        viewModelScope.launch {
            baseUrl = deps.activeServer().first()?.baseUrl
            profileId = deps.activeProfileId().first()
            start(itemId, startSeconds)
        }
        observePauses()
        startProgressTicker()
    }

    private suspend fun start(id: String, start: Double) {
        currentItemId = id
        // The player needs the item's Card for the timeline length (duration) and
        // the on-screen title; fetch it up front (best-effort) and reuse it to
        // resolve the next episode.
        val base = baseUrl
        val item = base?.let { deps.item(it, id, profileId).getOrNull() }
        deps.resolvePlayback(id, start).fold(
            onSuccess = { source ->
                _loadError.value = null
                // load() also starts playback (playWhenReady) and probes the mode.
                player.load(source, item ?: Card(id = id, type = "", title = ""))
                resolveNextEpisode(item)
            },
            onFailure = { e ->
                _loadError.value = e.message ?: "No se pudo iniciar la reproducción."
            },
        )
    }

    fun togglePlayPause() = player.togglePlay()

    fun seekForward() = player.skip(10.0)

    fun seekBackward() = player.skip(-10.0)

    fun setQuality(quality: String) = player.setQuality(Quality.fromParam(quality))

    fun selectAudioTrack(id: String) = player.selectAudioTrack(id)

    fun selectSubtitleTrack(id: String?) = player.selectSubtitleTrack(id)

    /** Play the next episode in place (reuses the same player). */
    fun playNext() {
        val next = _nextEpisodeId.value ?: return
        viewModelScope.launch {
            saveProgress()
            _nextEpisodeId.value = null
            start(next, 0.0)
        }
    }

    /** Best-effort final save; safe to call before navigating away. */
    fun onExit() {
        player.pause()
        viewModelScope.launch { saveProgress() }
    }

    private fun observePauses() {
        viewModelScope.launch {
            state.collect { s ->
                if (wasPlaying && !s.isPlaying) saveProgress()
                wasPlaying = s.isPlaying
            }
        }
    }

    private fun startProgressTicker() {
        viewModelScope.launch {
            while (isActive) {
                kotlinx.coroutines.delay(10_000)
                if (state.value.isPlaying) saveProgress()
            }
        }
    }

    private suspend fun saveProgress() {
        val base = baseUrl ?: return
        val pid = profileId ?: return
        val s = state.value
        if (s.positionSeconds <= 0.0) return
        deps.saveProgress(base, pid, currentItemId, s.positionSeconds, s.durationSeconds.takeIf { it > 0 })
    }

    private suspend fun resolveNextEpisode(card: Card?) {
        _nextEpisodeId.value = null
        val base = baseUrl ?: return
        card ?: return
        val show = card.show ?: return
        val season = card.season
        val episode = card.episode ?: return
        val detail = deps.show(base, romeflixSlugify(show)).getOrNull() ?: return

        // Same season, next episode number; else first episode of the next season.
        val ordered = detail.seasons.sortedBy { it.season }
        val currentSeason = ordered.firstOrNull { it.season == (season ?: it.season) }
        val nextInSeason = currentSeason?.episodes
            ?.firstOrNull { (it.episode ?: -1) == episode + 1 }
        if (nextInSeason != null) {
            _nextEpisodeId.value = nextInSeason.id
            return
        }
        val nextSeason = ordered.firstOrNull { it.season > (season ?: Int.MIN_VALUE) }
        _nextEpisodeId.value = nextSeason?.episodes?.firstOrNull()?.id
    }

    override fun onCleared() {
        super.onCleared()
        player.release()
    }
}
