package com.romeflix.tv.di

import android.content.Context
import com.romeflix.tv.BuildConfig
import com.romeflix.tv.core.Card
import com.romeflix.tv.core.DiscoveredServer
import com.romeflix.tv.core.ItemDetail
import com.romeflix.tv.core.LibraryResponse
import com.romeflix.tv.core.MeshIdentity
import com.romeflix.tv.core.PlaybackSource
import com.romeflix.tv.core.Progress
import com.romeflix.tv.core.RomeFlixConstants
import com.romeflix.tv.core.SavedServer
import com.romeflix.tv.p2p.MeshCode
import com.romeflix.tv.core.SeriesMeta
import com.romeflix.tv.core.ShowDetail
import com.romeflix.tv.core.Status
import com.romeflix.tv.data.api.ApiFactory
import com.romeflix.tv.data.discovery.ServerDiscovery
import com.romeflix.tv.data.prefs.PreferencesStore
import com.romeflix.tv.data.repo.LibraryRepository
import com.romeflix.tv.data.repo.MeshRepository
import com.romeflix.tv.data.repo.ServerRepository
import com.romeflix.tv.p2p.LocalStreamServer
import com.romeflix.tv.p2p.MeshClient
import com.romeflix.tv.p2p.TorrentEngine
import com.romeflix.tv.player.MeshStreamResolver
import com.romeflix.tv.player.RomeFlixPlayer
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.model.TvMeshNode
import com.romeflix.tv.ui.tv.model.TvProfile
import com.romeflix.tv.ui.tv.model.TvServer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import java.util.concurrent.TimeUnit

private const val MESH_LAN_TAG = "RfxMeshLan"

/**
 * Manual dependency-injection root (no Hilt/kapt — deliberately, to keep the
 * build simple and predictable). One instance is created in
 * [com.romeflix.tv.RomeFlixApp.onCreate].
 *
 * It also *is* the [TvDependencies] adapter the TV UI collects through
 * `LocalTvDependencies`, mapping the concrete data/p2p/player types onto the
 * small TV-facing surface. The phone UI, by contrast, reads the concrete
 * repositories/preferences/discovery directly ([serverRepository], [prefs],
 * [discovery], [meshRepository], [createPlayer]).
 *
 * Everything is `by lazy`, so a server-only session never constructs the native
 * jlibtorrent engine (its `.so` libraries only load on a real device / matching
 * ABI emulator); the torrent stack is built the first time a P2P item is played.
 */
class AppContainer(context: Context) : TvDependencies {

    val appContext: Context = context.applicationContext

    /** Application-scoped coroutine scope for long-lived work. */
    val applicationScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    /** Shared, lenient JSON codec used by Retrofit and the P2P catalog parser. */
    val json: Json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        isLenient = true
        coerceInputValues = true
    }

    /**
     * Base OkHttp client for REST and media. The read timeout is generous
     * because a transcode/mesh stream can take up to ~50 s to send its first
     * byte; there is no call timeout so a long video body streams uninterrupted.
     */
    val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .apply {
                if (BuildConfig.DEBUG) {
                    addInterceptor(HttpLoggingInterceptor().apply {
                        level = HttpLoggingInterceptor.Level.BASIC
                    })
                }
            }
            .build()
    }

    /* ---------------- data layer (server) ---------------- */

    /** DataStore-backed settings: saved servers, active selection, P2P nodes. */
    val prefs: PreferencesStore by lazy { PreferencesStore(appContext) }

    /** mDNS/NSD `_http._tcp.` discovery of RomeFlix servers on the LAN. */
    val discovery: ServerDiscovery by lazy { ServerDiscovery(appContext) }

    /** Caches one Retrofit [com.romeflix.tv.data.api.RomeFlixApi] per server. */
    val apiFactory: ApiFactory by lazy { ApiFactory(httpClient, json) }

    /** REST client for every server (each call takes the target `baseUrl`). */
    val serverRepository: ServerRepository by lazy { ServerRepository(apiFactory, prefs, discovery) }

    /* ---------------- P2P-direct layer (jlibtorrent) ---------------- */

    private val torrentEngine: TorrentEngine by lazy { TorrentEngine(cacheDir = appContext.cacheDir) }
    private val localStreamServer: LocalStreamServer by lazy { LocalStreamServer(torrentEngine) }
    private val meshClient: MeshClient by lazy { MeshClient(torrentEngine, localStreamServer) }

    /** On-device P2P repository (subscribe by RFX1- code, play from the swarm). */
    val meshRepository: MeshRepository by lazy {
        MeshRepository(meshClient, prefs, json, ::resolveMeshCodeViaLan)
    }

    /**
     * Resolve an 8-char node code to its full RFX1- invite by asking the RomeFlix
     * servers reachable on this LAN — the reliable, DHT-free path when the node is
     * on the same network (its own web already serves this identity). Returns the
     * matching node's `inviteCode`, or null when no local server owns that code (so
     * [MeshRepository] falls back to the DHT rendezvous for the remote case).
     */
    /** A RomeFlix server reachable on the LAN, as a (name, host, port) triple. */
    private data class LanCandidate(val name: String, val host: String, val port: Int) {
        val apiBaseUrl: String get() = RomeFlixConstants.apiBaseUrl(host, port)
    }

    /**
     * Discovered (mDNS) + saved servers, deduped by host:port, with a brief wait for
     * the first mDNS result so a code entered on a fresh screen still finds the node.
     */
    private suspend fun lanCandidates(): List<LanCandidate> {
        discovery.start()
        var discovered = discovery.servers.value
        var waitedMs = 0
        while (discovered.isEmpty() && waitedMs < 3_000) {
            delay(300); waitedMs += 300; discovered = discovery.servers.value
        }
        val saved = runCatching { prefs.servers.first() }.getOrDefault(emptyList())
        val out = LinkedHashMap<String, LanCandidate>()
        discovered.forEach { out.putIfAbsent("${it.host}:${it.port}", LanCandidate(it.name, it.host, it.port)) }
        saved.forEach { out.putIfAbsent("${it.host}:${it.port}", LanCandidate(it.name, it.host, it.port)) }
        return out.values.toList()
    }

    /** The LAN server whose mesh identity `code` equals [code], with its identity. */
    private suspend fun matchLanCandidate(code: String): Pair<LanCandidate, MeshIdentity>? {
        val target = code.trim().uppercase()
        if (target.isEmpty() || !MeshCode.looksLikeCode(target)) return null
        val candidates = lanCandidates()
        android.util.Log.i(MESH_LAN_TAG, "matchLan($target): ${candidates.size} candidatos ${candidates.map { it.apiBaseUrl }}")
        for (c in candidates) {
            val ident = serverRepository.meshIdentity(c.apiBaseUrl).getOrNull()
            if (ident == null) {
                android.util.Log.i(MESH_LAN_TAG, "  ${c.apiBaseUrl} -> no alcanzable")
                continue
            }
            android.util.Log.i(MESH_LAN_TAG, "  ${c.apiBaseUrl} -> code=${ident.code}")
            if (ident.code?.trim()?.uppercase() == target) {
                android.util.Log.i(MESH_LAN_TAG, "  ¡MATCH! ${c.apiBaseUrl}")
                return c to ident
            }
        }
        android.util.Log.i(MESH_LAN_TAG, "matchLan($target): sin coincidencia local")
        return null
    }

    /** Resolve a short code to its RFX1- invite via a LAN server (P2P fallback path). */
    private suspend fun resolveMeshCodeViaLan(code: String): String? =
        matchLanCandidate(code)?.second?.inviteCode?.takeIf { it.isNotBlank() }

    /**
     * Resolve a short code to a reachable LAN server so the UI can connect to the
     * node directly over HTTP (its full library, reliably) instead of the BitTorrent
     * swarm — which does not connect peers here even on the same LAN. Returns null
     * when no local node owns the code (→ remote P2P fallback).
     */
    suspend fun lanServerForCode(code: String): DiscoveredServer? =
        matchLanCandidate(code)?.let { (c, ident) ->
            DiscoveredServer(name = ident.name.ifBlank { c.name }, host = c.host, port = c.port)
        }

    /** Unifies the server rows with the direct-P2P catalog into one Home feed. */
    val libraryRepository: LibraryRepository by lazy {
        LibraryRepository(serverRepository, meshRepository, prefs)
    }

    /**
     * A fresh Media3 player. The mesh resolver is a closure, so it only touches
     * (and thus initialises) the native torrent stack when a [PlaybackSource.MeshDirect]
     * is actually resolved — server playback never loads jlibtorrent.
     */
    override fun createPlayer(): RomeFlixPlayer = RomeFlixPlayer(
        context = appContext,
        httpClient = httpClient,
        meshResolver = MeshStreamResolver { source -> meshRepository.localStreamUrl(source).getOrThrow() }
    )

    /* =====================================================================
     * TvDependencies — adapts the internals above onto the TV UI's surface.
     * Suspend functions return kotlin.Result (failures captured); flows are cold.
     * ===================================================================== */

    // ---- servers ----

    override fun discoveredServers(): Flow<List<TvServer>> =
        discovery.servers.map { list -> list.map { TvServer.fromHostPort(it.name, it.host, it.port) } }

    override fun startDiscovery() = discovery.start()
    override fun stopDiscovery() = discovery.stop()

    override fun savedServers(): Flow<List<TvServer>> =
        prefs.servers.map { list -> list.map(::toTvServer) }

    override fun activeServer(): Flow<TvServer?> =
        prefs.activeServer.map { it?.let(::toTvServer) }

    override suspend fun setActiveServer(baseUrl: String?) = prefs.setActiveServer(baseUrl)

    override suspend fun addManualServer(name: String, host: String, port: Int): Result<TvServer> =
        runCatching {
            val tv = TvServer.fromHostPort(name, host, port)
            // Keyed by its /api base URL so setActiveServer/removeServer(baseUrl) match.
            prefs.upsertServer(SavedServer(id = tv.baseUrl, name = tv.name, host = tv.host, port = tv.port, manual = true))
            tv
        }

    override suspend fun useDiscoveredServer(server: TvServer) {
        // A discovered entry is not yet in the saved list, so activeServer (id → SavedServer)
        // would resolve to null. Persist it first, then activate it.
        prefs.upsertServer(SavedServer(id = server.baseUrl, name = server.name, host = server.host, port = server.port, manual = false))
        prefs.setActiveServer(server.baseUrl)
    }

    override suspend fun removeServer(baseUrl: String) = prefs.removeServer(baseUrl)

    // ---- profiles ----

    override fun activeProfileId(): Flow<String?> = prefs.activeProfileId

    override suspend fun setActiveProfile(id: String?) = prefs.setActiveProfile(id)

    override suspend fun listProfiles(baseUrl: String): Result<List<TvProfile>> =
        serverRepository.profiles(baseUrl).map { list -> list.map { TvProfile(it.id, it.name, it.avatar) } }

    override suspend fun createProfile(baseUrl: String, name: String, avatar: String): Result<TvProfile> =
        serverRepository.createProfile(baseUrl, name, avatar).map { TvProfile(it.id, it.name, it.avatar) }

    override suspend fun deleteProfile(baseUrl: String, id: String): Result<Unit> =
        serverRepository.deleteProfile(baseUrl, id)

    // ---- library / detail / search ----

    override suspend fun library(baseUrl: String, profileId: String?): Result<LibraryResponse> =
        serverRepository.library(baseUrl, profileId)

    override suspend fun item(baseUrl: String, itemId: String, profileId: String?): Result<Card> =
        serverRepository.item(baseUrl, itemId, profileId).map { it.toCard() }

    override suspend fun show(baseUrl: String, slug: String): Result<ShowDetail> =
        serverRepository.show(baseUrl, slug)

    override suspend fun search(baseUrl: String, query: String): Result<List<Card>> =
        serverRepository.search(baseUrl, query)

    // ---- status / maintenance ----

    override suspend fun status(baseUrl: String): Result<Status> = serverRepository.status(baseUrl)

    override suspend fun rescan(baseUrl: String): Result<Unit> = serverRepository.rescan(baseUrl)

    override suspend fun refreshMetadata(baseUrl: String): Result<Unit> =
        serverRepository.refreshMetadata(baseUrl)

    override suspend fun setMetadataEnabled(baseUrl: String, enabled: Boolean): Result<Unit> =
        serverRepository.setMetadataEnabled(baseUrl, enabled)

    // ---- progress ----

    override suspend fun saveProgress(
        baseUrl: String,
        profileId: String,
        itemId: String,
        position: Double,
        duration: Double?,
    ): Result<Unit> = serverRepository.saveProgress(baseUrl, profileId, itemId, position, duration)

    override suspend fun progress(baseUrl: String, profileId: String): Result<Map<String, Double>> =
        serverRepository.progress(baseUrl, profileId).map { entries -> entries.mapValues { it.value.position } }

    // ---- P2P mesh nodes ----

    override fun meshNodes(): Flow<List<TvMeshNode>> =
        meshRepository.nodes.map { list -> list.map { TvMeshNode(id = it.node8, name = it.name) } }

    override suspend fun addMeshNode(inviteCode: String): Result<TvMeshNode> =
        meshRepository.addNode(inviteCode).map { TvMeshNode(id = it.node8, name = it.name) }

    override suspend fun removeMeshNode(id: String) {
        meshRepository.removeNode(id)
    }

    override suspend fun meshCatalog(nodeId: String): Result<List<Card>> = meshRepository.catalog(nodeId)

    // ---- image URLs ----

    override fun posterUrl(baseUrl: String, id: String): String = serverRepository.posterUrl(baseUrl, id)
    override fun backdropUrl(baseUrl: String, id: String): String = serverRepository.backdropUrl(baseUrl, id)
    override fun thumbUrl(baseUrl: String, id: String): String = serverRepository.thumbUrl(baseUrl, id)

    // ---- playback ----

    override suspend fun resolvePlayback(itemId: String, startSeconds: Double): Result<PlaybackSource> =
        runCatching {
            // P2P-direct only when the mesh id's node is subscribed locally; a
            // "shared on the network" row item from the server whose node8 we do
            // not seed is played through the Pi's /stream proxy, exactly like web.
            if (RomeFlixConstants.isMeshId(itemId) && meshRepository.canPlayDirectly(itemId)) {
                meshRepository.playbackSource(itemId).getOrThrow().copy(startSeconds = startSeconds)
            } else {
                val server = prefs.activeServer.first()
                    ?: throw IllegalStateException("No hay ningún servidor conectado")
                serverRepository.serverSource(server.apiBaseUrl, itemId, startSeconds)
            }
        }

    /* ---------------- mappers ---------------- */

    private fun toTvServer(server: SavedServer): TvServer =
        TvServer.fromHostPort(server.name, server.host, server.port)

    /** Fold an item-detail response into a [Card], surfacing resume + meta. */
    private fun ItemDetail.toCard(): Card = Card(
        id = id,
        type = type ?: "video",
        title = title,
        year = year,
        duration = duration,
        category = category,
        show = show,
        season = season,
        episode = episode,
        progress = resumePosition?.let { Progress(position = it, duration = duration) },
        meta = meta?.let {
            SeriesMeta(
                title = it.title,
                overview = it.overview,
                genres = it.genres,
                tmdbRating = it.tmdbRating,
                source = it.source,
                poster = it.poster,
                backdrop = it.backdrop,
            )
        },
        tmdbRating = tmdbRating ?: meta?.tmdbRating,
        metaSource = metaSource ?: meta?.source,
        genres = genres.ifEmpty { meta?.genres ?: emptyList() },
        hasArt = hasArt,
        nodeName = nodeName,
        node8 = node8,
        hasThumb = hasThumb,
    )
}
