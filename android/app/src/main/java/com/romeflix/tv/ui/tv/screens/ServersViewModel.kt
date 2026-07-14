package com.romeflix.tv.ui.tv.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.model.TvServer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class ServersViewModel(private val deps: TvDependencies) : ViewModel() {

    data class UiState(
        val discovered: List<TvServer> = emptyList(),
        val saved: List<TvServer> = emptyList(),
        val busy: Boolean = false,
        val message: String? = null,
    )

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    init {
        deps.startDiscovery()
        viewModelScope.launch {
            combine(deps.discoveredServers(), deps.savedServers()) { discovered, saved ->
                // Hide discovered entries the user has already saved (match by baseUrl).
                val savedUrls = saved.map { it.baseUrl }.toSet()
                discovered.filter { it.baseUrl !in savedUrls } to saved
            }.collect { (discovered, saved) ->
                _state.update { it.copy(discovered = discovered, saved = saved) }
            }
        }
    }

    override fun onCleared() {
        deps.stopDiscovery()
    }

    fun clearMessage() = _state.update { it.copy(message = null) }

    fun selectServer(server: TvServer, onSelected: () -> Unit) {
        viewModelScope.launch {
            deps.useDiscoveredServer(server)
            onSelected()
        }
    }

    fun addManualServer(name: String, host: String, port: Int, onAdded: () -> Unit) {
        if (host.isBlank()) {
            _state.update { it.copy(message = "Escribe la dirección del servidor.") }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(busy = true, message = null) }
            deps.addManualServer(name, host, port).fold(
                onSuccess = { server ->
                    deps.setActiveServer(server.baseUrl)
                    _state.update { it.copy(busy = false) }
                    onAdded()
                },
                onFailure = { e ->
                    _state.update {
                        it.copy(busy = false, message = e.message ?: "No se pudo añadir el servidor.")
                    }
                },
            )
        }
    }

    fun removeServer(server: TvServer) {
        viewModelScope.launch { deps.removeServer(server.baseUrl) }
    }

    fun addMeshNode(code: String, onAdded: () -> Unit) {
        if (code.isBlank()) {
            _state.update { it.copy(message = "Escribe el código del nodo (8 caracteres)") }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(busy = true, message = null) }
            deps.addMeshNode(code.trim()).fold(
                onSuccess = { node ->
                    _state.update {
                        it.copy(busy = false, message = "Nodo P2P añadido: ${node.name}")
                    }
                    onAdded()
                },
                onFailure = { e ->
                    _state.update {
                        it.copy(busy = false, message = e.message ?: "Código de invitación inválido.")
                    }
                },
            )
        }
    }
}
