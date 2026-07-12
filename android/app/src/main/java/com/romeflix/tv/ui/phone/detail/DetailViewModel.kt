package com.romeflix.tv.ui.phone.detail

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.core.ItemDetail
import com.romeflix.tv.core.SavedServer
import com.romeflix.tv.core.ShowDetail
import com.romeflix.tv.di.AppContainer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

sealed interface DetailUiState {
    data object Loading : DetailUiState
    data class Movie(val baseUrl: String, val detail: ItemDetail) : DetailUiState
    data class Series(val baseUrl: String, val slug: String, val show: ShowDetail) : DetailUiState
    data class Error(val message: String) : DetailUiState
}

/**
 * Detail for a movie/episode/mesh item, or a series (with seasons + episodes).
 * The route id disambiguates: "show:<slug>" -> series, anything else -> item.
 */
class DetailViewModel(
    private val container: AppContainer,
    private val itemId: String,
) : ViewModel() {

    private val _state = MutableStateFlow<DetailUiState>(DetailUiState.Loading)
    val state: StateFlow<DetailUiState> = _state.asStateFlow()

    init {
        load()
    }

    fun load() {
        viewModelScope.launch {
            val server = activeServer()
            if (server == null) {
                _state.value = DetailUiState.Error("No hay ningún servidor conectado")
                return@launch
            }
            _state.value = DetailUiState.Loading
            val profile = container.prefs.activeProfileId.first()
            runCatching {
                if (itemId.startsWith("show:")) {
                    val slug = itemId.removePrefix("show:")
                    DetailUiState.Series(server.apiBaseUrl, slug, container.serverRepository.show(server.apiBaseUrl, slug).getOrThrow())
                } else {
                    DetailUiState.Movie(server.apiBaseUrl, container.serverRepository.item(server.apiBaseUrl, itemId, profile).getOrThrow())
                }
            }.onSuccess { _state.value = it }
                .onFailure { _state.value = DetailUiState.Error(it.message ?: "No se pudo cargar el detalle") }
        }
    }

    fun posterUrl(baseUrl: String, id: String): String = container.serverRepository.posterUrl(baseUrl, id)
    fun backdropUrl(baseUrl: String, id: String): String = container.serverRepository.backdropUrl(baseUrl, id)
    fun thumbUrl(baseUrl: String, id: String): String = container.serverRepository.thumbUrl(baseUrl, id)

    private suspend fun activeServer(): SavedServer? = container.prefs.activeServer.first()
}
