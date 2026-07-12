package com.romeflix.tv.data.prefs

import kotlinx.serialization.Serializable

/**
 * App-wide preferences (with safe defaults) persisted by [PreferencesStore].
 * The remembered servers, active selection and subscribed P2P nodes are stored
 * as the shared core models (SavedServer / ActiveSelection / MeshNode); only
 * these free-form settings are local to the data layer.
 */
@Serializable
data class AppSettings(
    /** Preferred transcode ceiling: one of "max" | "1080" | "720" | "480". */
    val preferredQuality: String = "max",
    /** Advertise/seed from this device on the P2P mesh (off by default). */
    val seedingEnabled: Boolean = false,
    /** Keep scanning the LAN for servers on the onboarding screen. */
    val autoDiscover: Boolean = true
)
