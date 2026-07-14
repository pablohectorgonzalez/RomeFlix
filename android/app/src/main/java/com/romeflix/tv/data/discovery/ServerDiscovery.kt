package com.romeflix.tv.data.discovery

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import com.romeflix.tv.core.DiscoveredServer
import com.romeflix.tv.core.RomeFlixConstants
import com.romeflix.tv.core.Status
import com.romeflix.tv.data.api.MediaUrls
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume

/**
 * Finds RomeFlix servers on the LAN via Android NSD (mDNS, `_http._tcp.`) and
 * confirms each candidate by calling GET /api/status — which also filters out
 * any non-RomeFlix HTTP service. Exposes a hot [servers] list driven by
 * [start]/[stop], matching how AppContainer/onboarding consume it.
 *
 * NSD can resolve only one service at a time on older platforms, so discovery
 * events are funneled through a single sequential worker: services are resolved
 * and verified one at a time.
 */
class ServerDiscovery(context: Context) {

    private val appContext = context.applicationContext
    private val nsd: NsdManager =
        appContext.getSystemService(Context.NSD_SERVICE) as NsdManager

    private val _servers = MutableStateFlow<List<DiscoveredServer>>(emptyList())

    /** Verified RomeFlix servers currently visible on the LAN. */
    val servers: StateFlow<List<DiscoveredServer>> = _servers.asStateFlow()

    // Lightweight, short-timeout stack used only to validate /api/status.
    private val probeClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(2, TimeUnit.SECONDS)
        .readTimeout(2, TimeUnit.SECONDS)
        .build()
    private val probeJson = Json { ignoreUnknownKeys = true; isLenient = true }

    private sealed interface Event {
        data class Found(val info: NsdServiceInfo) : Event
        data class Lost(val info: NsdServiceInfo) : Event
        // A server found by resolving the well-known `.local` hostname ourselves
        // (fallback for hardware where NSD service discovery does not work).
        data class FoundDirect(val name: String, val host: String, val port: Int) : Event
    }

    private var scope: CoroutineScope? = null
    private var listener: NsdManager.DiscoveryListener? = null

    // WiFi hardware filters inbound multicast to save power, which silently drops
    // the mDNS responses NSD relies on. Holding a MulticastLock while discovering
    // is required for discovery to work at all on Wi-Fi (e.g. Android TV boxes).
    private var multicastLock: WifiManager.MulticastLock? = null

    private fun acquireMulticastLock() {
        if (multicastLock != null) return
        val wifi = appContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
        multicastLock = wifi.createMulticastLock("romeflix-nsd").apply {
            setReferenceCounted(false)
            runCatching { acquire() }
        }
    }

    private fun releaseMulticastLock() {
        multicastLock?.let { lock -> runCatching { if (lock.isHeld) lock.release() } }
        multicastLock = null
    }

    /** Begin (or resume) LAN discovery. Idempotent. */
    @Synchronized
    fun start(serviceType: String = RomeFlixConstants.MDNS_SERVICE_TYPE) {
        if (listener != null) return
        acquireMulticastLock()
        val workerScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        val events = Channel<Event>(Channel.UNLIMITED)
        // Worker owns `found` so its state is never touched concurrently.
        val found = LinkedHashMap<String, DiscoveredServer>()

        val discoveryListener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(type: String) { /* no-op */ }
            override fun onDiscoveryStopped(type: String) { /* no-op */ }
            override fun onServiceFound(info: NsdServiceInfo) { events.trySend(Event.Found(info)) }
            override fun onServiceLost(info: NsdServiceInfo) { events.trySend(Event.Lost(info)) }
            override fun onStartDiscoveryFailed(type: String, errorCode: Int) { events.close() }
            override fun onStopDiscoveryFailed(type: String, errorCode: Int) { /* no-op */ }
        }

        workerScope.launch {
            for (event in events) {
                when (event) {
                    is Event.Found -> {
                        val resolved = resolveService(event.info) ?: continue
                        val host = hostOf(resolved) ?: continue
                        val port = resolved.port
                        val root = RomeFlixConstants.apiBaseUrl(host, if (port <= 0) RomeFlixConstants.DEFAULT_SERVER_PORT else port)
                        if (found.containsKey(root)) continue
                        val status = probe(host, port) ?: continue
                        found[root] = DiscoveredServer(name = status.name, host = host, port = port)
                        _servers.value = found.values.toList()
                    }
                    is Event.Lost -> {
                        val name = event.info.serviceName ?: continue
                        val before = found.size
                        found.entries.removeAll { it.value.name == name }
                        if (found.size != before) _servers.value = found.values.toList()
                    }
                    is Event.FoundDirect -> {
                        val root = RomeFlixConstants.apiBaseUrl(event.host, event.port)
                        if (!found.containsKey(root)) {
                            found[root] = DiscoveredServer(name = event.name, host = event.host, port = event.port)
                            _servers.value = found.values.toList()
                        }
                    }
                }
            }
        }

        // Fallback discovery: resolve the well-known `romeflix.local` hostname over
        // mDNS ourselves and probe it. Covers hardware where NSD service discovery
        // silently finds nothing (common on budget Android TV). Retries so a server
        // that comes online later is still picked up.
        workerScope.launch {
            val host = RomeFlixConstants.DEFAULT_MDNS_HOST
            val port = RomeFlixConstants.DEFAULT_SERVER_PORT
            while (isActive) {
                val alreadyFound = _servers.value.any { it.host == host }
                if (!alreadyFound) {
                    val ip = MdnsResolver.resolveA(host)
                    if (ip != null) {
                        val status = probe(ip, port)
                        if (status != null) events.trySend(Event.FoundDirect(status.name, ip, port))
                    }
                }
                delay(5000)
            }
        }

        scope = workerScope
        listener = discoveryListener
        runCatching { nsd.discoverServices(serviceType, NsdManager.PROTOCOL_DNS_SD, discoveryListener) }
            .onFailure { stop() }
    }

    /** Stop discovery and clear the visible list. */
    @Synchronized
    fun stop() {
        listener?.let { runCatching { nsd.stopServiceDiscovery(it) } }
        listener = null
        scope?.cancel()
        scope = null
        releaseMulticastLock()
        _servers.value = emptyList()
    }

    /** Resolve a single service into host/port, or null on failure. */
    private suspend fun resolveService(info: NsdServiceInfo): NsdServiceInfo? =
        suspendCancellableCoroutine { cont ->
            @Suppress("DEPRECATION")
            val resolveListener = object : NsdManager.ResolveListener {
                override fun onServiceResolved(resolved: NsdServiceInfo) = cont.safeResume(resolved)
                override fun onResolveFailed(failed: NsdServiceInfo, errorCode: Int) = cont.safeResume(null)
            }
            @Suppress("DEPRECATION")
            runCatching { nsd.resolveService(info, resolveListener) }.onFailure { cont.safeResume(null) }
        }

    /** GET /api/status against host:port; returns the parsed status or null. */
    private suspend fun probe(host: String, port: Int): Status? = withContext(Dispatchers.IO) {
        val root = RomeFlixConstants.apiBaseUrl(host, if (port <= 0) RomeFlixConstants.DEFAULT_SERVER_PORT else port)
        runCatching {
            val request = Request.Builder().url(root + "status").get().build()
            probeClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return@runCatching null
                val body = response.body?.string() ?: return@runCatching null
                probeJson.decodeFromString(Status.serializer(), body)
            }
        }.getOrNull()
    }

    private fun hostOf(info: NsdServiceInfo): String? {
        @Suppress("DEPRECATION")
        val address = info.host?.hostAddress ?: return null
        return if (address.contains(':')) "[$address]" else address // bracket IPv6 literal
    }

    companion object {
        /**
         * Validate a hand-typed server. Returns the parsed [Status] on success —
         * used both by discovery and by manual "add server" entry.
         */
        suspend fun probe(baseUrl: String, client: OkHttpClient = OkHttpClient()): Status? =
            withContext(Dispatchers.IO) {
                runCatching {
                    val request = Request.Builder().url(MediaUrls.apiBase(baseUrl) + "status").get().build()
                    client.newCall(request).execute().use { response ->
                        if (!response.isSuccessful) return@runCatching null
                        val body = response.body?.string() ?: return@runCatching null
                        Json { ignoreUnknownKeys = true; isLenient = true }
                            .decodeFromString(Status.serializer(), body)
                    }
                }.getOrNull()
            }

        /**
         * Normalise a hand-typed server into a clean origin. Accepts a bare host
         * or IP, a host:port, or a full URL. Defaults to http; keeps an explicit
         * port. Returns null on obviously malformed input.
         */
        fun normalizeManualInput(raw: String): String? {
            var input = raw.trim()
            if (input.isEmpty()) return null
            if (!input.contains("://")) input = "http://$input"
            val uri = runCatching { java.net.URI(input) }.getOrNull() ?: return null
            val host = uri.host?.takeIf { it.isNotBlank() } ?: return null
            val port = uri.port
            return if (port <= 0 || port == RomeFlixConstants.DEFAULT_SERVER_PORT) "http://$host" else "http://$host:$port"
        }
    }
}

/** Resume a continuation at most once, ignoring an already-resumed race. */
private fun <T> CancellableContinuation<T>.safeResume(value: T) {
    if (isActive) runCatching { resume(value) }
}
