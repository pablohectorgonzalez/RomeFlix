'use strict';

// Consumer: streams remote items on demand using peerflix as the engine.
//
// - peerflix is started lazily on the first /stream for an item, reused while
//   there is activity, and torn down after `idleTimeout` with no readers.
// - At most `maxStreams` engines run concurrently (else HTTP 503).
// - All writes are confined to cache/streams/<node8>/<shareId>/.
// - The media cache is bounded by `cacheLimit` with LRU eviction of inactive
//   items.

const fs = require('fs');
const path = require('path');
const peerflix = require('peerflix');

const NODE8 = /^[a-f0-9]{8}$/;
const SHARE_ID = /^[a-f0-9]{40}$/;
const BTIH = /^magnet:\?xt=urn:btih:([a-f0-9]{40})/i;
// Default budget for a fresh peerflix connect to become ready. A stalled connect
// to an offline peer holds a stream slot for this long, so it is kept modest and
// is overridable via config so operators can trade reachability for slot churn.
const ACQUIRE_TIMEOUT_MS = 30000;

// Parse a single-range HTTP Range header (the only form video clients send)
// against a known total size. Returns { start, end } inclusive, or null to mean
// "serve the whole file" (also for multi-range / malformed headers).
function parseRange(header, total) {
  if (!header || typeof header !== 'string') return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return null;
  const hasStart = m[1] !== '';
  const hasEnd = m[2] !== '';
  if (!hasStart && !hasEnd) return null;
  let start;
  let end;
  if (!hasStart) {
    const suffix = Number.parseInt(m[2], 10);
    if (!Number.isFinite(suffix)) return null;
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number.parseInt(m[1], 10);
    end = hasEnd ? Number.parseInt(m[2], 10) : total - 1;
  }
  return { start, end };
}

class StreamLimitError extends Error {
  constructor(message) { super(message); this.code = 'MAX_STREAMS'; this.status = 503; }
}
class NotFoundError extends Error {
  constructor(message) { super(message); this.code = 'NOT_FOUND'; this.status = 404; }
}
class UpstreamError extends Error {
  constructor(message) { super(message); this.code = 'UPSTREAM'; this.status = 504; }
}

class Consumer {
  constructor(options) {
    const opts = options || {};
    this.cacheDir = opts.cacheDir;
    this.streamsDir = path.join(this.cacheDir, 'streams');
    this.cacheLimit = Number.isFinite(opts.cacheLimit) ? opts.cacheLimit : 8 * 1024 * 1024 * 1024;
    this.maxStreams = Math.max(1, opts.maxStreams || 3);
    this.idleTimeout = Number.isFinite(opts.idleTimeout) ? opts.idleTimeout : 5 * 60 * 1000;
    this.acquireTimeout = Number.isFinite(opts.acquireTimeout) && opts.acquireTimeout > 0
      ? opts.acquireTimeout : ACQUIRE_TIMEOUT_MS;
    this.trackers = Array.isArray(opts.trackers) ? opts.trackers : [];
    this.torrentDht = opts.torrentDht !== false;

    this.active = new Map(); // key -> session
    this._access = new Map(); // key -> last access timestamp
    fs.mkdirSync(this.streamsDir, { recursive: true });
    // Idle sweeper.
    this._sweeper = setInterval(() => this._sweep(), Math.min(this.idleTimeout, 30000)).unref();
  }

  static validate(node8, shareId) {
    return NODE8.test(node8) && SHARE_ID.test(shareId);
  }

  _key(node8, shareId) { return `${node8}:${shareId}`; }

  _sessionDir(node8, shareId) {
    const dir = path.join(this.streamsDir, node8, shareId);
    // Defense in depth: the resolved path must stay inside streamsDir.
    const resolved = path.resolve(dir);
    if (resolved !== path.resolve(this.streamsDir, node8, shareId) ||
        !resolved.startsWith(path.resolve(this.streamsDir) + path.sep)) {
      throw new NotFoundError('Ruta de caché inválida');
    }
    return resolved;
  }

  activeCount() { return this.active.size; }

  // Acquire (or reuse) a ready peerflix session for a remote item.
  async acquire(node8, shareId, magnet) {
    if (!Consumer.validate(node8, shareId)) throw new NotFoundError('Identificador de ítem inválido');
    if (typeof magnet !== 'string') throw new NotFoundError('Magnet inválido');
    const m = BTIH.exec(magnet.trim());
    if (!m || m[1].toLowerCase() !== shareId) throw new NotFoundError('Magnet inconsistente con el ítem');

    const key = this._key(node8, shareId);
    const existing = this.active.get(key);
    if (existing) {
      this._access.set(key, Date.now());
      existing.lastActivity = Date.now();
      return existing.ready;
    }
    if (this.active.size >= this.maxStreams) {
      throw new StreamLimitError('Demasiadas transmisiones activas; inténtalo de nuevo en un momento');
    }

    const dir = this._sessionDir(node8, shareId);
    fs.mkdirSync(dir, { recursive: true });
    this._enforceCacheLimit();

    const session = {
      key, node8, shareId, dir,
      engine: null, file: null,
      readers: 0,
      lastActivity: Date.now(),
      ready: null
    };
    this._access.set(key, Date.now());

    session.ready = new Promise((resolve, reject) => {
      let engine;
      try {
        engine = peerflix(magnet, {
          path: dir,
          trackers: this.trackers.slice(),
          dht: this.torrentDht,
          hostname: '127.0.0.1'
        });
      } catch (err) {
        reject(new UpstreamError('No se pudo iniciar la transmisión'));
        return;
      }
      session.engine = engine;

      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this._teardown(session);
        reject(new UpstreamError('No se pudo conectar con el nodo origen'));
      }, this.acquireTimeout);

      engine.on('error', () => { /* peerflix rarely emits; ignore, timeout guards */ });
      engine.on('ready', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          // Largest file (peerflix already selected it on 'ready' for its own
          // server, which we do not use).
          let file = engine.files[0];
          for (const f of engine.files) if (f.length > file.length) file = f;
          session.file = file;
          // The internal peerflix HTTP server is unused here; close it.
          try { if (engine.server) engine.server.close(); } catch { /* ignore */ }
          // Cancel peerflix's whole-file background prefetch so the media cache
          // only grows with the ranges actually streamed; createReadStream
          // selects the pieces it needs on demand. This keeps a single active
          // stream from filling the cache toward the full file size.
          try { if (typeof file.deselect === 'function') file.deselect(); } catch { /* ignore */ }
          resolve(session);
        } catch (err) {
          this._teardown(session);
          reject(new UpstreamError('No se pudo abrir el ítem remoto'));
        }
      });
    });

    this.active.set(key, session);
    try {
      await session.ready;
    } catch (err) {
      this.active.delete(key);
      throw err;
    }
    return session;
  }

  // Open a Range read stream. `rangeHeader` is the raw HTTP Range header string
  // (or null for the whole file). Returns stream + metadata for the response.
  async openRange(node8, shareId, magnet, rangeHeader) {
    const session = await this.acquire(node8, shareId, magnet);
    const file = session.file;
    const total = file.length;

    let start = 0;
    let end = total - 1;
    let partial = false;
    const range = parseRange(rangeHeader, total);
    if (range) {
      partial = true;
      start = range.start;
      end = Math.min(range.end, total - 1);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) {
        const err = new Error('Rango no satisfacible');
        err.code = 'RANGE_NOT_SATISFIABLE';
        err.status = 416;
        err.total = total;
        throw err;
      }
    }

    const stream = file.createReadStream({ start, end });
    session.readers += 1;
    session.lastActivity = Date.now();
    this._access.set(session.key, Date.now());

    // torrent-stream's FileStream emits BOTH 'end' and 'close' on normal
    // completion (Node auto-destroy runs its overridden destroy() which emits
    // 'close'), and only 'close' on a mid-read failure. Make release idempotent
    // so every terminal event collapses to a single decrement per reader —
    // otherwise a completing reader could drive session.readers to 0 while
    // another reader is still active and let _sweep() tear the engine down
    // mid-playback.
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      session.readers = Math.max(0, session.readers - 1);
      session.lastActivity = Date.now();
      this._access.set(session.key, Date.now());
    };
    stream.once('end', release);
    stream.once('close', release);
    stream.once('error', release);

    return {
      stream,
      partial,
      start,
      end,
      total,
      length: end - start + 1,
      name: file.name
    };
  }

  _teardown(session) {
    if (!session) return;
    if (session.engine) {
      try { session.engine.destroy(() => {}); } catch { /* ignore */ }
      try { if (session.engine.server) session.engine.server.close(); } catch { /* ignore */ }
    }
    this.active.delete(session.key);
  }

  _sweep() {
    const now = Date.now();
    for (const session of [...this.active.values()]) {
      if (session.readers <= 0 && (now - session.lastActivity) >= this.idleTimeout) {
        this._teardown(session);
      }
    }
    // Continuously reconcile the media cache against the limit (LRU eviction of
    // inactive items), not only when a new stream is acquired.
    this._enforceCacheLimit();
  }

  // --- LRU cache management ---------------------------------------------------

  _dirSize(dir) {
    let total = 0;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return 0;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      try {
        if (entry.isDirectory()) total += this._dirSize(full);
        else if (entry.isFile()) total += fs.statSync(full).size;
      } catch { /* ignore */ }
    }
    return total;
  }

  _cacheUsage() {
    return this._dirSize(this.streamsDir);
  }

  // List cached item dirs as { key, dir, size, lastAccess }, excluding active.
  _cachedItems() {
    const items = [];
    let nodes;
    try {
      nodes = fs.readdirSync(this.streamsDir, { withFileTypes: true });
    } catch {
      return items;
    }
    for (const node of nodes) {
      if (!node.isDirectory() || !NODE8.test(node.name)) continue;
      const nodeDir = path.join(this.streamsDir, node.name);
      let shares;
      try {
        shares = fs.readdirSync(nodeDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const share of shares) {
        if (!share.isDirectory() || !SHARE_ID.test(share.name)) continue;
        const key = this._key(node.name, share.name);
        if (this.active.has(key)) continue; // never evict an active stream
        const dir = path.join(nodeDir, share.name);
        let lastAccess = this._access.get(key);
        if (!lastAccess) {
          try { lastAccess = fs.statSync(dir).mtimeMs; } catch { lastAccess = 0; }
        }
        items.push({ key, dir, size: this._dirSize(dir), lastAccess });
      }
    }
    return items;
  }

  // Evict least-recently-used inactive items until usage is within the limit.
  _enforceCacheLimit() {
    if (!Number.isFinite(this.cacheLimit) || this.cacheLimit <= 0) return;
    let usage = this._cacheUsage();
    if (usage <= this.cacheLimit) return;
    const items = this._cachedItems().sort((a, b) => a.lastAccess - b.lastAccess);
    for (const item of items) {
      if (usage <= this.cacheLimit) break;
      try {
        fs.rmSync(item.dir, { recursive: true, force: true });
        this._access.delete(item.key);
        usage -= item.size;
      } catch { /* ignore */ }
    }
  }

  destroy() {
    if (this._sweeper) clearInterval(this._sweeper);
    for (const session of [...this.active.values()]) {
      this._teardown(session);
    }
    this.active.clear();
  }
}

module.exports = { Consumer, StreamLimitError, NotFoundError, UpstreamError };
