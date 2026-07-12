package com.romeflix.tv.ui.phone.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.core.Card
import com.romeflix.tv.core.Row
import com.romeflix.tv.core.SavedServer
import com.romeflix.tv.di.AppContainer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch

sealed interface HomeUiState {
    data object Loading : HomeUiState
    data class Ready(
        val serverName: String,
        val baseUrl: String,
        val profileId: String?,
        val rows: List<Row>,
        val hero: Card?,
        val refreshing: Boolean = false,
    ) : HomeUiState

    data class Error(val message: String) : HomeUiState
    data object NoServer : HomeUiState
}

class HomeViewModel(private val container: AppContainer) : ViewModel() {

    private val _state = MutableStateFlow<HomeUiState>(HomeUiState.Loading)
    val state: StateFlow<HomeUiState> = _state.asStateFlow()

    private var current: Pair<SavedServer?, String?> = null to null

    init {
        viewModelScope.launch {
            combine(
                container.prefs.activeServer,
                container.prefs.activeProfileId,
            ) { server, profile -> server to profile }
                .distinctUntilChanged()
                .collect { (server, profile) ->
                    current = server to profile
                    fetch(server, profile, showLoading = true)
                }
        }
    }

    fun refresh() {
        val (server, profile) = current
        fetch(server, profile, showLoading = false)
    }

    /** Resolve a poster URL for a card through the server (mesh ids resolve too). */
    fun posterUrl(baseUrl: String, card: Card): String =
        container.serverRepository.posterUrl(baseUrl, card.id)

    fun backdropUrl(baseUrl: String, id: String): String =
        container.serverRepository.backdropUrl(baseUrl, id)

    private fun fetch(server: SavedServer?, profile: String?, showLoading: Boolean) {
        if (server == null) {
            _state.value = HomeUiState.NoServer
            return
        }
        if (showLoading) _state.value = HomeUiState.Loading
        else (_state.value as? HomeUiState.Ready)?.let { _state.value = it.copy(refreshing = true) }

        viewModelScope.launch {
            runCatching { container.serverRepository.library(server.apiBaseUrl, profile).getOrThrow() }
                .onSuccess { response ->
                    _state.value = HomeUiState.Ready(
                        serverName = server.name,
                        baseUrl = server.apiBaseUrl,
                        profileId = profile,
                        rows = response.rows,
                        hero = pickHero(response.rows),
                    )
                }
                .onFailure {
                    _state.value = HomeUiState.Error(it.message ?: "No se pudo cargar la biblioteca")
                }
        }
    }

    /**
     * Choose a featured card for the hero: prefer something with real artwork
     * (enriched meta / poster) so the backdrop looks good, falling back to the
     * first available card. "Seguir viendo" is skipped as a hero source since a
     * half-watched item makes a poor showcase.
     */
    private fun pickHero(rows: List<Row>): Card? {
        val candidates = rows.filter { it.key != "continue" }.flatMap { it.items }
        return candidates.firstOrNull { it.hasArt || it.meta?.backdrop == true }
            ?: candidates.firstOrNull()
    }
}
