package com.romeflix.tv.ui.phone.profiles

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.core.Profile
import com.romeflix.tv.core.SavedServer
import com.romeflix.tv.di.AppContainer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

sealed interface ProfilesUiState {
    data object Loading : ProfilesUiState
    data class Ready(
        val profiles: List<Profile>,
        val busy: Boolean = false,
        val error: String? = null,
    ) : ProfilesUiState

    data class Error(val message: String) : ProfilesUiState
}

/** Profiles: "¿Quién está viendo?" — list, create (emoji avatar) and delete, max 8. */
class ProfilesViewModel(private val container: AppContainer) : ViewModel() {

    private val _state = MutableStateFlow<ProfilesUiState>(ProfilesUiState.Loading)
    val state: StateFlow<ProfilesUiState> = _state.asStateFlow()

    val maxProfiles = 8

    init {
        load()
    }

    fun load() {
        viewModelScope.launch {
            val server = activeServer()
            if (server == null) {
                _state.value = ProfilesUiState.Error("No hay ningún servidor conectado")
                return@launch
            }
            _state.value = ProfilesUiState.Loading
            runCatching { container.serverRepository.profiles(server.apiBaseUrl).getOrThrow() }
                .onSuccess { _state.value = ProfilesUiState.Ready(it) }
                .onFailure { _state.value = ProfilesUiState.Error(it.message ?: "No se pudieron cargar los perfiles") }
        }
    }

    fun choose(profile: Profile, onChosen: () -> Unit) {
        viewModelScope.launch {
            container.prefs.setActiveProfile(profile.id)
            onChosen()
        }
    }

    fun create(name: String, avatar: String) {
        val current = _state.value
        if (current !is ProfilesUiState.Ready) return
        if (current.profiles.size >= maxProfiles) {
            _state.value = current.copy(error = "Máximo $maxProfiles perfiles")
            return
        }
        viewModelScope.launch {
            val server = activeServer() ?: return@launch
            _state.value = current.copy(busy = true, error = null)
            runCatching { container.serverRepository.createProfile(server.apiBaseUrl, name.trim(), avatar).getOrThrow() }
                .onSuccess { created ->
                    _state.value = ProfilesUiState.Ready(current.profiles + created)
                }
                .onFailure {
                    _state.value = current.copy(busy = false, error = it.message ?: "No se pudo crear el perfil")
                }
        }
    }

    fun delete(profile: Profile) {
        val current = _state.value
        if (current !is ProfilesUiState.Ready) return
        viewModelScope.launch {
            val server = activeServer() ?: return@launch
            runCatching { container.serverRepository.deleteProfile(server.apiBaseUrl, profile.id) }
                .onSuccess { _state.value = ProfilesUiState.Ready(current.profiles.filterNot { it.id == profile.id }) }
                .onFailure { _state.value = current.copy(error = it.message ?: "No se pudo borrar el perfil") }
        }
    }

    private suspend fun activeServer(): SavedServer? = container.prefs.activeServer.first()
}
