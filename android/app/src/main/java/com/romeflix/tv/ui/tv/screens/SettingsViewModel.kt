package com.romeflix.tv.ui.tv.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.model.TvMeshNode
import com.romeflix.tv.ui.tv.model.TvServer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class SettingsViewModel(private val deps: TvDependencies) : ViewModel() {

    data class UiState(
        val serverName: String? = null,
        val version: String? = null,
        val itemCount: Int? = null,
        val driveCount: Int? = null,
        val scanning: Boolean = false,
        val metadataEnabled: Boolean = false,
        val activeBaseUrl: String? = null,
        val servers: List<TvServer> = emptyList(),
        val meshNodes: List<TvMeshNode> = emptyList(),
        val message: String? = null,
    )

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            combine(
                deps.savedServers(),
                deps.activeServer(),
                deps.meshNodes(),
            ) { servers, active, nodes ->
                Triple(servers, active, nodes)
            }.collect { (servers, active, nodes) ->
                _state.update {
                    it.copy(servers = servers, activeBaseUrl = active?.baseUrl, meshNodes = nodes)
                }
            }
        }
        viewModelScope.launch { loadStatus() }
    }

    private suspend fun loadStatus() {
        val base = deps.activeServer().first()?.baseUrl ?: return
        deps.status(base).onSuccess { status ->
            _state.update {
                it.copy(
                    serverName = status.name,
                    version = status.version,
                    itemCount = status.itemCount,
                    driveCount = status.drives.size,
                    scanning = status.scanning,
                    metadataEnabled = status.metadata?.enabled ?: false,
                )
            }
        }
    }

    private fun message(text: String) = _state.update { it.copy(message = text) }

    fun clearMessage() = _state.update { it.copy(message = null) }

    fun rescan() {
        viewModelScope.launch {
            val base = _state.value.activeBaseUrl ?: return@launch
            deps.rescan(base).fold(
                onSuccess = { message("Escaneo de la biblioteca iniciado.") },
                onFailure = { message(it.message ?: "No se pudo iniciar el escaneo.") },
            )
        }
    }

    fun refreshMetadata() {
        viewModelScope.launch {
            val base = _state.value.activeBaseUrl ?: return@launch
            deps.refreshMetadata(base).fold(
                onSuccess = { message("Actualización de metadatos iniciada.") },
                onFailure = { message(it.message ?: "No se pudo actualizar los metadatos.") },
            )
        }
    }

    fun toggleMetadata() {
        viewModelScope.launch {
            val base = _state.value.activeBaseUrl ?: return@launch
            val next = !_state.value.metadataEnabled
            deps.setMetadataEnabled(base, next).onSuccess {
                _state.update { it.copy(metadataEnabled = next) }
            }
        }
    }

    fun switchServer(server: TvServer) {
        viewModelScope.launch {
            deps.setActiveServer(server.baseUrl)
            loadStatus()
        }
    }

    fun removeServer(server: TvServer) {
        viewModelScope.launch { deps.removeServer(server.baseUrl) }
    }

    fun addMeshNode(code: String) {
        viewModelScope.launch {
            if (code.isBlank()) return@launch
            deps.addMeshNode(code.trim()).fold(
                onSuccess = { message("Nodo P2P añadido: ${it.name}") },
                onFailure = { message(it.message ?: "Código de invitación inválido.") },
            )
        }
    }

    fun removeMeshNode(node: TvMeshNode) {
        viewModelScope.launch { deps.removeMeshNode(node.id) }
    }

    fun switchProfile(onDone: () -> Unit) {
        viewModelScope.launch {
            deps.setActiveProfile(null)
            onDone()
        }
    }

    fun signOut(onDone: () -> Unit) {
        viewModelScope.launch {
            deps.setActiveServer(null)
            deps.setActiveProfile(null)
            onDone()
        }
    }
}
