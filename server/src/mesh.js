'use strict';

// HTTP client and reverse proxy for the HomeFlix Mesh companion (share/).
//
// The mesh runs as an independent local process (its own port, its own
// dependencies) and is reached ONLY over HTTP using the native fetch of
// Node 18+. This keeps `express` the single runtime dependency of the server.
//
// Everything degrades gracefully: when the mesh is disabled in config or when
// Share is unreachable/slow, the catalog resolves to an empty list and the
// "Compartido en la red" row is simply omitted — the rest of the app never
// breaks.
//
// SSRF safety: every request target is built from `config.mesh.url` (a clean
// origin, see config.js) plus validated node/share identifiers. No part of a
// destination URL ever comes from raw client input, and the management proxy
// is a strict allowlist, not an open pass-through.

const { Readable } = require('stream');

// Mesh item identifier as embedded in /api/library, /api/items/:id, etc.
const MESH_ID_RE = /^mesh:[a-f0-9]{8}:[a-f0-9]{40}$/;
const NODE8_RE = /^[a-f0-9]{8}$/;
const SHARE_ID_RE = /^[a-f0-9]{40}$/;

// Short timeout for catalog/item/thumb lookups so /api/library degrades fast.
const REQUEST_TIMEOUT_MS = 2000;
// Catalog cache lifetime (both hits and misses are cached to avoid hammering
// Share when it is down).
const CATALOG_TTL_MS = 10000;
// Management operations (adding a peer, seeding an item) can legitimately take
// longer than a catalog read; give them a generous budget. This MUST stay above
// Share's worst-case addPeer cost: dht.resolve (RESOLVE_TIMEOUT_MS = 4 s) plus
// the catalog torrent download (FETCH_TIMEOUT_MS = 30 s) ≈ 34 s. Aborting first
// would make HomeFlix report 502 while Share quietly finishes adding the node,
// so we allow a margin over that budget.
const MANAGEMENT_TIMEOUT_MS = 40000;
// How long to wait for Share to start answering a stream. On the first play of a
// remote title Share does not send response headers until its peerflix engine is
// 'ready' (peer discovery + metadata), guarded by Share's ACQUIRE_TIMEOUT_MS
// (45 s in share/src/consumer.js). This budget MUST stay above that, otherwise
// the very first stream aborts prematurely with a 502 and only succeeds on a
// retry. Once the response headers arrive the body streams for as long as the
// video plays, with no artificial timeout — only a client disconnect tears it
// down.
const STREAM_CONNECT_TIMEOUT_MS = 50000;

// Only these path segments may appear in a proxied management URL.
const SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

/** Split "shares/bulk" → ["shares", "bulk"], dropping query/hash and blanks. */
function splitPath(restPath) {
  const clean = String(restPath || '').split('?')[0].split('#')[0];
  return clean.split('/').filter((segment) => segment.length > 0);
}

/** Reject empty paths, traversal and anything outside a safe token charset. */
function isSafeSegments(segments) {
  return segments.length > 0 && segments.every(
    (segment) => segment !== '.' && segment !== '..' && SEGMENT_RE.test(segment)
  );
}

/**
 * Management allowlist. Returns true only for the exact method + shape of the
 * Share endpoints the web is allowed to reach through HomeFlix. Everything
 * else (including Share's own stream/item/thumb endpoints, which have their
 * own dedicated routes) is denied.
 */
function isAllowedManagement(method, segments) {
  const m = String(method).toUpperCase();
  const [a, b, c] = segments;
  const len = segments.length;

  if (a === 'status') {
    return len === 1 && m === 'GET';
  }
  if (a === 'identity') {
    return len === 1 && (m === 'GET' || m === 'POST');
  }
  if (a === 'shares') {
    if (len === 1) return m === 'GET' || m === 'POST';
    if (len === 2 && b === 'bulk') return m === 'POST';
    if (len === 2 && SHARE_ID_RE.test(b)) return m === 'DELETE';
    return false;
  }
  if (a === 'peers') {
    if (len === 1) return m === 'GET' || m === 'POST';
    if (len === 2 && NODE8_RE.test(b)) return m === 'DELETE';
    if (len === 3 && NODE8_RE.test(b) && c === 'refresh') return m === 'POST';
    return false;
  }
  if (a === 'mesh') {
    return len === 2 && b === 'catalog' && m === 'GET';
  }
  return false;
}

/** Parse a validated mesh id into its parts. Assumes MESH_ID_RE already passed. */
function parseMeshId(rawId) {
  const parts = String(rawId).split(':');
  return { node8: parts[1], shareId: parts[2] };
}

/** Copy a whitelist of upstream headers onto the outgoing response. */
function copyHeaders(upstream, res, names) {
  for (const name of names) {
    const value = upstream.headers.get(name);
    if (value !== null && value !== undefined) res.set(name, value);
  }
}

class MeshClient {
  constructor(config) {
    this._config = config;
    // Snapshot of the last catalog fetch: { at, items }.
    this._catalogCache = { at: 0, items: [] };
  }

  get enabled() {
    return !!(this._config.mesh && this._config.mesh.enabled);
  }

  // Clean origin such as "http://127.0.0.1:8100" (config.js guarantees no
  // trailing slash and no path component).
  get baseUrl() {
    return (this._config.mesh && this._config.mesh.url) || 'http://127.0.0.1:8100';
  }

  /** fetch wrapped with an abort-based timeout. */
  async _fetch(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async _fetchJson(pathname, timeoutMs = REQUEST_TIMEOUT_MS) {
    const res = await this._fetch(this.baseUrl + pathname, { headers: { accept: 'application/json' } }, timeoutMs);
    if (!res.ok) throw new Error(`Share respondió ${res.status}`);
    return res.json();
  }

  /**
   * Aggregated remote catalog for the "Compartido en la red" row. Cached for
   * ~10 s. Never throws: on any failure it returns [] so the row is omitted.
   */
  async getCatalog() {
    if (!this.enabled) return [];
    const now = Date.now();
    if (now - this._catalogCache.at < CATALOG_TTL_MS) return this._catalogCache.items;
    try {
      const data = await this._fetchJson('/api/mesh/catalog');
      const items = Array.isArray(data && data.items) ? data.items : [];
      this._catalogCache = { at: now, items };
      return items;
    } catch (err) {
      // Degrade: cache the miss briefly so we do not hammer a down mesh.
      this._catalogCache = { at: now, items: [] };
      return [];
    }
  }

  /** Full metadata for a remote item, or null when unavailable. */
  async getItem(node8, shareId) {
    if (!this.enabled) return null;
    if (!NODE8_RE.test(node8) || !SHARE_ID_RE.test(shareId)) return null;
    try {
      return await this._fetchJson(`/api/mesh/item/${node8}/${shareId}`);
    } catch (err) {
      return null;
    }
  }

  /**
   * Proxy Share's peerflix stream, preserving Range / Content-Range / 206 /
   * 200 / 416 / Content-Type and advertising X-HomeFlix-Mode: mesh. The
   * upstream request is aborted as soon as the client disconnects, so no
   * peerflix reader is left hanging.
   */
  async proxyStream(req, res, node8, shareId) {
    if (!this.enabled) {
      return res.status(404).json({ error: 'La malla está deshabilitada en este servidor' });
    }
    if (!NODE8_RE.test(node8) || !SHARE_ID_RE.test(shareId)) {
      return res.status(400).json({ error: 'Identificador de la red inválido' });
    }

    // Browsers never issue HEAD against a <video>, and Share only implements GET
    // for its stream route, so forwarding a HEAD would 404. Answer it here with
    // the metadata a HEAD needs (range support + mode) instead of spinning up a
    // peerflix engine upstream just to discard the body.
    if (req.method === 'HEAD') {
      res.status(200);
      res.set('Accept-Ranges', 'bytes');
      res.set('X-HomeFlix-Mode', 'mesh');
      return res.end();
    }

    const url = `${this.baseUrl}/api/mesh/stream/${node8}/${shareId}`;
    const controller = new AbortController();
    const abort = () => { try { controller.abort(); } catch { /* already aborted */ } };
    res.on('close', abort);

    const headers = {};
    if (req.headers.range) headers.range = req.headers.range;

    // Abort if Share never sends response headers; cleared once they arrive so
    // the body itself streams without any timeout.
    const connectTimer = setTimeout(abort, STREAM_CONNECT_TIMEOUT_MS);

    let upstream;
    try {
      upstream = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    } catch (err) {
      clearTimeout(connectTimer);
      res.off('close', abort);
      if (!res.headersSent) res.status(502).json({ error: 'No se pudo conectar con la malla' });
      return;
    }
    clearTimeout(connectTimer);

    res.status(upstream.status);
    copyHeaders(upstream, res, ['content-type', 'content-length', 'content-range', 'accept-ranges']);
    res.set('X-HomeFlix-Mode', 'mesh');

    if (upstream.status === 204 || !upstream.body) {
      res.off('close', abort);
      return res.end();
    }

    const body = Readable.fromWeb(upstream.body);
    body.on('error', () => { if (!res.writableEnded) res.destroy(); });
    res.on('close', () => body.destroy());
    body.pipe(res);
  }

  /**
   * Proxy the catalog thumbnail of a remote item. Redirects are not followed
   * (redirect: 'manual') to avoid chasing a Share placeholder to an arbitrary
   * location; a missing thumbnail becomes a plain 404 the web falls back on.
   */
  async proxyThumb(req, res, node8, shareId) {
    if (!this.enabled) return res.status(404).json({ error: 'Miniatura no disponible' });
    if (!NODE8_RE.test(node8) || !SHARE_ID_RE.test(shareId)) {
      return res.status(400).json({ error: 'Identificador de la red inválido' });
    }

    const url = `${this.baseUrl}/api/mesh/thumb/${node8}/${shareId}.jpg`;
    let upstream;
    try {
      upstream = await this._fetch(url, { method: 'GET', redirect: 'manual' });
    } catch (err) {
      return res.status(404).json({ error: 'Miniatura no disponible' });
    }

    if (upstream.status >= 200 && upstream.status < 300 && upstream.body) {
      let buf;
      try {
        buf = Buffer.from(await upstream.arrayBuffer());
      } catch {
        return res.status(404).json({ error: 'Miniatura no disponible' });
      }
      res.status(upstream.status);
      res.set('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      res.set('Cache-Control', 'public, max-age=3600');
      return res.send(buf);
    }
    // 302 placeholder or error → let the client render its own fallback.
    return res.status(404).json({ error: 'Miniatura no disponible' });
  }

  /**
   * Reverse proxy for mesh management, mounted at /api/mesh/*. Forwards
   * `/api/mesh/<rest>` to Share's `/api/<rest>` — but ONLY for the exact
   * method+path combinations in the allowlist above. This is deliberately not
   * an open proxy.
   */
  async proxyManagement(req, res) {
    if (!this.enabled) {
      return res.status(503).json({ error: 'La malla está deshabilitada en este servidor' });
    }

    const segments = splitPath(req.params[0]);
    if (!isSafeSegments(segments) || !isAllowedManagement(req.method, segments)) {
      return res.status(404).json({ error: 'Ruta de malla no permitida' });
    }

    const url = `${this.baseUrl}/api/${segments.join('/')}`;
    const options = { method: req.method, headers: { accept: 'application/json' } };
    if (req.method === 'POST' || req.method === 'PUT') {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
      options.body = JSON.stringify(body);
      options.headers['content-type'] = 'application/json';
    }

    let upstream;
    try {
      upstream = await this._fetch(url, options, MANAGEMENT_TIMEOUT_MS);
    } catch (err) {
      return res.status(502).json({ error: 'No se pudo contactar con la malla' });
    }

    let buf;
    try {
      buf = Buffer.from(await upstream.arrayBuffer());
    } catch (err) {
      return res.status(502).json({ error: 'Respuesta inválida de la malla' });
    }
    res.status(upstream.status);
    res.set('Content-Type', upstream.headers.get('content-type') || 'application/json');
    return res.send(buf);
  }
}

module.exports = { MeshClient, MESH_ID_RE, parseMeshId };
