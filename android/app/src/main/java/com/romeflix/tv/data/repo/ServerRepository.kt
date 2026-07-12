package com.romeflix.tv.data.repo

import com.romeflix.tv.core.Card
import com.romeflix.tv.core.DiscoveredServer
import com.romeflix.tv.core.ItemDetail
import com.romeflix.tv.core.ItemMeta
import com.romeflix.tv.core.LibraryResponse
import com.romeflix.tv.core.MeshIdentity
import com.romeflix.tv.core.MeshPeer
import com.romeflix.tv.core.MeshShare
import com.romeflix.tv.core.MeshStatus
import com.romeflix.tv.core.PlaybackSource
import com.romeflix.tv.core.Profile
import com.romeflix.tv.core.ProgressEntry
import com.romeflix.tv.core.ProgressUpdate
import com.romeflix.tv.core.RenameNodeRequest
import com.romeflix.tv.core.SavedServer
import com.romeflix.tv.core.ShowDetail
import com.romeflix.tv.core.Status
import com.romeflix.tv.core.AddPeerRequest
import com.romeflix.tv.core.CreateProfileRequest
import com.romeflix.tv.data.api.ApiFactory
import com.romeflix.tv.data.api.MatchCandidate
import com.romeflix.tv.data.api.MediaUrls
import com.romeflix.tv.data.api.MetadataEnabledRequest
import com.romeflix.tv.data.api.MetadataRefreshRequest
import com.romeflix.tv.data.api.RomeFlixApi
import com.romeflix.tv.data.api.SetMetadataRequest
import com.romeflix.tv.data.api.StreamMode
import com.romeflix.tv.data.api.ShareItemRequest
import com.romeflix.tv.data.discovery.ServerDiscovery
import com.romeflix.tv.data.prefs.PreferencesStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext

/**
 * The RomeFlix server client. A single instance serves every server the app
 * talks to: each method takes the target server's `baseUrl` (origin, `.../api`
 * or `.../api/` — all accepted), and [ApiFactory] caches one Retrofit service
 * per server.
 *
 * Every suspend call returns [kotlin.Result] (failures captured, never thrown
 * across the boundary) and runs on [Dispatchers.IO], returning the shared
 * `core/` shapes. The repo also owns URL construction, the pre-playback mode
 * probe, and thin pass-throughs to discovery/preferences so it can act as the
 * single server-side facade for the UI.
 */
class ServerRepository(
    private val apiFactory: ApiFactory,
    private val preferences: PreferencesStore,
    private val discovery: ServerDiscovery
) {

    private fun api(baseUrl: String): RomeFlixApi = apiFactory.create(baseUrl)

    /* ---------------- discovery / saved-server pass-throughs ---------------- */

    val discoveredServers: StateFlow<List<DiscoveredServer>> get() = discovery.servers
    fun startDiscovery() = discovery.start()
    fun stopDiscovery() = discovery.stop()

    val savedServers: Flow<List<SavedServer>> get() = preferences.servers
    val activeServer: Flow<SavedServer?> get() = preferences.activeServer

    /* ---------------- status & scan ---------------- */

    suspend fun status(baseUrl: String): Result<Status> = io { api(baseUrl).status() }

    /** Kick off a rescan. */
    suspend fun rescan(baseUrl: String): Result<Unit> = io { api(baseUrl).scan(); Unit }

    /* ---------------- library / detail / search ---------------- */

    suspend fun library(baseUrl: String, profileId: String?): Result<LibraryResponse> =
        io { api(baseUrl).library(profileId) }

    suspend fun item(baseUrl: String, itemId: String, profileId: String?): Result<ItemDetail> =
        io { api(baseUrl).item(itemId, profileId) }

    suspend fun show(baseUrl: String, slug: String): Result<ShowDetail> =
        io { api(baseUrl).show(slug) }

    suspend fun search(baseUrl: String, query: String): Result<List<Card>> =
        io { api(baseUrl).search(query).items }

    /* ---------------- playback ---------------- */

    /** Playback descriptor the player turns into a MediaItem (baseUrl ends `/api/`). */
    fun serverSource(baseUrl: String, itemId: String, startSeconds: Double): PlaybackSource.Server =
        PlaybackSource.Server(baseUrl = MediaUrls.apiBase(baseUrl), itemId = itemId, startSeconds = startSeconds)

    fun streamUrl(baseUrl: String, itemId: String, startSeconds: Double = 0.0, quality: String = "max"): String =
        MediaUrls.stream(baseUrl, itemId, startSeconds, quality)

    fun posterUrl(baseUrl: String, itemId: String): String = MediaUrls.poster(baseUrl, itemId)
    fun backdropUrl(baseUrl: String, itemId: String): String = MediaUrls.backdrop(baseUrl, itemId)
    fun thumbUrl(baseUrl: String, itemId: String): String = MediaUrls.thumb(baseUrl, itemId)

    /**
     * Probe the mode the server will use for an item (HEAD reading
     * `X-RomeFlix-Mode`). Never throws: a failure/absent header degrades to
     * [StreamMode.UNKNOWN], which the player treats as "use the virtual
     * timeline". Returns the same [StreamMode] `player/RomeFlixPlayer` consumes.
     */
    suspend fun streamMode(
        baseUrl: String,
        itemId: String,
        startSeconds: Double? = null,
        quality: String? = null
    ): StreamMode = withContext(Dispatchers.IO) {
        runCatching {
            val response = api(baseUrl).streamHead(itemId, startSeconds?.toLong(), quality)
            StreamMode.fromHeader(response.headers()[StreamMode.HEADER])
        }.getOrDefault(StreamMode.UNKNOWN)
    }

    /* ---------------- profiles ---------------- */

    suspend fun profiles(baseUrl: String): Result<List<Profile>> = io { api(baseUrl).profiles().profiles }

    suspend fun createProfile(baseUrl: String, name: String, avatar: String?): Result<Profile> =
        io { api(baseUrl).createProfile(CreateProfileRequest(name = name, avatar = avatar)) }

    suspend fun deleteProfile(baseUrl: String, id: String): Result<Unit> =
        io { api(baseUrl).deleteProfile(id); Unit }

    /* ---------------- progress ---------------- */

    suspend fun progress(baseUrl: String, profileId: String): Result<Map<String, ProgressEntry>> =
        io { api(baseUrl).progress(profileId) }

    /** Persist a position. Called on the ~10 s cadence, on pause and on exit. */
    suspend fun saveProgress(
        baseUrl: String,
        profileId: String,
        itemId: String,
        position: Double,
        duration: Double?
    ): Result<Unit> {
        // The server rejects a non-positive duration and treats
        // position/duration >= 0.92 as "watched", deleting the resume point.
        // Faking duration == position would make that ratio 1.0 and drop the
        // very entry we meant to save, so without a real duration we cannot
        // express a valid fraction: skip the ping instead of corrupting or
        // deleting the stored progress.
        val validDuration = duration?.takeIf { it > 0.0 } ?: return Result.success(Unit)
        return io {
            api(baseUrl).postProgress(
                ProgressUpdate(
                    profile = profileId,
                    item = itemId,
                    position = position,
                    duration = validDuration
                )
            )
            Unit
        }
    }

    /* ---------------- metadata (optional UI) ---------------- */

    suspend fun refreshMetadata(baseUrl: String, itemId: String? = null, force: Boolean = false): Result<Unit> =
        io { api(baseUrl).refreshMetadata(MetadataRefreshRequest(id = itemId, force = force)); Unit }

    suspend fun setMetadataEnabled(baseUrl: String, enabled: Boolean): Result<Unit> =
        io { api(baseUrl).setMetadataEnabled(MetadataEnabledRequest(enabled = enabled)); Unit }

    suspend fun matches(baseUrl: String, itemId: String, query: String? = null): Result<List<MatchCandidate>> =
        io { api(baseUrl).matches(itemId, query).candidates }

    suspend fun setMetadata(baseUrl: String, itemId: String, tmdbId: Int, type: String?, lock: Boolean = true): Result<ItemMeta?> =
        io { api(baseUrl).setMetadata(itemId, SetMetadataRequest(tmdbId = tmdbId, type = type, lock = lock)).meta }

    suspend fun clearMetadata(baseUrl: String, itemId: String): Result<Unit> =
        io { api(baseUrl).setMetadata(itemId, SetMetadataRequest(clear = true)); Unit }

    /* ---------------- mesh management (Pi companion) ---------------- */

    suspend fun meshStatus(baseUrl: String): Result<MeshStatus> = io { api(baseUrl).meshStatus() }
    suspend fun meshIdentity(baseUrl: String): Result<MeshIdentity> = io { api(baseUrl).meshIdentity() }
    suspend fun renameMeshNode(baseUrl: String, name: String): Result<MeshIdentity> =
        io { api(baseUrl).renameMeshNode(RenameNodeRequest(name)) }

    suspend fun meshPeers(baseUrl: String): Result<List<MeshPeer>> = io { api(baseUrl).meshPeers() }
    suspend fun addMeshPeer(baseUrl: String, inviteCode: String): Result<MeshPeer> =
        io { api(baseUrl).addMeshPeer(AddPeerRequest(inviteCode)) }
    suspend fun removeMeshPeer(baseUrl: String, node8: String): Result<Unit> =
        io { api(baseUrl).removeMeshPeer(node8); Unit }
    suspend fun refreshMeshPeer(baseUrl: String, node8: String): Result<MeshPeer> =
        io { api(baseUrl).refreshMeshPeer(node8) }

    suspend fun meshShares(baseUrl: String): Result<List<MeshShare>> = io { api(baseUrl).meshShares() }
    suspend fun shareItem(baseUrl: String, itemId: String): Result<MeshShare> =
        io { api(baseUrl).addMeshShare(ShareItemRequest(itemId)) }
    suspend fun unshareItem(baseUrl: String, shareId: String): Result<Unit> =
        io { api(baseUrl).removeMeshShare(shareId); Unit }

    /* ---------------- internals ---------------- */

    private suspend inline fun <T> io(crossinline block: suspend () -> T): Result<T> =
        withContext(Dispatchers.IO) { runCatching { block() } }
}
