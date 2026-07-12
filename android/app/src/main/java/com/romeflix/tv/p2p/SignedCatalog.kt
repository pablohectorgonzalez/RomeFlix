package com.romeflix.tv.p2p

import com.romeflix.tv.core.Card
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull

/**
 * Signed catalog handling, byte-compatible with the Node mesh
 * (`share/src/catalog.js`). The signature covers the *canonical* JSON of the inner
 * `catalog` object (see [CanonicalJson]); verification uses the public key carried
 * by the invite code — never a key learned from the network.
 *
 * Parsing is defensive: any malformed field drops that item rather than throwing.
 */
internal object SignedCatalog {

    private val json = Json { ignoreUnknownKeys = true }
    private val HEX40 = Regex("^[a-f0-9]{40}$")
    private val BTIH = Regex("^magnet:\\?xt=urn:btih:([a-f0-9]{40})", RegexOption.IGNORE_CASE)

    /** Parse the raw catalog file bytes into a `{ catalog, sig }` object, or null. */
    fun parse(bytes: ByteArray): JsonObject? = try {
        json.parseToJsonElement(String(bytes, Charsets.UTF_8)) as? JsonObject
    } catch (t: Throwable) {
        null
    }

    /** Shallow structural validation, mirroring `validateCatalogShape`. */
    fun validateShape(signed: JsonObject): Boolean {
        val c = signed["catalog"] as? JsonObject ?: return false
        val v = (c["v"] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull
        if (v != 1) return false
        val node = c["node"] as? JsonObject ?: return false
        if (node.stringField("id") == null) return false
        if (c["items"] !is JsonArray) return false
        if (signed.stringField("sig") == null) return false
        return true
    }

    /**
     * Verify the ed25519 signature of a signed catalog against a raw 32-byte
     * public key. Mirrors `verifySignedCatalog`.
     */
    fun verify(signed: JsonObject, rawPublicKey: ByteArray): Boolean {
        val catalog: JsonElement = signed["catalog"] ?: return false
        val sigStr = signed.stringField("sig") ?: return false
        val sig = try {
            Base64Url.decode(sigStr)
        } catch (t: Throwable) {
            return false
        }
        val message = CanonicalJson.canonicalBytes(catalog)
        return Ed25519Verifier.verify(rawPublicKey, message, sig)
    }

    /**
     * Map a verified signed catalog into a [MeshNode] plus per-item playback refs.
     * Items with an invalid share id / magnet are skipped. Returns null only if the
     * envelope is missing its `catalog.node`.
     */
    fun map(signed: JsonObject, invite: Invite): ParsedCatalog? {
        val c = signed["catalog"] as? JsonObject ?: return null
        val node = c["node"] as? JsonObject ?: return null
        val nodeId = node.stringField("id") ?: return null
        val node8 = nodeId.take(8)
        val nodeName = node.stringField("name")?.ifBlank { null }
            ?: invite.name.ifBlank { null }
            ?: "RomeFlix"
        val updatedAt = c.stringField("updatedAt")
        val itemsArr = c["items"] as? JsonArray ?: JsonArray(emptyList())

        val cards = ArrayList<Card>(itemsArr.size)
        val refs = HashMap<String, MeshItemRef>(itemsArr.size)

        for (el in itemsArr) {
            val item = el as? JsonObject ?: continue
            val shareId = (item.stringField("shareId") ?: item.stringField("infoHash"))?.lowercase()
                ?: continue
            if (!HEX40.matches(shareId)) continue
            val infoHash = (item.stringField("infoHash") ?: shareId).lowercase()
            if (!HEX40.matches(infoHash)) continue
            val magnet = item.stringField("magnet")?.trim() ?: continue
            val bt = BTIH.find(magnet) ?: continue
            if (bt.groupValues[1].lowercase() != infoHash) continue

            val title = item.stringField("title") ?: item.stringField("name") ?: shareId
            val type = item.stringField("type") ?: "video"
            val category = item.stringField("category") ?: "home"
            val thumb = item.stringField("thumb")?.takeIf { it.startsWith("data:image/") }

            val card = Card(
                id = "mesh:$node8:$shareId",
                type = type,
                title = title,
                year = item.intField("year"),
                duration = item.doubleField("duration"),
                category = category,
                show = item.stringField("show"),
                season = item.intField("season"),
                episode = item.intField("episode"),
                nodeName = nodeName,
                node8 = node8,
                hasThumb = thumb != null
            )
            cards.add(card)
            refs[shareId] = MeshItemRef(shareId, infoHash, magnet, thumb)
        }

        val meshNode = MeshNode(nodeId, node8, nodeName, updatedAt, cards)
        return ParsedCatalog(nodeId, meshNode, refs)
    }

    data class ParsedCatalog(
        val nodeId: String,
        val node: MeshNode,
        val refs: Map<String, MeshItemRef>
    )

    private fun JsonObject.stringField(key: String): String? =
        (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

    private fun JsonObject.intField(key: String): Int? =
        (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull

    private fun JsonObject.doubleField(key: String): Double? =
        (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull
}
