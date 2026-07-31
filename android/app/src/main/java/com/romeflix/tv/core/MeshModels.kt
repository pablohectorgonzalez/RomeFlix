package com.romeflix.tv.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Models for the RomeFlix mesh, on two fronts:
 *
 *  1. Server-proxied management endpoints (`/api/mesh/(...)`) — the Pi administers a
 *     Share companion; these mirror share/src/api.js responses.
 *  2. Direct P2P interop types — the byte-compatible invite payload and signed
 *     catalog that the p2p/ engine parses/verifies, calqued from share/src.
 *
 * The [CatalogObject]/[CatalogItem]/[SignedCatalog] shapes MUST stay field-exact
 * with share/src/catalog.js because the ed25519 signature is verified over the
 * canonical JSON of `catalog` — see p2p/ for the verification.
 */

/* ---------------- management (proxied /api/mesh/(...)) ---------------- */

/** `GET /api/mesh/status` (share/src handleStatus); also used for Status.mesh. */
@Serializable
data class MeshStatus(
    val nodeId: String? = null,
    val node8: String? = null,
    val name: String? = null,
    val sharingCount: Int = 0,
    val peerCount: Int = 0,
    val activeStreams: Int = 0,
    val engine: String? = null,
    val enabled: Boolean = false
)

/** `GET/POST /api/mesh/identity`. */
@Serializable
data class MeshIdentity(
    val id: String,
    val node8: String,
    val name: String,
    val code: String? = null,
    val inviteCode: String? = null,
    val link: String? = null
)

/** `POST /api/mesh/identity` body (rename the node). */
@Serializable
data class RenameNodeRequest(val name: String)

/** One subscribed peer (`GET /api/mesh/peers`, and the add/refresh summaries). */
@Serializable
data class MeshPeer(
    val id: String,
    val node8: String,
    val name: String,
    val itemCount: Int = 0,
    val lastSyncAt: String? = null,
    val online: Boolean = false
)

/** `POST /api/mesh/peers` body (subscribe by invite code). */
@Serializable
data class AddPeerRequest(val code: String)

/** One item this device is seeding (`GET /api/mesh/shares`). */
@Serializable
data class MeshShare(
    val shareId: String,
    val itemId: String? = null,
    val title: String,
    val type: String = "video",
    val category: String = "home",
    val length: Long = 0,
    val seeding: Boolean = true
)

/**
 * `GET /api/mesh/catalog` aggregated remote items (share/src peers.aggregatedItems).
 * These carry the composite id `mesh:<node8>:<shareId>` used everywhere else.
 */
@Serializable
data class MeshCatalogResponse(val items: List<MeshCatalogItem> = emptyList())

@Serializable
data class MeshCatalogItem(
    val id: String,
    val node8: String,
    val nodeName: String? = null,
    val shareId: String,
    val title: String,
    val type: String? = null,
    val year: Int? = null,
    val show: String? = null,
    val season: Int? = null,
    val episode: Int? = null,
    val duration: Double? = null,
    val width: Int? = null,
    val height: Int? = null,
    val length: Long? = null,
    val category: String? = null,
    val hasThumb: Boolean = false
)

/* ---------------- direct P2P interop (byte-compatible with share/src) ---------------- */

/**
 * Decoded contents of an invite code: `"RFX1-" + base64url(JSON(this))`.
 * Byte-exact with share/src/invite.js `content`:
 *   pk  = raw ed25519 public key, base64url (32 bytes)
 *   cat = catalog infoHash (40 hex)
 *   tr  = embedded tracker URLs
 */
@Serializable
data class InviteContent(
    val v: Int = 1,
    val id: String,
    val pk: String,
    val name: String = "",
    val cat: String,
    val tr: List<String> = emptyList()
)

/**
 * Result of validating an invite in p2p/. Runtime crypto handles (KeyObject-like)
 * live in the engine; this shared model carries only the validated data.
 */
data class DecodedInvite(
    val id: String,
    val node8: String,
    val pk: String,
    val name: String,
    val cat: String,
    val trackers: List<String>
)

/** Signed catalog document (share/src/catalog.js): `{ catalog, sig }`. */
@Serializable
data class SignedCatalog(
    val catalog: CatalogObject,
    val sig: String
)

/**
 * The signed inner object. Key ordering does not matter for parsing, but the
 * ed25519 verification re-serializes this with sorted keys (canonical JSON), so
 * no field may be added that the signer did not include.
 */
@Serializable
data class CatalogObject(
    val v: Int = 1,
    val node: CatalogNode,
    val updatedAt: String? = null,
    val items: List<CatalogItem> = emptyList()
)

@Serializable
data class CatalogNode(
    val id: String,
    val name: String = ""
)

@Serializable
data class CatalogItem(
    val shareId: String,
    val infoHash: String,
    val magnet: String,
    val title: String,
    val type: String = "video",
    val category: String = "home",
    val name: String,
    val length: Long = 0,
    val year: Int? = null,
    val show: String? = null,
    val season: Int? = null,
    val episode: Int? = null,
    val duration: Double? = null,
    val width: Int? = null,
    val height: Int? = null,
    val container: String? = null,
    val vcodec: String? = null,
    val acodec: String? = null,
    @SerialName("thumb") val thumbDataUri: String? = null
)
