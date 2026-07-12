package com.romeflix.tv.p2p

import android.util.Base64
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import java.net.URI

/** Lowercase hex encoding, matching Node's `Buffer.toString('hex')`. */
internal object Hex {
    private val TABLE = "0123456789abcdef".toCharArray()

    fun encode(bytes: ByteArray): String {
        val sb = StringBuilder(bytes.size * 2)
        for (b in bytes) {
            val v = b.toInt() and 0xff
            sb.append(TABLE[v ushr 4])
            sb.append(TABLE[v and 0x0f])
        }
        return sb.toString()
    }
}

/**
 * base64url (RFC 4648, no padding), matching Node's `Buffer.toString('base64url')`.
 * Uses `android.util.Base64` (available since API 1) rather than `java.util.Base64`
 * (API 26+) because this app targets minSdk 23.
 */
internal object Base64Url {
    private const val FLAGS = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP

    fun decode(s: String): ByteArray = Base64.decode(s, FLAGS)
    fun encodeToString(b: ByteArray): String = Base64.encodeToString(b, FLAGS)
}

/** Decoded, validated invite. `rawPublicKey` is the 32-byte ed25519 key. */
data class Invite(
    val id: String,
    val node8: String,
    val pk: String,
    val rawPublicKey: ByteArray,
    val name: String,
    val cat: String,
    val trackers: List<String>
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is Invite) return false
        return id == other.id &&
            node8 == other.node8 &&
            pk == other.pk &&
            rawPublicKey.contentEquals(other.rawPublicKey) &&
            name == other.name &&
            cat == other.cat &&
            trackers == other.trackers
    }

    override fun hashCode(): Int {
        var result = id.hashCode()
        result = 31 * result + node8.hashCode()
        result = 31 * result + pk.hashCode()
        result = 31 * result + rawPublicKey.contentHashCode()
        result = 31 * result + name.hashCode()
        result = 31 * result + cat.hashCode()
        result = 31 * result + trackers.hashCode()
        return result
    }
}

/** Result of decoding an invite code: either a valid [Invite] or a Spanish error. */
sealed interface InviteResult {
    data class Ok(val invite: Invite) : InviteResult
    data class Error(val message: String) : InviteResult
}

/**
 * Invite code encoding/decoding, byte-compatible with the Node mesh
 * (`share/src/invite.js`).
 *
 *   content = { v:1, id, pk, name, cat, tr }
 *   code    = "RFX1-" + base64url(JSON(content))
 *   link    = "romeflix-mesh://<code>"
 *
 * Decoding is strictly defensive: any malformed input yields a structured error
 * rather than throwing.
 */
object InviteCodec {

    const val PREFIX = "RFX1-"
    const val LINK_PREFIX = "romeflix-mesh://"

    private const val MAX_CODE_LENGTH = 8 * 1024
    private const val MAX_TRACKERS = 24
    private const val MAX_TRACKER_LENGTH = 512
    private const val MAX_NAME_LENGTH = 80

    private val HEX40 = Regex("^[a-f0-9]{40}$")
    private val HEX64 = Regex("^[a-f0-9]{64}$")
    private val BASE64URL = Regex("^[A-Za-z0-9_-]+$")

    private val ALLOWED_TRACKER_SCHEMES = setOf("udp", "http", "https", "ws", "wss")

    private val json = Json { ignoreUnknownKeys = true }

    fun toLink(code: String): String = LINK_PREFIX + code

    /** Encode an invite (used only when this device exports its own identity). */
    fun encode(id: String, pk: String, name: String, cat: String, trackers: List<String>): String {
        val content = buildJsonObject {
            put("v", 1)
            put("id", id)
            put("pk", pk)
            put("name", name.take(MAX_NAME_LENGTH))
            put("cat", cat)
            putJsonArray("tr") {
                for (t in trackers.take(MAX_TRACKERS)) add(t)
            }
        }
        // JsonElement.toString() emits valid compact JSON; the format only needs
        // to round-trip through any RFX1 decoder (which parses order-independently).
        val bytes = content.toString().toByteArray(Charsets.UTF_8)
        return PREFIX + Base64Url.encodeToString(bytes)
    }

    /** Decode and validate a code (with or without the `romeflix-mesh://` prefix). */
    fun decode(input: String?): InviteResult {
        try {
            if (input == null) return err("Código de invitación ausente")
            var code = input.trim()
            if (code.startsWith(LINK_PREFIX)) code = code.substring(LINK_PREFIX.length).trim()
            if (code.isEmpty()) return err("Código de invitación vacío")
            if (code.length > MAX_CODE_LENGTH) return err("Código de invitación demasiado largo")
            if (!code.startsWith(PREFIX)) {
                return err("Formato de código no reconocido (falta el prefijo RFX1-)")
            }

            val payload = code.substring(PREFIX.length)
            if (!BASE64URL.matches(payload)) return err("El código contiene caracteres no válidos")

            val jsonText = try {
                String(Base64Url.decode(payload), Charsets.UTF_8)
            } catch (t: Throwable) {
                return err("No se pudo decodificar el código")
            }

            val root = try {
                json.parseToJsonElement(jsonText)
            } catch (t: Throwable) {
                return err("El contenido del código no es válido")
            }
            val content = root as? JsonObject ?: return err("El contenido del código no es válido")

            val v = content["v"] as? JsonPrimitive
            if (v == null || v.isString || v.intOrNull != 1) return err("Versión de código no soportada")

            val id = content.stringField("id")
            if (id == null || !HEX64.matches(id)) return err("Identificador de nodo inválido")

            val pk = content.stringField("pk")
            if (pk == null || !BASE64URL.matches(pk)) return err("Clave pública inválida")
            val rawPublicKey = try {
                Base64Url.decode(pk)
            } catch (t: Throwable) {
                return err("Clave pública inválida")
            }
            if (rawPublicKey.size != 32) return err("Clave pública inválida (longitud incorrecta)")

            // The node id must be the hex of the public key it ships with.
            if (Hex.encode(rawPublicKey) != id) {
                return err("El código es inconsistente (clave y nodo no coinciden)")
            }

            val cat = content.stringField("cat")
            if (cat == null || !HEX40.matches(cat)) return err("Referencia de catálogo inválida")

            val name = (content.stringField("name") ?: "").take(MAX_NAME_LENGTH)
            val trackers = sanitizeTrackers(content["tr"] as? JsonArray)

            return InviteResult.Ok(
                Invite(
                    id = id,
                    node8 = id.substring(0, 8),
                    pk = pk,
                    rawPublicKey = rawPublicKey,
                    name = name,
                    cat = cat,
                    trackers = trackers
                )
            )
        } catch (t: Throwable) {
            // Absolute backstop: never let a malformed code throw.
            return err("Código de invitación inválido")
        }
    }

    /**
     * Keep only well-formed, allowed-scheme tracker URLs that do not target
     * loopback/link-local hosts. Order-preserving and capped, mirroring
     * `sanitizeTrackers` in `share/src/invite.js` (defends against SSRF via
     * untrusted invite content).
     */
    fun sanitizeTrackers(list: JsonArray?): List<String> {
        val out = ArrayList<String>()
        if (list == null) return out
        for (el in list) {
            val prim = el as? JsonPrimitive ?: continue
            if (!prim.isString) continue
            val s = prim.content.trim()
            if (s.isEmpty() || s.length > MAX_TRACKER_LENGTH) continue
            val uri = try {
                URI(s)
            } catch (t: Throwable) {
                continue
            }
            val scheme = uri.scheme?.lowercase() ?: continue
            if (scheme !in ALLOWED_TRACKER_SCHEMES) continue
            if (isBlockedTrackerHost(uri.host)) continue
            out.add(s)
            if (out.size >= MAX_TRACKERS) break
        }
        return out
    }

    private fun isBlockedTrackerHost(hostname: String?): Boolean {
        var h = (hostname ?: "").lowercase()
        if (h.startsWith("[") && h.endsWith("]")) h = h.substring(1, h.length - 1) // IPv6 literal
        if (h.isEmpty()) return true
        if (h == "localhost" || h.endsWith(".localhost")) return true
        // IPv6 loopback / unspecified / link-local.
        if (h == "::1" || h == "::" || h.startsWith("fe80:")) return true
        // IPv4 literal loopback / unspecified / link-local.
        val m = Regex("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$").find(h)
        if (m != null) {
            val o = m.groupValues.drop(1).map { it.toInt() }
            if (o.any { it > 255 }) return true          // malformed dotted-quad
            if (o[0] == 0 || o[0] == 127) return true    // 0.0.0.0/8, 127.0.0.0/8
            if (o[0] == 169 && o[1] == 254) return true  // 169.254.0.0/16 link-local
        }
        return false
    }

    private fun err(message: String): InviteResult = InviteResult.Error(message)

    private fun JsonObject.stringField(key: String): String? =
        (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
}
