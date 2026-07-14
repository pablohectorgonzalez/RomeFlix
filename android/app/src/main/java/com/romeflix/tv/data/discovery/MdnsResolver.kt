package com.romeflix.tv.data.discovery

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.net.DatagramPacket
import java.net.InetAddress
import java.net.MulticastSocket
import java.net.SocketTimeoutException
import kotlin.coroutines.coroutineContext

/**
 * Minimal multicast-DNS resolver for a single ".local" A record.
 *
 * Android's system resolver does not resolve mDNS hostnames via `getByName` on
 * many devices (notably budget Android TV boxes), and NSD service discovery is
 * unreliable on the same hardware. Since a RomeFlix server always announces the
 * well-known hostname `romeflix.local`, we query `224.0.0.251:5353` ourselves and
 * parse the A record. Requires a held [android.net.wifi.WifiManager.MulticastLock]
 * (ServerDiscovery holds one while active) so the Wi-Fi stack delivers the reply.
 */
object MdnsResolver {
    private const val MDNS_ADDR = "224.0.0.251"
    private const val MDNS_PORT = 5353

    /** Resolve e.g. "romeflix.local" to an IPv4 string, or null within [timeoutMs]. */
    suspend fun resolveA(hostname: String, timeoutMs: Long = 2500): String? = withContext(Dispatchers.IO) {
        withTimeoutOrNull(timeoutMs) {
            var socket: MulticastSocket? = null
            try {
                val group = InetAddress.getByName(MDNS_ADDR)
                socket = MulticastSocket(MDNS_PORT).apply {
                    reuseAddress = true
                    soTimeout = 400
                    runCatching { joinGroup(group) }
                }
                val query = buildAQuery(hostname)
                socket.send(DatagramPacket(query, query.size, group, MDNS_PORT))
                val buf = ByteArray(2048)
                while (coroutineContext.isActive) {
                    val packet = DatagramPacket(buf, buf.size)
                    try {
                        socket.receive(packet)
                    } catch (_: SocketTimeoutException) {
                        // Responder may have missed the first query; ask again.
                        socket.send(DatagramPacket(query, query.size, group, MDNS_PORT))
                        continue
                    }
                    val ip = parseAnswers(packet.data, packet.length, hostname)
                    if (ip != null) return@withTimeoutOrNull ip
                }
                null
            } catch (_: Exception) {
                null
            } finally {
                socket?.let { runCatching { it.close() } }
            }
        }
    }

    private fun buildAQuery(hostname: String): ByteArray {
        val out = ByteArrayOutputStream()
        DataOutputStream(out).use { d ->
            d.writeShort(0)       // ID
            d.writeShort(0x0000)  // flags: standard query
            d.writeShort(1)       // QDCOUNT
            d.writeShort(0)       // ANCOUNT
            d.writeShort(0)       // NSCOUNT
            d.writeShort(0)       // ARCOUNT
            for (label in hostname.trimEnd('.').split('.')) {
                val bytes = label.toByteArray(Charsets.UTF_8)
                d.writeByte(bytes.size)
                d.write(bytes)
            }
            d.writeByte(0)        // end of QNAME
            d.writeShort(1)       // QTYPE = A
            d.writeShort(1)       // QCLASS = IN
        }
        return out.toByteArray()
    }

    /** Return the IPv4 of the first A answer whose name matches [wanted], or null. */
    private fun parseAnswers(data: ByteArray, len: Int, wanted: String): String? {
        if (len < 12) return null
        fun u16(off: Int) = ((data[off].toInt() and 0xff) shl 8) or (data[off + 1].toInt() and 0xff)

        // Decode a (possibly compressed) DNS name starting at [start].
        // Returns the decoded name and the offset just past the name in the record stream.
        fun readName(start: Int): Pair<String, Int> {
            val sb = StringBuilder()
            var p = start
            var jumped = false
            var next = start
            var guard = 0
            while (p < len) {
                val b = data[p].toInt() and 0xff
                if (b == 0) { p++; if (!jumped) next = p; break }
                if (b and 0xC0 == 0xC0) {
                    if (p + 1 >= len) break
                    val ptr = ((b and 0x3f) shl 8) or (data[p + 1].toInt() and 0xff)
                    if (!jumped) next = p + 2
                    jumped = true
                    p = ptr
                    if (++guard > 32) break
                    continue
                }
                p++
                if (p + b > len) break
                if (sb.isNotEmpty()) sb.append('.')
                sb.append(String(data, p, b, Charsets.UTF_8))
                p += b
            }
            return Pair(sb.toString(), if (jumped) next else p)
        }

        val qd = u16(4)
        val an = u16(6)
        var pos = 12
        repeat(qd) {
            val (_, np) = readName(pos)
            pos = np + 4 // QTYPE + QCLASS
        }
        val target = wanted.trimEnd('.')
        repeat(an) {
            val (name, np) = readName(pos)
            pos = np
            if (pos + 10 > len) return null
            val type = u16(pos)
            val rdlen = u16(pos + 8)
            pos += 10
            if (type == 1 && rdlen == 4 && pos + 4 <= len && name.equals(target, ignoreCase = true)) {
                return "${data[pos].toInt() and 0xff}.${data[pos + 1].toInt() and 0xff}." +
                    "${data[pos + 2].toInt() and 0xff}.${data[pos + 3].toInt() and 0xff}"
            }
            pos += rdlen
        }
        return null
    }
}
