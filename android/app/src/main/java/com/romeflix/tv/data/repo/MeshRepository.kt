package com.romeflix.tv.data.repo

import com.romeflix.tv.core.Card
import com.romeflix.tv.core.MeshNode
import com.romeflix.tv.core.PlaybackSource
import com.romeflix.tv.core.RomeFlixConstants
import com.romeflix.tv.data.prefs.PreferencesStore
import com.romeflix.tv.p2p.InviteResult
import com.romeflix.tv.p2p.MeshClient
import com.romeflix.tv.p2p.MeshException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json

/**
 * Repository for the on-device **P2P-direct** path: consuming items straight
 * from the BitTorrent swarm — byte-compatible with the Node mesh (`share/`) —
 * WITHOUT the Pi being online.
 *
 * It pairs the native [MeshClient] (jlibtorrent + NanoHTTPD + ed25519
 * verification, which resolves invites to verified [Card]s and streams them over
 * loopback) with the DURABLE subscription list this data layer persists in
 * [PreferencesStore] as [MeshNode]s. [MeshClient] only caches resolved nodes for
 * the session, so this repo is what makes a subscription survive a restart: it
 * keeps the invite `code`, re-resolves it on demand and aggregates the cards for
 * the hybrid Home feed ([LibraryRepository]).
 */
class MeshRepository(
    private val client: MeshClient,
    private val preferences: PreferencesStore,
    @Suppress("unused") private val json: Json // reserved for future catalog caching
) {

    /** Subscribed nodes, reactive to add/remove. */
    val nodes: Flow<List<MeshNode>> = preferences.meshNodes

    /**
     * Aggregated, verified catalog across all subscribed nodes, as cards. Nodes
     * not yet resolved this session are resolved lazily; a per-node failure
     * (offline seeders, bad signature) yields no items rather than breaking the
     * whole feed.
     */
    fun catalog(): Flow<List<Card>> = preferences.meshNodes.map { subscribed ->
        withContext(Dispatchers.IO) { subscribed.flatMap { cardsFor(it) } }
    }

    /** Verified catalog for a single subscribed node (by node8 or full id). */
    suspend fun catalog(node8OrId: String): Result<List<Card>> = io {
        val node = nodeByKey(node8OrId) ?: throw MeshException("Nodo P2P no encontrado")
        cardsFor(node)
    }

    /**
     * Subscribe to a node from an RFX1- invite code (or romeflix-mesh:// link)
     * and persist it. The client parses defensively and verifies the ed25519
     * signature over the catalog; a malformed/invalid code or a failed
     * download/verification fails.
     */
    suspend fun addNode(inviteCode: String): Result<MeshNode> = io {
        val code = inviteCode.trim()
        val invite = when (val parsed = client.parseInvite(code)) {
            is InviteResult.Ok -> parsed.invite
            is InviteResult.Error -> throw MeshException(parsed.message)
        }
        // Downloads + verifies the signed catalog (throws on any failure).
        val resolved = client.resolveNode(invite)
        val node = MeshNode(
            node8 = invite.node8,
            id = invite.id,
            name = resolved.name,
            code = code,
            cat = invite.cat,
            addedAt = null
        )
        preferences.upsertMeshNode(node)
        node
    }

    /** Unsubscribe from a node (by node8 or full id). */
    suspend fun removeNode(idOrNode8: String): Result<Unit> = io {
        preferences.removeMeshNode(idOrNode8)
    }

    /** Re-resolve a node's catalog and refresh its persisted summary. */
    suspend fun refreshNode(node8OrId: String): Result<MeshNode> = io {
        val node = nodeByKey(node8OrId) ?: throw MeshException("Nodo P2P no encontrado")
        val resolved = client.resolveInvite(node.code)
        val updated = node.copy(name = resolved.name)
        preferences.upsertMeshNode(updated)
        updated
    }

    /** Full detail for a `mesh:<node8>:<shareId>` card. */
    suspend fun detail(cardId: String): Result<Card> = io {
        ensureResolved(cardId)
        client.allItems().firstOrNull { it.id == cardId }
            ?: throw MeshException("Elemento P2P no encontrado")
    }

    /** Resolve a card id into the magnet/infoHash for direct playback. */
    suspend fun playbackSource(cardId: String): Result<PlaybackSource.MeshDirect> = io {
        ensureResolved(cardId)
        // MeshClient.playbackSource only reads the card id (→ shareId), so a
        // stub card carrying just the id is enough to look the item up.
        client.playbackSource(Card(id = cardId, type = "", title = ""))
            ?: throw MeshException("Ítem P2P desconocido")
    }

    /**
     * Start (or reuse) the local engine for a direct source and return a
     * `http://127.0.0.1:<port>/…` URL ExoPlayer can play with Range support
     * while the torrent downloads sequentially.
     */
    suspend fun localStreamUrl(source: PlaybackSource.MeshDirect): Result<String> =
        io { client.localStreamUrl(source) }

    /** True when [itemId] belongs to a subscribed node — i.e. playable directly. */
    suspend fun canPlayDirectly(itemId: String): Boolean {
        val node8 = RomeFlixConstants.parseMeshId(itemId)?.first ?: return false
        return nodeByKey(node8) != null
    }

    /* ---------------- internals ---------------- */

    private suspend fun nodeByKey(idOrNode8: String): MeshNode? {
        val key = idOrNode8.trim()
        return preferences.currentMeshNodes().firstOrNull { it.node8 == key || it.id == key }
    }

    /** Cards for one node; empty (not throwing) when its catalog cannot resolve. */
    private suspend fun cardsFor(node: MeshNode): List<Card> {
        client.cachedNode(node.id)?.let { return it.items }
        return runCatching { client.resolveInvite(node.code) }.getOrNull()?.items ?: emptyList()
    }

    /** Ensure the node owning [cardId] is resolved so its refs/items are available. */
    private suspend fun ensureResolved(cardId: String) {
        val node8 = RomeFlixConstants.parseMeshId(cardId)?.first ?: return
        val node = nodeByKey(node8) ?: return
        if (client.cachedNode(node.id) == null) runCatching { client.resolveInvite(node.code) }
    }

    private suspend inline fun <T> io(crossinline block: suspend () -> T): Result<T> =
        withContext(Dispatchers.IO) { runCatching { block() } }
}
