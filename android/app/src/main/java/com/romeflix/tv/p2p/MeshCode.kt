package com.romeflix.tv.p2p

import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters
import java.security.MessageDigest

/**
 * Short node code (8 chars) helpers, byte-compatible with the Node mesh
 * (share/src: `codeForPublicKey`, `dht.js: codeKeyPair`).
 *
 * The code is a fully decentralized rendezvous seed: both the publisher and the
 * resolver derive the SAME ed25519 keypair from it, so `sha1(codePublicKey)` is a
 * DHT (BEP44) location that anyone with the code can look up — no server, no
 * directory. The record found there carries the node's REAL public key; the
 * resolver re-derives the code from it ([codeForPublicKey]) and rejects the
 * record unless it matches the typed code (binds the code to the key).
 */
internal object MeshCode {
    // Crockford base32, no I/L/O/U — matches identity.js MESH_CODE_ALPHABET.
    private const val ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    private const val SEED_PREFIX = "romeflix-mesh-code:"

    /** 32-byte ed25519 public key of the keypair derived from [code]. */
    fun codePublicKey(code: String): ByteArray {
        val seed = sha256((SEED_PREFIX + code).toByteArray(Charsets.UTF_8))
        return Ed25519PrivateKeyParameters(seed, 0).generatePublicKey().encoded
    }

    /** The 8-char code bound to a raw ed25519 public key. */
    fun codeForPublicKey(rawPublicKey: ByteArray): String =
        base32(sha256(rawPublicKey).copyOfRange(0, 5))

    /** True if [s] looks like a short node code (exactly 8 code-alphabet chars). */
    fun looksLikeCode(s: String): Boolean {
        val t = s.trim().uppercase()
        return t.length == 8 && t.all { it in ALPHABET }
    }

    fun normalize(code: String): String = code.trim().uppercase()

    private fun sha256(data: ByteArray): ByteArray =
        MessageDigest.getInstance("SHA-256").digest(data)

    private fun base32(bytes: ByteArray): String {
        var bits = 0
        var value = 0
        val out = StringBuilder()
        for (b in bytes) {
            value = (value shl 8) or (b.toInt() and 0xff)
            bits += 8
            while (bits >= 5) {
                out.append(ALPHABET[(value ushr (bits - 5)) and 31])
                bits -= 5
            }
            value = value and ((1 shl bits) - 1)
        }
        if (bits > 0) out.append(ALPHABET[(value shl (5 - bits)) and 31])
        return out.toString()
    }
}
