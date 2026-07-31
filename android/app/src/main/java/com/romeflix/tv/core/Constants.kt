package com.romeflix.tv.core

/**
 * Cross-cutting constants and small pure helpers shared by every module. No
 * Android dependencies here so this stays trivially testable and reusable.
 */
object RomeFlixConstants {

    const val APPLICATION_ID = "com.romeflix.tv"

    /* ---- server ---- */

    /** RomeFlix server default port (server/src/config.js `port: 80`). */
    const val DEFAULT_SERVER_PORT = 80

    /** API is mounted under `/api` on the server. */
    const val API_PATH = "api"

    /** Header the server sets to advertise the chosen playback mode. */
    const val MODE_HEADER = "X-RomeFlix-Mode"

    /* ---- discovery (mDNS / NSD) ---- */

    /** NSD service type for the RomeFlix HTTP server. */
    const val MDNS_SERVICE_TYPE = "_http._tcp."

    /** Well-known mDNS hostname a RomeFlix server announces (avahi). Resolved
     *  directly by the app since Android often can't resolve `.local` itself. */
    const val DEFAULT_MDNS_HOST = "romeflix.local"

    /* ---- profiles / progress ---- */

    const val MAX_PROFILES = 8

    /** Fraction of duration past which the server drops a title from "continue". */
    const val WATCHED_THRESHOLD = 0.92

    /** How often the player reports progress while playing. */
    const val PROGRESS_SAVE_INTERVAL_MS = 10_000L

    /** Seek step for the ±10s controls. */
    const val SEEK_STEP_MS = 10_000L

    /* ---- search ---- */

    const val SEARCH_DEBOUNCE_MS = 300L

    /* ---- P2P invite / catalog (byte-compatible with share/src) ---- */

    const val INVITE_PREFIX = "RFX1-"
    const val INVITE_LINK_PREFIX = "romeflix-mesh://"
    const val INVITE_VERSION = 1

    /**
     * DER SPKI prefix for an ed25519 public key. Prepending this to the raw
     * 32-byte key rebuilds an X.509 SubjectPublicKeyInfo that BouncyCastle can
     * parse — mirrors share/src/identity.js `ED25519_SPKI_PREFIX`.
     */
    const val ED25519_SPKI_PREFIX_HEX = "302a300506032b6570032100"

    /* ---- id shapes (mirrors server regexes) ---- */

    /** `mesh:<node8>:<shareId>` composite id. */
    val MESH_ID_REGEX = Regex("^mesh:[a-f0-9]{8}:[a-f0-9]{40}$")
    val NODE8_REGEX = Regex("^[a-f0-9]{8}$")
    val SHARE_ID_REGEX = Regex("^[a-f0-9]{40}$")
    val NODE_ID_REGEX = Regex("^[a-f0-9]{64}$")
    val LOCAL_ITEM_ID_REGEX = Regex("^[a-f0-9]{12}$")
    val SHOW_SLUG_REGEX = Regex("^[a-z0-9-]+$")

    fun isMeshId(id: String): Boolean = MESH_ID_REGEX.matches(id)

    /** Split a validated `mesh:<node8>:<shareId>` into its parts, or null. */
    fun parseMeshId(id: String): Pair<String, String>? {
        if (!isMeshId(id)) return null
        val parts = id.split(":")
        return parts[1] to parts[2]
    }

    /* ---- URL builders ---- */

    /** Retrofit base URL, always ending in a slash: `http://<host>:<port>/api/`. */
    fun apiBaseUrl(host: String, port: Int = DEFAULT_SERVER_PORT): String =
        "http://$host:$port/$API_PATH/"

    /** Absolute stream URL. [baseUrl] is an [apiBaseUrl] (ends with `api/`). */
    fun streamUrl(baseUrl: String, itemId: String, startSeconds: Double = 0.0, quality: String = "max"): String {
        val start = startSeconds.coerceAtLeast(0.0)
        // client=android: le pide al servidor el archivo DIRECTO cuando el códec es
        // reproducible por ExoPlayer, conservando TODAS las pistas de audio y
        // subtítulos (para poder cambiar idioma/subtítulos en el reproductor).
        return "${baseUrl}stream/$itemId?start=$start&quality=$quality&client=android"
    }

    /** HLS master playlist (streaming adaptativo/ABR). [baseUrl] termina en `api/`. */
    fun hlsMasterUrl(baseUrl: String, itemId: String): String = "${baseUrl}hls/$itemId/master.m3u8"

    fun posterUrl(baseUrl: String, itemId: String): String = "${baseUrl}poster/$itemId.jpg"
    fun backdropUrl(baseUrl: String, itemId: String): String = "${baseUrl}backdrop/$itemId.jpg"
    fun thumbUrl(baseUrl: String, itemId: String): String = "${baseUrl}thumb/$itemId.jpg"
}
