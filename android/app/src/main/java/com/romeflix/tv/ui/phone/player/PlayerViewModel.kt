package com.romeflix.tv.ui.phone.player

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.core.Card
import com.romeflix.tv.core.Quality
import com.romeflix.tv.di.AppContainer
import com.romeflix.tv.player.PlayerUiState
import com.romeflix.tv.player.ProgressReport
import com.romeflix.tv.player.RomeFlixPlayer
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * Owns a [RomeFlixPlayer] for one playback session. Resolves the concrete
 * [com.romeflix.tv.core.PlaybackSource] for [itemId] (server or P2P-direct),
 * drives the player, and persists the progress reports the player emits (~10 s
 * while playing, on pause and on teardown) through the server repository, per the
 * contract.
 *
 * The player itself handles the direct/native vs remux/transcode/mesh virtual
 * timeline seek semantics; this VM only issues high-level commands.
 */
class PlayerViewModel(
    private val container: AppContainer,
    private val itemId: String,
    private val startSeconds: Double,
) : ViewModel() {

    val player: RomeFlixPlayer = container.createPlayer()
    val state: StateFlow<PlayerUiState> = player.state

    private var baseUrl: String? = null
    private var profileId: String? = null

    init {
        viewModelScope.launch {
            val server = container.prefs.activeServer.first()
            baseUrl = server?.apiBaseUrl
            profileId = container.prefs.activeProfileId.first()
            start()
        }
        // The player publishes progress ticks; the UI is responsible for persisting them.
        viewModelScope.launch {
            player.progress.collect { report -> persist(report) }
        }
    }

    private suspend fun start() {
        // The player needs the item's Card for the virtual-timeline length
        // (duration) and the on-screen title; fetch it up front (best-effort).
        val base = baseUrl
        val item = base?.let { container.item(it, itemId, profileId).getOrNull() }
        container.resolvePlayback(itemId, startSeconds).fold(
            onSuccess = { source ->
                // load() also starts playback (playWhenReady) and probes the mode.
                player.load(source, item ?: Card(id = itemId, type = "", title = ""))
            },
            onFailure = {
                // Leave the player in its idle state; the surface stays black and
                // the user can go back. A dedicated error overlay is out of scope here.
            },
        )
    }

    fun togglePlay() = player.togglePlay()

    fun seekTo(seconds: Double) = player.seekTo(seconds)

    /** Relative jump for the ±10 s controls (negative rewinds). */
    fun seekBy(deltaSeconds: Double) = player.skip(deltaSeconds)

    fun setQuality(quality: String) {
        player.setQuality(Quality.fromParam(quality))
        // Remember the choice as the preferred ceiling ("max"/"1080"/"720"/"480").
        viewModelScope.launch { container.prefs.updateSettings { it.copy(preferredQuality = quality) } }
    }

    fun selectAudio(trackId: String) = player.selectAudioTrack(trackId)

    fun selectSubtitle(trackId: String?) = player.selectSubtitleTrack(trackId)

    private suspend fun persist(report: ProgressReport) {
        val base = baseUrl ?: return
        val pid = profileId ?: return
        container.serverRepository.saveProgress(
            base,
            pid,
            report.itemId,
            report.positionSeconds.toDouble(),
            report.durationSeconds.toDouble(),
        )
    }

    override fun onCleared() {
        super.onCleared()
        // Best-effort final save from the last known position. The VM scope is
        // being torn down, so run it on the long-lived application scope.
        val base = baseUrl
        val pid = profileId
        val snapshot = player.state.value
        if (base != null && pid != null && snapshot.positionSeconds > 0 && snapshot.durationSeconds > 0) {
            container.applicationScope.launch {
                container.serverRepository.saveProgress(
                    base, pid, itemId, snapshot.positionSeconds, snapshot.durationSeconds,
                )
            }
        }
        player.release()
    }
}
