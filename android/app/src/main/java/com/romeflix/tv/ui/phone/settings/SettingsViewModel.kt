package com.romeflix.tv.ui.phone.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.core.MeshNode
import com.romeflix.tv.core.MeshPeer
import com.romeflix.tv.core.SavedServer
import com.romeflix.tv.core.Status
import com.romeflix.tv.di.AppContainer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

data class SettingsUiState(
    val serverName: String? = null,
    val baseUrl: String? = null,
    val status: Status? = null,
    val loading: Boolean = true,
    val error: String? = null,
    val nodes: List<MeshNode> = emptyList(),
    val peers: List<MeshPeer> = emptyList(),
    val notice: String? = null,
)

/** Ajustes: estado del servidor, re-escaneo, metadatos, nodos P2P y versión. */
class SettingsViewModel(private val container: AppContainer) : ViewModel() {

    private val _state = MutableStateFlow(SettingsUiState())
    val state: StateFlow<SettingsUiState> = _state.asStateFlow()

    init {
        // Direct P2P nodes are reactive (DataStore-backed).
        viewModelScope.launch {
            container.meshRepository.nodes.collect { nodes ->
                _state.value = _state.value.copy(nodes = nodes)
            }
        }
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            val server = activeServer()
            if (server == null) {
                _state.value = _state.value.copy(loading = false, error = "No hay ningún servidor conectado")
                return@launch
            }
            _state.value = _state.value.copy(loading = true, error = null, serverName = server.name, baseUrl = server.apiBaseUrl)
            runCatching { container.serverRepository.status(server.apiBaseUrl).getOrThrow() }
                .onSuccess { status ->
                    // Server-side mesh peers come from ServerRepository (the on-device
                    // MeshRepository has no server-peer listing); a failure degrades to none.
                    val peers = container.serverRepository.meshPeers(server.apiBaseUrl).getOrDefault(emptyList())
                    _state.value = _state.value.copy(loading = false, status = status, peers = peers)
                }
                .onFailure { _state.value = _state.value.copy(loading = false, error = it.message ?: "No se pudo obtener el estado") }
        }
    }

    fun rescan() = withServer { server ->
        runCatching { container.serverRepository.rescan(server.apiBaseUrl) }
        notify("Escaneo iniciado")
    }

    fun refreshMetadata() = withServer { server ->
        runCatching { container.serverRepository.refreshMetadata(server.apiBaseUrl, force = false) }
        notify("Actualizando metadatos…")
    }

    fun setMetadataEnabled(enabled: Boolean) = withServer { server ->
        runCatching { container.serverRepository.setMetadataEnabled(server.apiBaseUrl, enabled) }
            .onSuccess { refresh() }
    }

    fun addNode(code: String) {
        val trimmed = code.trim()
        if (trimmed.isEmpty()) {
            notify("Pega el código del nodo (8 caracteres o un código RFX1-)")
            return
        }
        viewModelScope.launch {
            runCatching { container.meshRepository.addNode(trimmed).getOrThrow() }
                .onSuccess { notify("Nodo P2P añadido") }
                .onFailure { notify(it.message ?: "No se pudo añadir el nodo") }
        }
    }

    fun removeNode(node: MeshNode) {
        viewModelScope.launch { runCatching { container.meshRepository.removeNode(node.id) } }
    }

    fun clearNotice() {
        _state.value = _state.value.copy(notice = null)
    }

    private fun notify(message: String) {
        _state.value = _state.value.copy(notice = message)
    }

    private fun withServer(block: suspend (SavedServer) -> Unit) {
        viewModelScope.launch {
            val server = activeServer() ?: return@launch
            block(server)
        }
    }

    private suspend fun activeServer(): SavedServer? = container.prefs.activeServer.first()
}
