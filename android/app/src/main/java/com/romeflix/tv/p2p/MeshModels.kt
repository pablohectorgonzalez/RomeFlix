package com.romeflix.tv.p2p

import com.romeflix.tv.core.Card

/**
 * A resolved mesh node: its verified identity plus the catalog items it seeds,
 * already mapped to UI [Card]s (with `id = "mesh:<node8>:<shareId>"`).
 */
data class MeshNode(
    val id: String,
    val node8: String,
    val name: String,
    val updatedAt: String?,
    val items: List<Card>
)

/**
 * Playback reference for a single mesh item, kept out of [Card] (which has no
 * magnet/infoHash fields). Keyed by `shareId` inside a resolved node.
 */
data class MeshItemRef(
    val shareId: String,
    val infoHash: String,
    val magnet: String,
    val thumbDataUri: String?
)

/** Raised by [MeshClient] when an invite/catalog cannot be resolved or verified. */
class MeshException(message: String) : Exception(message)
