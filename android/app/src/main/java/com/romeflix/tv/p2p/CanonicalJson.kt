package com.romeflix.tv.p2p

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Deterministic JSON serialization, byte-for-byte compatible with the Node mesh
 * (`share/src/catalog.js` `canonicalJSON`). Object keys are sorted recursively so
 * that signer and verifier agree on the exact bytes regardless of insertion order.
 *
 * Design notes for interoperability:
 *  - Numbers are re-emitted using the literal text preserved by the parser. A JSON
 *    document can only contain finite numbers, and the file we verify was itself
 *    produced by Node's `JSON.stringify` / `canonicalJSON`, which use the same
 *    Number-to-String algorithm. So re-emitting the parsed literal reproduces the
 *    exact bytes the seeder signed, without any risk of reformatting drift.
 *  - Strings are re-quoted with a `JSON.stringify`-compatible escaper (lowercase
 *    `\\uXXXX` for control characters, no escaping of `/` or non-ASCII), matching
 *    Node exactly once both sides UTF-8 encode.
 *  - Object keys are sorted with Kotlin's natural String ordering, which compares
 *    by UTF-16 code unit — identical to JavaScript's default `Array.prototype.sort`.
 */
internal object CanonicalJson {

    private const val FORM_FEED = '\u000C'
    private const val SPACE = ' '

    fun canonicalize(element: JsonElement): String {
        val sb = StringBuilder()
        write(element, sb)
        return sb.toString()
    }

    fun canonicalBytes(element: JsonElement): ByteArray =
        canonicalize(element).toByteArray(Charsets.UTF_8)

    private fun write(element: JsonElement, sb: StringBuilder) {
        // JsonNull is a subtype of JsonPrimitive, so it must be matched first.
        when (element) {
            is JsonNull -> sb.append("null")
            is JsonPrimitive -> writePrimitive(element, sb)
            is JsonArray -> {
                sb.append('[')
                for ((i, v) in element.withIndex()) {
                    if (i > 0) sb.append(',')
                    write(v, sb)
                }
                sb.append(']')
            }
            is JsonObject -> {
                sb.append('{')
                var first = true
                for (key in element.keys.sorted()) {
                    if (!first) sb.append(',')
                    first = false
                    quote(key, sb)
                    sb.append(':')
                    write(element.getValue(key), sb)
                }
                sb.append('}')
            }
        }
    }

    private fun writePrimitive(p: JsonPrimitive, sb: StringBuilder) {
        if (p.isString) {
            quote(p.content, sb)
        } else {
            // Booleans ("true"/"false") and numbers: emit the literal as parsed.
            sb.append(p.content)
        }
    }

    /** `JSON.stringify`-compatible string quoting. */
    private fun quote(s: String, sb: StringBuilder) {
        sb.append('"')
        for (c in s) {
            when (c) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\b' -> sb.append("\\b")
                FORM_FEED -> sb.append("\\f")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> if (c < SPACE) {
                    sb.append("\\u")
                    val hex = Integer.toHexString(c.code)
                    for (i in hex.length until 4) sb.append('0')
                    sb.append(hex)
                } else {
                    sb.append(c)
                }
            }
        }
        sb.append('"')
    }
}
