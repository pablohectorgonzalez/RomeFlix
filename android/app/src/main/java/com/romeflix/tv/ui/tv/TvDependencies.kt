package com.romeflix.tv.ui.tv

import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.romeflix.tv.core.Card
import com.romeflix.tv.core.LibraryResponse
import com.romeflix.tv.core.PlaybackSource
import com.romeflix.tv.core.ShowDetail
import com.romeflix.tv.core.Status
import com.romeflix.tv.player.RomeFlixPlayer
import com.romeflix.tv.ui.tv.model.TvMeshNode
import com.romeflix.tv.ui.tv.model.TvProfile
import com.romeflix.tv.ui.tv.model.TvServer
import kotlinx.coroutines.flow.Flow

/**
 * The single integration seam between the TV UI and the rest of the app.
 *
 * `di/AppContainer` (owned by the scaffolding agent) implements this interface,
 * adapting the concrete `data/repo` (ServerRepository/MeshRepository),
 * `data/prefs`, `data/discovery` and `player/RomeFlixPlayer` types onto the
 * small, UI-shaped surface below. Keeping the contract here means `ui/tv`
 * depends only on `core/` models, `player/RomeFlixPlayer` and its own DTOs.
 *
 * All suspend functions use [kotlin.Result] so callers fold success/failure
 * without a shared error type. Flows are cold and safe to collect in `compose`.
 */
interface TvDependencies {

    // ---- servers: discovery + persistence -------------------------------

    /** Servers currently announced on the LAN by NSD/mDNS (`_http._tcp`). */
    fun discoveredServers(): Flow<List<TvServer>>

    /** Begin/stop LAN discovery (NSD + direct mDNS of `romeflix.local`). */
    fun startDiscovery()
    fun stopDiscovery()

    /** Servers the user has saved (DataStore). */
    fun savedServers(): Flow<List<TvServer>>

    /** The server the app is currently pointed at, or null on first run. */
    fun activeServer(): Flow<TvServer?>

    suspend fun setActiveServer(baseUrl: String?)

    /** Persist a discovered server (so the active-server lookup resolves it) and activate it. */
    suspend fun useDiscoveredServer(server: TvServer)

    /** Persist a manually-typed server (host/IP + port). */
    suspend fun addManualServer(name: String, host: String, port: Int): Result<TvServer>

    suspend fun removeServer(baseUrl: String)

    // ---- profiles -------------------------------------------------------

    fun activeProfileId(): Flow<String?>

    suspend fun setActiveProfile(id: String?)

    suspend fun listProfiles(baseUrl: String): Result<List<TvProfile>>

    suspend fun createProfile(baseUrl: String, name: String, avatar: String): Result<TvProfile>

    suspend fun deleteProfile(baseUrl: String, id: String): Result<Unit>

    // ---- library / detail / search --------------------------------------

    suspend fun library(baseUrl: String, profileId: String?): Result<LibraryResponse>

    /**
     * Item detail. For a `show:<slug>` card call [show] instead. The adapter
     * must fold the server's `resumePosition` into [Card.progress] so the UI
     * can offer Resume.
     */
    suspend fun item(baseUrl: String, itemId: String, profileId: String?): Result<Card>

    suspend fun show(baseUrl: String, slug: String): Result<ShowDetail>

    suspend fun search(baseUrl: String, query: String): Result<List<Card>>

    // ---- status / maintenance -------------------------------------------

    suspend fun status(baseUrl: String): Result<Status>

    suspend fun rescan(baseUrl: String): Result<Unit>

    suspend fun refreshMetadata(baseUrl: String): Result<Unit>

    suspend fun setMetadataEnabled(baseUrl: String, enabled: Boolean): Result<Unit>

    // ---- progress -------------------------------------------------------

    suspend fun saveProgress(
        baseUrl: String,
        profileId: String,
        itemId: String,
        position: Double,
        duration: Double?,
    ): Result<Unit>

    /** Saved playback positions (seconds) keyed by item id for a profile. */
    suspend fun progress(baseUrl: String, profileId: String): Result<Map<String, Double>>

    // ---- P2P mesh nodes (jlibtorrent, server-independent) ---------------

    fun meshNodes(): Flow<List<TvMeshNode>>

    /** Parse & persist an `RFX1-…` invite code, subscribing to its catalog. */
    suspend fun addMeshNode(inviteCode: String): Result<TvMeshNode>

    suspend fun removeMeshNode(id: String)

    suspend fun meshCatalog(nodeId: String): Result<List<Card>>

    // ---- image URLs -----------------------------------------------------

    fun posterUrl(baseUrl: String, id: String): String

    fun backdropUrl(baseUrl: String, id: String): String

    fun thumbUrl(baseUrl: String, id: String): String

    // ---- playback -------------------------------------------------------

    /**
     * Resolve the concrete [PlaybackSource] for an item id at a start offset.
     * The adapter decides `Server` vs `MeshDirect` (mesh ids look like
     * `mesh:<node8>:<shareId>`) and provides the magnet/infoHash for P2P.
     */
    suspend fun resolvePlayback(itemId: String, startSeconds: Double): Result<PlaybackSource>

    /** A fresh, unbound player instance. The caller owns its lifecycle. */
    fun createPlayer(): RomeFlixPlayer
}

/** Provides [TvDependencies] to the whole TV composition tree. */
val LocalTvDependencies = staticCompositionLocalOf<TvDependencies> {
    error("TvDependencies no fue proporcionado por AppContainer")
}

/**
 * Obtain a [ViewModel] built from the ambient [TvDependencies]. Pass a stable
 * [key] (e.g. an item id) to scope a separate instance per navigation argument.
 */
@Composable
inline fun <reified VM : ViewModel> tvViewModel(
    key: String? = null,
    crossinline create: (TvDependencies) -> VM,
): VM {
    val deps = LocalTvDependencies.current
    return viewModel(key = key, factory = viewModelFactory { initializer { create(deps) } })
}
