package com.romeflix.tv.ui.phone.servers

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.core.DiscoveredServer
import com.romeflix.tv.core.RomeFlixConstants
import com.romeflix.tv.core.SavedServer
import com.romeflix.tv.core.ServerConnection
import com.romeflix.tv.di.AppContainer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** Onboarding: mDNS-discovered servers, saved servers, manual host and P2P code. */
data class ServersUiState(
    val discovered: List<DiscoveredServer> = emptyList(),
    val saved: List<ServerConnection> = emptyList(),
    val connecting: Boolean = false,
    val error: String? = null,
)

class ServersViewModel(private val container: AppContainer) : ViewModel() {

    private val local = MutableStateFlow(ConnectFlags())
    private data class ConnectFlags(val connecting: Boolean = false, val error: String? = null)

    val state: StateFlow<ServersUiState> =
        combine(
            container.discovery.servers,
            container.prefs.servers,
            local,
        ) { discovered, saved, flags ->
            // The DataStore stores SavedServer; the UI works in clean-origin
            // ServerConnection terms, so map across the boundary here.
            val savedConnections = saved.map { it.toConnection() }
            // Hide already-saved servers from the discovered list to avoid dupes.
            val savedUrls = savedConnections.map { it.baseUrl }.toSet()
            ServersUiState(
                discovered = discovered.filter { it.baseUrl !in savedUrls },
                saved = savedConnections,
                connecting = flags.connecting,
                error = flags.error,
            )
        }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ServersUiState())

    init {
        container.discovery.start()
    }

    override fun onCleared() {
        container.discovery.stop()
    }

    fun clearError() {
        local.value = local.value.copy(error = null)
    }

    fun connectDiscovered(server: DiscoveredServer, onSuccess: () -> Unit) {
        val port = normalizePort(server.port)
        connect(
            SavedServer(id = originOf(server.host, port), name = server.name, host = server.host, port = port),
            onSuccess,
        )
    }

    fun connectSaved(server: ServerConnection, onSuccess: () -> Unit) {
        // Already persisted: rebuild the SavedServer from its origin so the
        // reachability probe + re-activation reuse the same id.
        val parsed = parseOrigin(server.baseUrl)
        if (parsed == null) {
            local.value = ConnectFlags(error = "Dirección de servidor no válida")
            return
        }
        val (host, port) = parsed
        connect(
            SavedServer(id = server.id, name = server.name, host = host, port = port, manual = server.manual),
            onSuccess,
        )
    }

    fun connectManual(input: String, onSuccess: () -> Unit) {
        val parsed = parseHostEntry(input)
        if (parsed == null) {
            local.value = ConnectFlags(error = "Dirección de servidor no válida")
            return
        }
        val (host, port) = parsed
        connect(
            SavedServer(id = originOf(host, port), name = host, host = host, port = port, manual = true),
            onSuccess,
        )
    }

    /**
     * Add a node by its code. If the code belongs to a RomeFlix node reachable on
     * this LAN, connect to it directly over HTTP ([onServer] → its full library) —
     * reliable, and the media lives there. Only a remote code (no local owner)
     * takes the BitTorrent P2P path ([onP2p] → the shared catalog).
     */
    fun addP2pCode(code: String, onServer: () -> Unit, onP2p: () -> Unit) {
        val trimmed = code.trim()
        if (trimmed.isEmpty()) {
            local.value = ConnectFlags(error = "Pega el código del nodo (8 caracteres o un código RFX1-)")
            return
        }
        local.value = ConnectFlags(connecting = true)
        viewModelScope.launch {
            container.lanServerForCode(trimmed)?.let { lan ->
                val port = normalizePort(lan.port)
                connect(
                    SavedServer(id = originOf(lan.host, port), name = lan.name, host = lan.host, port = port),
                    onServer,
                )
                return@launch
            }
            runCatching { container.meshRepository.addNode(trimmed).getOrThrow() }
                .onSuccess {
                    local.value = ConnectFlags()
                    onP2p()
                }
                .onFailure {
                    local.value = ConnectFlags(error = it.message ?: "No se pudo añadir el nodo P2P")
                }
        }
    }

    fun removeSaved(server: ServerConnection) {
        viewModelScope.launch { container.prefs.removeServer(server.id) }
    }

    private fun connect(server: SavedServer, onSuccess: () -> Unit) {
        local.value = ConnectFlags(connecting = true)
        viewModelScope.launch {
            // Probe /status so we only persist servers we can actually reach
            // (status() already returns a captured Result and never throws).
            container.serverRepository.status(server.apiBaseUrl)
                .onSuccess { status ->
                    val named = server.copy(name = status.name.ifBlank { server.name })
                    container.prefs.upsertServer(named)
                    container.prefs.setActiveServer(named.id)
                    local.value = ConnectFlags()
                    onSuccess()
                }
                .onFailure {
                    local.value = ConnectFlags(error = "No se pudo conectar: ${it.message ?: "servidor no disponible"}")
                }
        }
    }

    /* ---------------- SavedServer <-> ServerConnection helpers ---------------- */

    /** Clean-origin projection the phone UI addresses a saved server by. */
    private fun SavedServer.toConnection(): ServerConnection =
        ServerConnection(id = id, name = name, baseUrl = originOf(host, port), manual = manual)

    /** Clean origin (`http://host[:port]`, no `/api`), matching DiscoveredServer.baseUrl. */
    private fun originOf(host: String, port: Int): String =
        if (port <= 0 || port == RomeFlixConstants.DEFAULT_SERVER_PORT) "http://$host" else "http://$host:$port"

    private fun normalizePort(port: Int): Int =
        if (port <= 0) RomeFlixConstants.DEFAULT_SERVER_PORT else port

    /** Split a stored `http://host[:port]` origin into host + port. */
    private fun parseOrigin(baseUrl: String): Pair<String, Int>? {
        val authority = baseUrl.trim().substringAfter("://", "").substringBefore('/')
        if (authority.isBlank()) return null
        val host = authority.substringBefore(':')
        if (host.isBlank()) return null
        val port = authority.substringAfter(':', "").toIntOrNull() ?: RomeFlixConstants.DEFAULT_SERVER_PORT
        return host to port
    }

    /** Normalise a manual host entry into host + port, or null when malformed. */
    private fun parseHostEntry(raw: String): Pair<String, Int>? {
        val value = raw.trim()
            .removePrefix("https://")
            .removePrefix("http://")
            .trimEnd('/')
        if (value.isBlank() || value.contains(' ')) return null
        val host = value.substringBefore(':')
        if (host.isBlank()) return null
        val portPart = value.substringAfter(':', "")
        val port = if (portPart.isEmpty()) RomeFlixConstants.DEFAULT_SERVER_PORT else portPart.toIntOrNull() ?: return null
        return host to port
    }
}
