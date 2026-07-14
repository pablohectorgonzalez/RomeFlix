package com.romeflix.tv.p2p

import android.util.Base64
import com.romeflix.tv.core.Card
import com.romeflix.tv.core.PlaybackSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.ConcurrentHashMap

/**
 * Direct P2P mesh access, byte-compatible with the Node mesh. Given an `RFX1-`
 * invite it downloads the node's signed catalog torrent (by its `cat` infoHash),
 * verifies the ed25519 signature with the invite's public key, and exposes the
 * verified items as [Card]s. It also bridges playback: it starts the item's torrent
 * in [TorrentEngine] and returns a loopback URL from [LocalStreamServer].
 *
 * This is the P2P-side implementation of the `MeshRepository` role from the client
 * contract. Because that interface is owned by `data/repo/` (a different module in
 * the workflow) and its exact Kotlin signature is not visible here, this class does
 * not declare `: MeshRepository`; the `data/` layer wraps or adapts these methods.
 * The intended surface is documented on each public method so the two align.
 *
 * All heavy work runs on [Dispatchers.IO]; parsing an invite is pure and stays on
 * the caller's thread.
 */
class MeshClient(
    private val engine: TorrentEngine,
    private val server: LocalStreamServer
) {

    private data class ResolvedNode(val node: MeshNode, val refs: Map<String, MeshItemRef>)

    private val nodes = ConcurrentHashMap<String, ResolvedNode>()

    /** Parse (no network) an `RFX1-` code or `romeflix-mesh://` link. */
    fun parseInvite(code: String?): InviteResult = InviteCodec.decode(code)

    /**
     * Resolve a node from an invite string: parse, download + verify its catalog,
     * cache its items, and return the [MeshNode]. Throws [MeshException] on any
     * malformed code, download failure, or signature mismatch.
     */
    suspend fun resolveInvite(code: String?): MeshNode {
        return when (val r = parseInvite(code)) {
            is InviteResult.Ok -> resolveNode(r.invite)
            is InviteResult.Error -> throw MeshException(r.message)
        }
    }

    /**
     * Resolve a node from its 8-char short code — fully decentralized, no server.
     * Derives the code's rendezvous public key, reads the node's record from the
     * DHT (BEP44) at `sha1(codePub)`, verifies the record's public key hashes back
     * to the typed code (anti-spoof), then resolves its catalog like an invite.
     */
    suspend fun resolveByCode(rawCode: String): MeshNode = withContext(Dispatchers.IO) {
        val code = MeshCode.normalize(rawCode)
        if (!MeshCode.looksLikeCode(code)) throw MeshException("El código debe tener 8 caracteres")
        engine.start()
        server.startServer()

        val codePub = MeshCode.codePublicKey(code)
        val bytes = engine.dhtGetMutable(codePub, CODE_RESOLVE_TIMEOUT_SEC)
            ?: throw MeshException("No se encontró el nodo \"$code\" en la red. ¿Está encendido y con internet?")

        val record = try {
            JSONObject(String(bytes, Charsets.UTF_8))
        } catch (t: Throwable) {
            throw MeshException("La ficha del nodo es ilegible")
        }
        val pkB64 = record.optString("pk", "")
        if (pkB64.isEmpty()) throw MeshException("La ficha del nodo no trae clave pública")
        val rawPk = try {
            Base64.decode(pkB64, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
        } catch (t: Throwable) {
            throw MeshException("Clave pública inválida en la ficha del nodo")
        }
        if (rawPk.size != 32) throw MeshException("Clave pública inválida en la ficha del nodo")
        // Bind the code to the key: reject any record whose key does not hash to it.
        if (MeshCode.codeForPublicKey(rawPk) != code) {
            throw MeshException("La ficha no corresponde al código (posible suplantación)")
        }

        val cat = record.optString("cat", "")
        val name = record.optString("name", "").ifBlank { code }
        val trackers = mutableListOf<String>()
        (record.optJSONArray("tr") ?: JSONArray()).let { arr ->
            for (i in 0 until arr.length()) arr.optString(i, "").takeIf { it.isNotBlank() }?.let(trackers::add)
        }
        val idHex = rawPk.joinToString("") { "%02x".format(it) }
        val invite = Invite(
            id = idHex,
            node8 = idHex.take(8),
            pk = pkB64,
            rawPublicKey = rawPk,
            name = name,
            cat = cat,
            trackers = trackers
        )
        resolveNode(invite)
    }

    /** Resolve from either an 8-char short code (via the DHT) or an RFX1- invite. */
    suspend fun resolveAny(codeOrInvite: String?): MeshNode {
        val s = codeOrInvite?.trim().orEmpty()
        return if (MeshCode.looksLikeCode(s)) resolveByCode(s) else resolveInvite(s)
    }

    /** Resolve a node from an already-parsed [Invite]. */
    suspend fun resolveNode(invite: Invite): MeshNode = withContext(Dispatchers.IO) {
        engine.start()
        server.startServer()

        val magnet = buildCatalogMagnet(invite)
        val bytes = try {
            engine.fetchCatalog(magnet, MAX_CATALOG_BYTES, CATALOG_TIMEOUT_MS)
        } catch (t: Throwable) {
            throw MeshException("No se pudo obtener el catálogo del nodo: ${t.message ?: "error"}")
        }

        val signed = SignedCatalog.parse(bytes)
            ?: throw MeshException("El catálogo del nodo es ilegible")
        if (!SignedCatalog.validateShape(signed)) {
            throw MeshException("El catálogo del nodo tiene un formato inválido")
        }
        // Verify with the invite's public key — never a key learned from the wire.
        if (!SignedCatalog.verify(signed, invite.rawPublicKey)) {
            throw MeshException("La firma del catálogo no es válida")
        }
        val parsed = SignedCatalog.map(signed, invite)
            ?: throw MeshException("El catálogo del nodo es inconsistente")
        // The catalog's own node id must match the one the invite vouches for.
        if (parsed.nodeId != invite.id) {
            throw MeshException("El catálogo no corresponde al nodo del código")
        }

        nodes[invite.id] = ResolvedNode(parsed.node, parsed.refs)
        parsed.node
    }

    /** Cached node by full id (64 hex), if it has been resolved this session. */
    fun cachedNode(nodeId: String): MeshNode? = nodes[nodeId]?.node

    /** Items of a resolved node (empty if not resolved). */
    fun items(nodeId: String): List<Card> = nodes[nodeId]?.node?.items ?: emptyList()

    /** All items across every resolved node — for the hybrid Home unification. */
    fun allItems(): List<Card> = nodes.values.flatMap { it.node.items }

    /**
     * Build a [PlaybackSource.MeshDirect] for a mesh [Card] whose id is
     * `mesh:<node8>:<shareId>`. Returns null if the item is unknown.
     */
    fun playbackSource(card: Card, startSeconds: Double = 0.0): PlaybackSource.MeshDirect? {
        val ref = refFor(card) ?: return null
        return PlaybackSource.MeshDirect(ref.infoHash, ref.magnet, startSeconds)
    }

    /**
     * Ensure the item's torrent is streaming and return the loopback URL that
     * Media3/ExoPlayer should open. Idempotent per infoHash.
     */
    suspend fun localStreamUrl(source: PlaybackSource.MeshDirect): String =
        withContext(Dispatchers.IO) {
            engine.start()
            server.startServer()
            val infoHash = engine.openStream(source.magnet)
            server.urlFor(infoHash)
        }

    /** Convenience: resolve a mesh [Card] straight to a playable loopback URL. */
    suspend fun localStreamUrl(card: Card, startSeconds: Double = 0.0): String {
        val source = playbackSource(card, startSeconds)
            ?: throw MeshException("Ítem de malla desconocido")
        return localStreamUrl(source)
    }

    private fun refFor(card: Card): MeshItemRef? {
        val shareId = card.id.substringAfterLast(':')
        for (n in nodes.values) {
            n.refs[shareId]?.let { return it }
        }
        return null
    }

    private fun buildCatalogMagnet(invite: Invite): String {
        val sb = StringBuilder("magnet:?xt=urn:btih:").append(invite.cat)
        for (t in invite.trackers) {
            sb.append("&tr=").append(URLEncoder.encode(t, "UTF-8"))
        }
        sb.append("&dn=").append(URLEncoder.encode("romeflix-catalog-${invite.node8}", "UTF-8"))
        return sb.toString()
    }

    companion object {
        private const val MAX_CATALOG_BYTES = 4L * 1024 * 1024 // 4 MiB
        private const val CATALOG_TIMEOUT_MS = 90_000L
        private const val CODE_RESOLVE_TIMEOUT_SEC = 20 // DHT BEP44 get is slow
    }
}
