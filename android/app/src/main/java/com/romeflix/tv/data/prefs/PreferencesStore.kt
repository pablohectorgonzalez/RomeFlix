package com.romeflix.tv.data.prefs

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.romeflix.tv.core.ActiveSelection
import com.romeflix.tv.core.MeshNode
import com.romeflix.tv.core.SavedServer
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.IOException

/** Single DataStore instance for the whole app. */
private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "romeflix")

/**
 * Typed, Flow-based persistence on DataStore Preferences: remembered servers,
 * the active server/profile selection, the subscribed P2P-direct nodes and the
 * app settings. Shared entities are stored as the core models (SavedServer /
 * ActiveSelection / MeshNode) so every module agrees on their shape. Lists and
 * objects are JSON blobs, decoded tolerantly — a corrupt value degrades to the
 * default rather than crashing. Reads are Flows; writes are suspend functions.
 */
class PreferencesStore(context: Context) {

    private val store = context.applicationContext.dataStore
    private val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        isLenient = true
        coerceInputValues = true
    }

    /* ---------------- remembered servers ---------------- */

    val servers: Flow<List<SavedServer>> =
        store.data.safe().map { decodeList<SavedServer>(it[KEY_SERVERS]) }

    /** Add or replace a server (matched by id), then persist. */
    suspend fun upsertServer(server: SavedServer) {
        editList<SavedServer>(KEY_SERVERS) { current ->
            current.filterNot { it.id == server.id } + server
        }
    }

    suspend fun removeServer(id: String) {
        editList<SavedServer>(KEY_SERVERS) { current -> current.filterNot { it.id == id } }
        // Drop the active pointer if it referenced the removed server.
        updateSelection { sel -> if (sel.serverId == id) sel.copy(serverId = null) else sel }
    }

    suspend fun setServers(entries: List<SavedServer>) = writeList(KEY_SERVERS, entries)

    /* ---------------- active selection ---------------- */

    val activeSelection: Flow<ActiveSelection> =
        store.data.safe().map { decodeSelection(it[KEY_ACTIVE]) }

    val activeServerId: Flow<String?> = activeSelection.map { it.serverId }
    val activeProfileId: Flow<String?> = activeSelection.map { it.profileId }

    /** The resolved active server (id → [SavedServer]), or null. */
    val activeServer: Flow<SavedServer?> =
        combine(servers, activeServerId) { list, id ->
            id?.let { active -> list.firstOrNull { it.id == active } }
        }

    suspend fun setActiveServer(id: String?) {
        // Switching servers clears the profile: profiles are per-server.
        updateSelection { sel ->
            if (sel.serverId == id) sel else sel.copy(serverId = id, profileId = null)
        }
    }

    suspend fun setActiveProfile(id: String?) {
        updateSelection { sel -> sel.copy(profileId = id) }
    }

    /* ---------------- P2P-direct nodes ---------------- */

    val meshNodes: Flow<List<MeshNode>> =
        store.data.safe().map { decodeList<MeshNode>(it[KEY_MESH_NODES]) }

    /** Add or replace a subscribed node (matched by node8), then persist. */
    suspend fun upsertMeshNode(node: MeshNode) {
        editList<MeshNode>(KEY_MESH_NODES) { current ->
            current.filterNot { it.node8 == node.node8 } + node
        }
    }

    /** Remove a subscribed node by its node8 or full node id. */
    suspend fun removeMeshNode(idOrNode8: String) {
        editList<MeshNode>(KEY_MESH_NODES) { current ->
            current.filterNot { it.node8 == idOrNode8 || it.id == idOrNode8 }
        }
    }

    /** Snapshot of subscribed nodes (for the mesh engine to resolve on demand). */
    suspend fun currentMeshNodes(): List<MeshNode> =
        decodeList(store.data.safe().first()[KEY_MESH_NODES])

    /* ---------------- settings ---------------- */

    val settings: Flow<AppSettings> = store.data.safe().map { prefs ->
        prefs[KEY_SETTINGS]?.let { raw -> runCatching { json.decodeFromString<AppSettings>(raw) }.getOrNull() }
            ?: AppSettings()
    }

    suspend fun updateSettings(transform: (AppSettings) -> AppSettings) {
        store.edit { prefs ->
            val current = prefs[KEY_SETTINGS]
                ?.let { runCatching { json.decodeFromString<AppSettings>(it) }.getOrNull() }
                ?: AppSettings()
            prefs[KEY_SETTINGS] = json.encodeToString(transform(current))
        }
    }

    /* ---------------- internals ---------------- */

    private fun decodeSelection(raw: String?): ActiveSelection {
        if (raw.isNullOrEmpty()) return ActiveSelection()
        return runCatching { json.decodeFromString<ActiveSelection>(raw) }.getOrDefault(ActiveSelection())
    }

    private suspend fun updateSelection(transform: (ActiveSelection) -> ActiveSelection) {
        store.edit { prefs ->
            val current = decodeSelection(prefs[KEY_ACTIVE])
            prefs[KEY_ACTIVE] = json.encodeToString(transform(current))
        }
    }

    private inline fun <reified T> decodeList(raw: String?): List<T> {
        if (raw.isNullOrEmpty()) return emptyList()
        return runCatching { json.decodeFromString<List<T>>(raw) }.getOrDefault(emptyList())
    }

    private suspend inline fun <reified T> editList(
        key: Preferences.Key<String>,
        crossinline transform: (List<T>) -> List<T>
    ) {
        store.edit { prefs ->
            val current = decodeList<T>(prefs[key])
            prefs[key] = json.encodeToString(transform(current))
        }
    }

    private suspend inline fun <reified T> writeList(key: Preferences.Key<String>, entries: List<T>) {
        store.edit { prefs -> prefs[key] = json.encodeToString(entries) }
    }

    /** Swallow the transient IOException DataStore surfaces on a read fault. */
    private fun Flow<Preferences>.safe(): Flow<Preferences> = catch { cause ->
        if (cause is IOException) emit(emptyPreferences()) else throw cause
    }

    private companion object {
        val KEY_SERVERS = stringPreferencesKey("servers")
        val KEY_ACTIVE = stringPreferencesKey("active_selection")
        val KEY_MESH_NODES = stringPreferencesKey("mesh_nodes")
        val KEY_SETTINGS = stringPreferencesKey("settings")
    }
}
