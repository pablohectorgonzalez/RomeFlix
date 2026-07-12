package com.romeflix.tv.ui.tv.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.model.TvCardItem
import com.romeflix.tv.ui.tv.model.toTvItem
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class HomeViewModel(private val deps: TvDependencies) : ViewModel() {

    data class TvRow(val key: String, val title: String, val items: List<TvCardItem>)

    data class UiState(
        val loading: Boolean = true,
        val error: String? = null,
        val rows: List<TvRow> = emptyList(),
        val profileName: String? = null,
        val profileAvatar: String? = null,
    )

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    private var baseUrl: String? = null
    private var profileId: String? = null

    init {
        viewModelScope.launch {
            combine(deps.activeServer(), deps.activeProfileId()) { server, pid ->
                server?.baseUrl to pid
            }.collect { (base, pid) ->
                baseUrl = base
                profileId = pid
                load()
            }
        }
    }

    fun refresh() {
        viewModelScope.launch { load() }
    }

    private suspend fun load() {
        val base = baseUrl
        if (base == null) {
            _state.update { it.copy(loading = false, error = "No hay un servidor seleccionado.") }
            return
        }
        _state.update { it.copy(loading = true, error = null) }

        val active = deps.listProfiles(base).getOrNull()?.firstOrNull { it.id == profileId }

        deps.library(base, profileId).fold(
            onSuccess = { lib ->
                val rows = lib.rows
                    .map { row ->
                        TvRow(
                            key = row.key,
                            title = row.title,
                            items = row.items.map { it.toTvItem(row.key, base, deps) },
                        )
                    }
                    .filter { it.items.isNotEmpty() }
                _state.update {
                    it.copy(
                        loading = false,
                        error = null,
                        rows = rows,
                        profileName = active?.name,
                        profileAvatar = active?.avatar,
                    )
                }
            },
            onFailure = { e ->
                _state.update {
                    it.copy(loading = false, error = e.message ?: "No se pudo cargar la biblioteca.")
                }
            },
        )
    }
}
