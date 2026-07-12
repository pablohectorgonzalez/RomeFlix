package com.romeflix.tv.core

import kotlinx.serialization.Serializable

/**
 * Client-only shared models (not part of the server API): persisted in DataStore
 * by data/prefs and consumed across data/repo and ui/. Kept in core/ so every
 * module agrees on their shape.
 */

/** A server the user has connected to, remembered across launches. */
@Serializable
data class SavedServer(
    val id: String,
    val name: String,
    val host: String,
    val port: Int = RomeFlixConstants.DEFAULT_SERVER_PORT,
    /** True when the user typed host/IP by hand rather than picking a discovery hit. */
    val manual: Boolean = false
) {
    /** Retrofit base URL, e.g. `http://romeflix.local/api/`. */
    val apiBaseUrl: String get() = RomeFlixConstants.apiBaseUrl(host, port)
}

/** A live mDNS/NSD discovery hit (not persisted until the user connects). */
data class DiscoveredServer(
    val name: String,
    val host: String,
    val port: Int
) {
    /**
     * Clean origin (no `/api`), matching [ServerConnection.baseUrl] and the
     * origin produced by manual entry, so the onboarding screen can dedupe a
     * discovered server against an already-saved one and connect to it.
     */
    val baseUrl: String
        get() = if (port <= 0 || port == RomeFlixConstants.DEFAULT_SERVER_PORT) "http://$host" else "http://$host:$port"
}

/**
 * A server the phone/tablet UI is pointed at. Distinct from [SavedServer] (the
 * DataStore record): this is the onboarding/session view keyed by its clean
 * [baseUrl] origin (`http://host[:port]`, no `/api`). `id` equals `baseUrl` for
 * saved entries, so the two are interchangeable when addressing a server.
 */
@Serializable
data class ServerConnection(
    val id: String,
    val name: String,
    val baseUrl: String,
    /** True when typed by hand rather than picked from discovery. */
    val manual: Boolean = false
)

/**
 * A P2P node the user subscribed to by pasting an RFX1- code. The signed catalog
 * is cached separately by p2p/; this is the durable subscription record.
 */
@Serializable
data class MeshNode(
    val node8: String,
    val id: String,
    val name: String,
    /** The original RFX1- code (kept so the catalog can be re-resolved/verified). */
    val code: String,
    /** Catalog infoHash embedded in the invite (40 hex). */
    val cat: String,
    val addedAt: String? = null
)

/** The currently selected profile id (persisted); null means "none chosen yet". */
@Serializable
data class ActiveSelection(
    val serverId: String? = null,
    val profileId: String? = null
)
