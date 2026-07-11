'use strict';

// Invite code encoding/decoding.
//
//   content: { v:1, id, pk, name, cat, tr }
//     pk  = raw ed25519 public key, base64url (32 bytes)
//     cat = catalog infoHash (40 hex), snapshot at export time
//     tr  = embedded trackers (array of URLs)
//   code  = "HFX1-" + base64url(JSON(content))
//   link  = "homeflix-mesh://<code>"
//
// Decoding is strictly defensive: any malformed input yields a structured error
// instead of throwing.

const { publicKeyObjectFromRaw } = require('./identity');

const PREFIX = 'HFX1-';
const LINK_PREFIX = 'homeflix-mesh://';
const MAX_CODE_LENGTH = 8 * 1024; // hard cap to bound parsing work
const MAX_TRACKERS = 24;
const MAX_TRACKER_LENGTH = 512;
const MAX_NAME_LENGTH = 80;

const HEX40 = /^[a-f0-9]{40}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

// Trackers embedded in an invite are untrusted content. Only these URL schemes
// are allowed, and hosts pointing at loopback/link-local ranges are dropped so
// that resolving/seeding cannot be turned into a blind SSRF probe against
// localhost or the cloud metadata endpoint (169.254.169.254).
const ALLOWED_TRACKER_SCHEMES = new Set(['udp:', 'http:', 'https:', 'ws:', 'wss:']);

function isBlockedTrackerHost(hostname) {
  let h = String(hostname || '').toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1); // IPv6 literal
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  // IPv6 loopback / unspecified / link-local.
  if (h === '::1' || h === '::' || h.startsWith('fe80:')) return true;
  // IPv4 literal loopback / unspecified / link-local.
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const o = [m[1], m[2], m[3], m[4]].map((n) => Number.parseInt(n, 10));
    if (o.some((n) => n > 255)) return true;       // malformed dotted-quad
    if (o[0] === 0 || o[0] === 127) return true;   // 0.0.0.0/8, 127.0.0.0/8
    if (o[0] === 169 && o[1] === 254) return true; // 169.254.0.0/16 link-local
  }
  return false;
}

// Filter a list of tracker URLs, keeping only well-formed, allowed-scheme URLs
// that do not target loopback/link-local hosts. Order-preserving; capped.
function sanitizeTrackers(list) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const t of list) {
    if (typeof t !== 'string') continue;
    const s = t.trim();
    if (!s || s.length > MAX_TRACKER_LENGTH) continue;
    let u;
    try {
      u = new URL(s);
    } catch {
      continue;
    }
    if (!ALLOWED_TRACKER_SCHEMES.has(u.protocol)) continue;
    if (isBlockedTrackerHost(u.hostname)) continue;
    out.push(s);
    if (out.length >= MAX_TRACKERS) break;
  }
  return out;
}

function encodeInvite({ id, pk, name, cat, tr }) {
  const content = {
    v: 1,
    id,
    pk,
    name: String(name || '').slice(0, MAX_NAME_LENGTH),
    cat,
    tr: Array.isArray(tr) ? tr.slice(0, MAX_TRACKERS) : []
  };
  const json = JSON.stringify(content);
  return PREFIX + Buffer.from(json, 'utf8').toString('base64url');
}

function toLink(code) {
  return LINK_PREFIX + code;
}

// Returns { ok:true, invite } or { ok:false, error }.
function decodeInvite(input) {
  try {
    if (typeof input !== 'string') return { ok: false, error: 'Código de invitación ausente' };
    let code = input.trim();
    if (code.startsWith(LINK_PREFIX)) code = code.slice(LINK_PREFIX.length).trim();
    if (code.length === 0) return { ok: false, error: 'Código de invitación vacío' };
    if (code.length > MAX_CODE_LENGTH) return { ok: false, error: 'Código de invitación demasiado largo' };
    if (!code.startsWith(PREFIX)) return { ok: false, error: 'Formato de código no reconocido (falta el prefijo HFX1-)' };

    const payload = code.slice(PREFIX.length);
    if (!BASE64URL.test(payload)) return { ok: false, error: 'El código contiene caracteres no válidos' };

    let json;
    try {
      json = Buffer.from(payload, 'base64url').toString('utf8');
    } catch {
      return { ok: false, error: 'No se pudo decodificar el código' };
    }

    let content;
    try {
      content = JSON.parse(json);
    } catch {
      return { ok: false, error: 'El contenido del código no es válido' };
    }
    if (!content || typeof content !== 'object' || Array.isArray(content)) {
      return { ok: false, error: 'El contenido del código no es válido' };
    }

    if (content.v !== 1) return { ok: false, error: 'Versión de código no soportada' };

    if (typeof content.id !== 'string' || !HEX64.test(content.id)) {
      return { ok: false, error: 'Identificador de nodo inválido' };
    }

    if (typeof content.pk !== 'string' || !BASE64URL.test(content.pk)) {
      return { ok: false, error: 'Clave pública inválida' };
    }
    let rawPublicKey;
    try {
      rawPublicKey = Buffer.from(content.pk, 'base64url');
    } catch {
      return { ok: false, error: 'Clave pública inválida' };
    }
    if (rawPublicKey.length !== 32) return { ok: false, error: 'Clave pública inválida (longitud incorrecta)' };

    // The node id must be the hex of the public key it ships with; otherwise the
    // code is inconsistent and cannot be trusted.
    if (rawPublicKey.toString('hex') !== content.id) {
      return { ok: false, error: 'El código es inconsistente (clave y nodo no coinciden)' };
    }

    let publicKey;
    try {
      publicKey = publicKeyObjectFromRaw(rawPublicKey);
    } catch {
      return { ok: false, error: 'Clave pública inválida' };
    }

    if (typeof content.cat !== 'string' || !HEX40.test(content.cat)) {
      return { ok: false, error: 'Referencia de catálogo inválida' };
    }

    const name = typeof content.name === 'string' ? content.name.slice(0, MAX_NAME_LENGTH) : '';

    // Trackers are untrusted: validate scheme and host, not just length.
    const trackers = sanitizeTrackers(content.tr);

    return {
      ok: true,
      invite: {
        id: content.id,
        node8: content.id.slice(0, 8),
        pk: content.pk,
        rawPublicKey,
        publicKey,
        name,
        cat: content.cat,
        trackers
      }
    };
  } catch (err) {
    // Absolute backstop: never let a malformed code throw.
    return { ok: false, error: 'Código de invitación inválido' };
  }
}

module.exports = { encodeInvite, decodeInvite, toLink, sanitizeTrackers, PREFIX, LINK_PREFIX };
