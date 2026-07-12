package com.romeflix.tv.ui.tv.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.model.TvCardItem
import com.romeflix.tv.ui.tv.model.toTvItem
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

@OptIn(FlowPreview::class)
class SearchViewModel(private val deps: TvDependencies) : ViewModel() {

    data class UiState(
        val query: String = "",
        val loading: Boolean = false,
        val searched: Boolean = false,
        val results: List<TvCardItem> = emptyList(),
        val error: String? = null,
    )

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    private val queryFlow = MutableStateFlow("")

    init {
        viewModelScope.launch {
            queryFlow
                .debounce(300)
                .distinctUntilChanged()
                .collectLatest { q -> runSearch(q) }
        }
    }

    fun onQueryChange(query: String) {
        _state.update { it.copy(query = query) }
        queryFlow.value = query
    }

    private suspend fun runSearch(query: String) {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) {
            _state.update { it.copy(loading = false, searched = false, results = emptyList(), error = null) }
            return
        }
        val base = deps.activeServer().first()?.baseUrl
        if (base == null) {
            _state.update { it.copy(loading = false, error = "No hay un servidor seleccionado.") }
            return
        }
        _state.update { it.copy(loading = true, error = null) }
        deps.search(base, trimmed).fold(
            onSuccess = { cards ->
                val items = cards.map { it.toTvItem("search", base, deps) }
                _state.update { it.copy(loading = false, searched = true, results = items) }
            },
            onFailure = { e ->
                _state.update { it.copy(loading = false, searched = true, error = e.message ?: "Error en la búsqueda.") }
            },
        )
    }
}
