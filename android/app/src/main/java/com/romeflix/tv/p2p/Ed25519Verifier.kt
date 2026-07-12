package com.romeflix.tv.p2p

import org.bouncycastle.crypto.params.Ed25519PublicKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer

/**
 * Ed25519 signature verification, interoperable with the Node mesh, which signs
 * with `crypto.sign(null, msg, privateKey)` and verifies with
 * `crypto.verify(null, msg, spkiPublicKey, sig)` (`share/src/catalog.js`).
 *
 * We use BouncyCastle's low-level `Ed25519Signer` with raw key parameters rather
 * than the JCA `Signature`/`KeyFactory` path. This is functionally identical to
 * Node's SPKI-`KeyObject` approach — the SPKI wrapper is only a DER container for
 * the same 32 raw key bytes — but avoids depending on JCA Ed25519 support, which
 * is not available on the older Android API levels this app targets (minSdk 23).
 */
internal object Ed25519Verifier {

    /**
     * DER SubjectPublicKeyInfo prefix for an ed25519 public key. Mirrors
     * `ED25519_SPKI_PREFIX` in `share/src/identity.js`. Kept for parity and for
     * building an SPKI blob if a JCA path is ever needed; the raw-key verify path
     * below does not require it.
     */
    val SPKI_PREFIX: ByteArray = byteArrayOf(
        0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00
    )

    /** Rebuild the DER SPKI encoding from a raw 32-byte ed25519 public key. */
    fun spkiFromRaw(rawPublicKey: ByteArray): ByteArray {
        require(rawPublicKey.size == 32) { "ed25519 public key must be 32 bytes" }
        return SPKI_PREFIX + rawPublicKey
    }

    /**
     * Verify a raw 64-byte ed25519 [signature] over [message] with a raw 32-byte
     * public key. Never throws: any malformed input returns false.
     */
    fun verify(rawPublicKey: ByteArray, message: ByteArray, signature: ByteArray): Boolean {
        if (rawPublicKey.size != 32) return false
        if (signature.size != 64) return false
        return try {
            val params = Ed25519PublicKeyParameters(rawPublicKey, 0)
            val signer = Ed25519Signer()
            signer.init(false, params)
            signer.update(message, 0, message.size)
            signer.verifySignature(signature)
        } catch (t: Throwable) {
            false
        }
    }
}
