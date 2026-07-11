'use strict';

// Subscribed nodes: add by invite code, resolve their signed catalog (BEP44
// with fallback to the invite's catalogInfoHash), verify the signature with the
// key from the *code* (never the network), and persist.

const fs = require('fs');
const path = require('path');
const torrentStream = require('torrent-stream');
const { decodeInvite, sanitizeTrackers } = require('./invite');
const { verifySignedCatalog, validateCatalogShape } = require('./catalog');

const NODE8 = /^[a-f0-9]{8}$/;
const SHARE_ID = /^[a-f0-9]{40}$/;
const HEX40 = /^[a-f0-9]{40}$/;
const FETCH_TIMEOUT_MS = 30000;
const MAX_CATALOG_BYTES = 32 * 1024 * 1024;
// A signed 32 MiB catalog can still hold hundreds of thousands of tiny items, so
// bound the item count we surface per peer, the number of subscribed peers, the
// aggregated payload size and the thumbnail size we consume from a peer.
const MAX_ITEMS_PER_CATALOG = 5000;
const MAX_PEERS = 100;
const MAX_AGGREGATED_ITEMS = 20000;
const MAX_THUMB_BYTES = 16 * 1024;

function magnetFromInfoHash(infoHash, trackers) {
  let magnet = `magnet:?xt=urn:btih:${infoHash}`;
  for (const tr of trackers) magnet += `&tr=${encodeURIComponent(tr)}`;
  return magnet;
}

class PeersStore {
  constructor(options) {
    const opts = options || {};
    this.dataDir = opts.dataDir;
    this.cacheDir = opts.cacheDir;
    this.trackers = Array.isArray(opts.trackers) ? opts.trackers : [];
    this.torrentDht = opts.torrentDht !== false;
    this.dht = opts.dht || null;
    this.peersPath = path.join(this.dataDir, 'peers.json');
    this.catalogsDir = path.join(this.cacheDir, 'catalogs');
    this.peers = new Map();
    fs.mkdirSync(this.catalogsDir, { recursive: true });
  }

  load() {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(this.peersPath, 'utf8'));
    } catch {
      return;
    }
    if (!parsed || typeof parsed.peers !== 'object' || !parsed.peers) return;
    let count = 0;
    for (const [node8, rec] of Object.entries(parsed.peers)) {
      if (!NODE8.test(node8) || !rec || typeof rec !== 'object') continue;
      if (count >= MAX_PEERS) break; // bound the number of subscribed peers
      count += 1;
      const catalog = rec.catalog && typeof rec.catalog === 'object' ? rec.catalog : null;
      // Bound the item count even for a catalog persisted before this cap existed.
      if (catalog && catalog.catalog && Array.isArray(catalog.catalog.items) &&
          catalog.catalog.items.length > MAX_ITEMS_PER_CATALOG) {
        catalog.catalog.items = catalog.catalog.items.slice(0, MAX_ITEMS_PER_CATALOG);
      }
      this.peers.set(node8, {
        id: rec.id,
        node8,
        name: typeof rec.name === 'string' ? rec.name : node8,
        pk: rec.pk,
        cat: rec.cat,
        trackers: Array.isArray(rec.trackers) ? rec.trackers : [],
        catalog,
        itemCount: Number.isFinite(rec.itemCount) ? rec.itemCount : 0,
        lastSyncAt: typeof rec.lastSyncAt === 'string' ? rec.lastSyncAt : null,
        addedAt: typeof rec.addedAt === 'string' ? rec.addedAt : new Date().toISOString(),
        online: false
      });
    }
  }

  _persist() {
    const out = { version: 1, peers: {} };
    for (const [node8, rec] of this.peers) {
      out.peers[node8] = {
        id: rec.id,
        name: rec.name,
        pk: rec.pk,
        cat: rec.cat,
        trackers: rec.trackers,
        catalog: rec.catalog,
        itemCount: rec.itemCount,
        lastSyncAt: rec.lastSyncAt,
        addedAt: rec.addedAt
      };
    }
    const tmp = `${this.peersPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2), 'utf8');
    fs.renameSync(tmp, this.peersPath);
  }

  _mergedTrackers(inviteTrackers) {
    const set = new Set();
    // Invite/peer-supplied trackers are untrusted: validate scheme and drop
    // loopback/link-local hosts before they reach the tracker client (SSRF).
    for (const t of sanitizeTrackers(inviteTrackers || [])) set.add(t);
    // Operator-configured trackers (env/config) are trusted; a home LAN or dev
    // tracker may legitimately live on a private/loopback address (e.g. the e2e).
    for (const t of this.trackers) if (typeof t === 'string' && t) set.add(t);
    return [...set];
  }

  // Download a signed catalog torrent into cache/catalogs/<node8>/ and parse it.
  _fetchCatalog(infoHash, trackers, node8) {
    return new Promise((resolve, reject) => {
      if (!HEX40.test(infoHash)) { reject(new Error('Referencia de catálogo inválida')); return; }
      if (!NODE8.test(node8)) { reject(new Error('Nodo inválido')); return; }
      const dir = path.resolve(path.join(this.catalogsDir, node8));
      if (!dir.startsWith(path.resolve(this.catalogsDir) + path.sep)) {
        reject(new Error('Ruta de caché inválida')); return;
      }
      fs.mkdirSync(dir, { recursive: true });

      const magnet = magnetFromInfoHash(infoHash, trackers);
      let engine;
      try {
        engine = torrentStream(magnet, { path: dir, trackers: trackers.slice(), dht: this.torrentDht });
      } catch (err) {
        reject(err); return;
      }
      let settled = false;
      const cleanup = () => { try { engine.destroy(() => {}); } catch { /* ignore */ } };
      const fail = (err) => { if (settled) return; settled = true; cleanup(); reject(err); };
      const timer = setTimeout(() => fail(new Error('No se pudo resolver el catálogo (tiempo agotado)')), FETCH_TIMEOUT_MS);

      engine.on('error', () => { /* timeout guards */ });
      engine.on('ready', () => {
        if (settled) return;
        let file = engine.files.find((f) => f.name === 'catalog.json') || engine.files[0];
        if (!file) { clearTimeout(timer); fail(new Error('El catálogo remoto está vacío')); return; }
        if (file.length > MAX_CATALOG_BYTES) { clearTimeout(timer); fail(new Error('Catálogo remoto demasiado grande')); return; }
        const chunks = [];
        const stream = file.createReadStream();
        stream.on('data', (d) => chunks.push(d));
        stream.on('error', (err) => { clearTimeout(timer); fail(err); });
        stream.on('end', () => {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          cleanup();
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch {
            reject(new Error('El catálogo remoto no es un JSON válido'));
          }
        });
      });
    });
  }

  // Resolve + verify a peer's catalog. Returns the verified signed catalog.
  async _resolveAndVerify(invite, trackers) {
    let infoHash = null;
    if (this.dht) {
      infoHash = await this.dht.resolve(invite.rawPublicKey); // null on any failure
    }
    if (!infoHash) infoHash = invite.cat; // graceful fallback to invite snapshot

    const signed = await this._fetchCatalog(infoHash, trackers, invite.node8);
    if (!validateCatalogShape(signed)) throw new Error('El catálogo remoto tiene un formato inválido');
    if (signed.catalog.node.id !== invite.id) throw new Error('El catálogo no corresponde a este nodo');
    if (!verifySignedCatalog(signed, invite.rawPublicKey)) throw new Error('La firma del catálogo no es válida');
    // Bound the item count after verifying the signature over the full document:
    // we simply choose not to surface an unbounded set of items from one node.
    if (Array.isArray(signed.catalog.items) && signed.catalog.items.length > MAX_ITEMS_PER_CATALOG) {
      signed.catalog.items = signed.catalog.items.slice(0, MAX_ITEMS_PER_CATALOG);
    }
    return signed;
  }

  // Add a peer by invite code. Throws Error with .status on failure.
  async addPeer(code) {
    const decoded = decodeInvite(code);
    if (!decoded.ok) {
      const err = new Error(decoded.error || 'Código de invitación inválido');
      err.status = 400;
      throw err;
    }
    const invite = decoded.invite;
    // Cap the number of distinct subscribed nodes (re-adding an existing node to
    // update its catalog is always allowed).
    if (!this.peers.has(invite.node8) && this.peers.size >= MAX_PEERS) {
      const err = new Error('Has alcanzado el número máximo de nodos suscritos');
      err.status = 400;
      throw err;
    }
    const trackers = this._mergedTrackers(invite.trackers);

    let signed;
    try {
      signed = await this._resolveAndVerify(invite, trackers);
    } catch (e) {
      const err = new Error(e.message || 'No se pudo añadir el nodo');
      err.status = 502;
      throw err;
    }

    const record = {
      id: invite.id,
      node8: invite.node8,
      name: signed.catalog.node.name || invite.name || invite.node8,
      pk: invite.pk,
      cat: invite.cat,
      trackers,
      catalog: signed,
      itemCount: signed.catalog.items.length,
      lastSyncAt: new Date().toISOString(),
      addedAt: this.peers.has(invite.node8) ? this.peers.get(invite.node8).addedAt : new Date().toISOString(),
      online: true
    };
    this.peers.set(invite.node8, record);
    this._persist();
    return this._summary(record);
  }

  // Re-resolve a peer's catalog (BEP44 -> fallback). Keeps the old catalog on
  // failure but marks the node offline.
  async refreshPeer(node8) {
    const record = this.peers.get(node8);
    if (!record) { const err = new Error('Nodo no encontrado'); err.status = 404; throw err; }
    let rawPublicKey;
    try {
      rawPublicKey = Buffer.from(record.pk, 'base64url');
    } catch {
      rawPublicKey = null;
    }
    const invite = {
      id: record.id,
      node8: record.node8,
      pk: record.pk,
      rawPublicKey,
      cat: record.cat,
      trackers: record.trackers
    };
    const trackers = this._mergedTrackers(record.trackers);
    try {
      const signed = await this._resolveAndVerify(invite, trackers);
      record.catalog = signed;
      record.name = signed.catalog.node.name || record.name;
      record.itemCount = signed.catalog.items.length;
      record.lastSyncAt = new Date().toISOString();
      record.online = true;
    } catch (e) {
      record.online = false;
    }
    this._persist();
    return this._summary(record);
  }

  removePeer(node8) {
    const existed = this.peers.delete(node8);
    if (existed) this._persist();
    return existed;
  }

  getPeer(node8) {
    return this.peers.get(node8) || null;
  }

  _summary(record) {
    return {
      id: record.id,
      node8: record.node8,
      name: record.name,
      itemCount: record.itemCount,
      lastSyncAt: record.lastSyncAt,
      online: record.online
    };
  }

  listPeers() {
    return [...this.peers.values()].map((r) => this._summary(r));
  }

  peerCount() {
    return this.peers.size;
  }

  // Aggregate remote items across all peers, shaped for RomeFlix.
  aggregatedItems() {
    const items = [];
    for (const record of this.peers.values()) {
      if (!record.catalog || !record.catalog.catalog) continue;
      for (const it of record.catalog.catalog.items) {
        if (items.length >= MAX_AGGREGATED_ITEMS) return items; // bound the payload
        if (!it || typeof it !== 'object' || !SHARE_ID.test(String(it.shareId))) continue;
        items.push({
          id: `mesh:${record.node8}:${it.shareId}`,
          node8: record.node8,
          nodeName: record.name,
          shareId: it.shareId,
          title: it.title,
          type: it.type,
          year: it.year,
          show: it.show,
          season: it.season,
          episode: it.episode,
          duration: it.duration,
          width: it.width,
          height: it.height,
          length: it.length,
          category: it.category,
          hasThumb: typeof it.thumb === 'string' && it.thumb.length > 0
        });
      }
    }
    return items;
  }

  _findItem(node8, shareId) {
    const record = this.peers.get(node8);
    if (!record || !record.catalog || !record.catalog.catalog) return null;
    const it = record.catalog.catalog.items.find((x) => x && x.shareId === shareId);
    if (!it) return null;
    return { record, item: it };
  }

  // Full metadata for a remote item.
  getRemoteItem(node8, shareId) {
    const found = this._findItem(node8, shareId);
    if (!found) return null;
    const { record, item } = found;
    return {
      id: `mesh:${node8}:${shareId}`,
      node8,
      nodeName: record.name,
      shareId,
      infoHash: item.infoHash,
      title: item.title,
      type: item.type,
      year: item.year,
      show: item.show,
      season: item.season,
      episode: item.episode,
      duration: item.duration,
      width: item.width,
      height: item.height,
      length: item.length,
      category: item.category,
      container: item.container,
      vcodec: item.vcodec,
      acodec: item.acodec,
      name: item.name,
      hasThumb: typeof item.thumb === 'string' && item.thumb.length > 0
    };
  }

  // Magnet (+trackers) to stream a remote item, or null.
  getStreamTarget(node8, shareId) {
    const found = this._findItem(node8, shareId);
    if (!found) return null;
    const { record, item } = found;
    let magnet = typeof item.magnet === 'string' ? item.magnet : null;
    if (!magnet || !new RegExp(`urn:btih:${shareId}`, 'i').test(magnet)) {
      magnet = magnetFromInfoHash(shareId, this._mergedTrackers(record.trackers));
    }
    return { magnet, trackers: this._mergedTrackers(record.trackers), name: item.name, length: item.length, container: item.container };
  }

  // Thumbnail data URI for a remote item, or null.
  getThumb(node8, shareId) {
    const found = this._findItem(node8, shareId);
    if (!found) return null;
    const thumb = found.item.thumb;
    if (typeof thumb !== 'string' || !thumb.startsWith('data:image/')) return null;
    // Mirror the build-side cap (catalog.js): never consume an oversized thumb
    // from a peer's catalog.
    if (thumb.length > MAX_THUMB_BYTES) return null;
    return thumb;
  }
}

module.exports = { PeersStore };
