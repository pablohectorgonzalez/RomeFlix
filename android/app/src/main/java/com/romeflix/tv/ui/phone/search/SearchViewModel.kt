package com.romeflix.tv.ui.phone.search

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.core.Card
import com.romeflix.tv.di.AppContainer
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.stateIn

sealed interface SearchUiState {
    data object Idle : SearchUiState
    data object Loading : SearchUiState
    data class Results(val query: String, val items: List<Card>, val baseUrl: String) : SearchUiState
    data class Error(val message: String) : SearchUiState
}

/** Debounced library search against the active server. */
@OptIn(FlowPreview::class, ExperimentalCoroutinesApi::class)
class SearchViewModel(private val container: AppContainer) : ViewModel() {

    private val _query = MutableStateFlow("")
    val query: StateFlow<String> = _query.asStateFlow()

    val state: StateFlow<SearchUiState> = _query
        .debounce(300)
        .mapLatest { raw ->
            val q = raw.trim()
            if (q.length < 2) return@mapLatest SearchUiState.Idle
            val server = container.prefs.activeServer.first()
                ?: return@mapLatest SearchUiState.Error("No hay ningún servidor conectado")
            runCatching { container.serverRepository.search(server.apiBaseUrl, q).getOrThrow() }
                .fold(
                    onSuccess = { SearchUiState.Results(q, it, server.apiBaseUrl) },
                    onFailure = { SearchUiState.Error(it.message ?: "No se pudo buscar") },
                )
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), SearchUiState.Idle)

    fun onQueryChange(value: String) {
        _query.value = value
    }

    fun posterUrl(baseUrl: String, card: Card): String =
        container.serverRepository.posterUrl(baseUrl, card.id)
}
