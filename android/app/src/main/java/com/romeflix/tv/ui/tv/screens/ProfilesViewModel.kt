package com.romeflix.tv.ui.tv.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.model.TvProfile
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class ProfilesViewModel(private val deps: TvDependencies) : ViewModel() {

    data class UiState(
        val loading: Boolean = true,
        val error: String? = null,
        val profiles: List<TvProfile> = emptyList(),
        val busy: Boolean = false,
    )

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    init {
        viewModelScope.launch { reload() }
    }

    private suspend fun baseUrl(): String? = deps.activeServer().first()?.baseUrl

    private suspend fun reload() {
        val base = baseUrl()
        if (base == null) {
            _state.update { it.copy(loading = false, error = "No hay un servidor seleccionado.") }
            return
        }
        _state.update { it.copy(loading = true, error = null) }
        deps.listProfiles(base).fold(
            onSuccess = { list -> _state.update { it.copy(loading = false, profiles = list) } },
            onFailure = { e -> _state.update { it.copy(loading = false, error = e.message ?: "No se pudieron cargar los perfiles.") } },
        )
    }

    fun retry() = viewModelScope.launch { reload() }

    fun selectProfile(profile: TvProfile, onSelected: () -> Unit) {
        viewModelScope.launch {
            deps.setActiveProfile(profile.id)
            onSelected()
        }
    }

    fun createProfile(name: String, avatar: String) {
        if (name.isBlank()) return
        viewModelScope.launch {
            val base = baseUrl() ?: return@launch
            _state.update { it.copy(busy = true) }
            deps.createProfile(base, name.trim(), avatar).fold(
                onSuccess = { _state.update { it.copy(busy = false) }; reload() },
                onFailure = { e -> _state.update { it.copy(busy = false, error = e.message) } },
            )
        }
    }

    fun deleteProfile(profile: TvProfile) {
        viewModelScope.launch {
            val base = baseUrl() ?: return@launch
            deps.deleteProfile(base, profile.id)
            reload()
        }
    }
}
