'use strict';

// Signed catalog: build, canonicalize, sign and verify.
//
// The signature covers a *canonical* JSON serialization of the inner `catalog`
// object (stable key ordering) so that signer and verifier agree on the exact
// bytes regardless of insertion order.

const crypto = require('crypto');
const { publicKeyObjectFromRaw } = require('./identity');

// Deterministic JSON with recursively sorted object keys. Mirrors JSON.stringify
// semantics for scalars (undefined-valued keys are dropped, non-finite numbers
// become null) but guarantees a stable ordering.
function canonicalJSON(value) {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'string') return JSON.stringify(value);
  if (t === 'undefined' || t === 'function') return undefined;
  if (Array.isArray(value)) {
    const parts = value.map((v) => {
      const s = canonicalJSON(v);
      return s === undefined ? 'null' : s;
    });
    return `[${parts.join(',')}]`;
  }
  if (t === 'object') {
    const keys = Object.keys(value).sort();
    const parts = [];
    for (const k of keys) {
      const s = canonicalJSON(value[k]);
      if (s === undefined) continue;
      parts.push(`${JSON.stringify(k)}:${s}`);
    }
    return `{${parts.join(',')}}`;
  }
  return undefined;
}

// Build a catalog item from a seeder share record + the source library item.
// Only well-typed, whitelisted fields are copied (never a filesystem path).
function catalogItemFromShare(share, item) {
  const out = {
    shareId: share.infoHash,
    infoHash: share.infoHash,
    magnet: share.magnet,
    title: typeof item.title === 'string' ? item.title : share.name,
    type: typeof item.type === 'string' ? item.type : 'video',
    category: typeof item.category === 'string' ? item.category : 'home',
    name: share.name,
    length: Number.isFinite(share.length) ? share.length : (Number(item.size) || 0)
  };
  if (Number.isFinite(item.year)) out.year = item.year;
  if (typeof item.show === 'string') out.show = item.show;
  if (Number.isFinite(item.season)) out.season = item.season;
  if (Number.isFinite(item.episode)) out.episode = item.episode;
  if (Number.isFinite(item.duration)) out.duration = item.duration;
  if (Number.isFinite(item.width)) out.width = item.width;
  if (Number.isFinite(item.height)) out.height = item.height;
  if (typeof item.container === 'string') out.container = item.container;
  if (typeof item.vcodec === 'string') out.vcodec = item.vcodec;
  if (typeof item.acodec === 'string') out.acodec = item.acodec;
  // Optional small thumbnail (<=16 KB) as a data URI.
  if (typeof item.thumb === 'string' && item.thumb.startsWith('data:image/') && item.thumb.length <= 16 * 1024) {
    out.thumb = item.thumb;
  }
  return out;
}

// Assemble the inner catalog object (unsigned).
function buildCatalogObject(identity, items) {
  return {
    v: 1,
    node: { id: identity.id, name: identity.name },
    updatedAt: new Date().toISOString(),
    items: Array.isArray(items) ? items : []
  };
}

// Sign a catalog object -> { catalog, sig }.
function signCatalog(catalogObject, identity) {
  const message = Buffer.from(canonicalJSON(catalogObject), 'utf8');
  const sig = identity.sign(message).toString('base64url');
  return { catalog: catalogObject, sig };
}

// Verify a signed catalog against a raw public key (Buffer) or a KeyObject.
function verifySignedCatalog(signed, publicKeyOrRaw) {
  try {
    if (!signed || typeof signed !== 'object') return false;
    if (!signed.catalog || typeof signed.catalog !== 'object') return false;
    if (typeof signed.sig !== 'string') return false;

    let publicKey = publicKeyOrRaw;
    if (Buffer.isBuffer(publicKeyOrRaw)) {
      publicKey = publicKeyObjectFromRaw(publicKeyOrRaw);
    }
    const message = Buffer.from(canonicalJSON(signed.catalog), 'utf8');
    let sig;
    try {
      sig = Buffer.from(signed.sig, 'base64url');
    } catch {
      return false;
    }
    return crypto.verify(null, message, publicKey, sig);
  } catch {
    return false;
  }
}

// Shallow structural validation of a received catalog (defensive; the caller
// still verifies the signature separately).
function validateCatalogShape(signed) {
  if (!signed || typeof signed !== 'object') return false;
  const c = signed.catalog;
  if (!c || typeof c !== 'object' || Array.isArray(c)) return false;
  if (c.v !== 1) return false;
  if (!c.node || typeof c.node !== 'object' || typeof c.node.id !== 'string') return false;
  if (!Array.isArray(c.items)) return false;
  if (typeof signed.sig !== 'string') return false;
  return true;
}

module.exports = {
  canonicalJSON,
  catalogItemFromShare,
  buildCatalogObject,
  signCatalog,
  verifySignedCatalog,
  validateCatalogShape
};
