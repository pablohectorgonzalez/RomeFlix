'use strict';

// Seeder: originates torrents for local library files and for the signed
// catalog, then keeps them available with torrent-stream (same ecosystem as
// peerflix). torrent-stream is pointed at the directory that already contains
// the file, so it hash-checks the existing data and seeds without copying.
//
// infoHash is derived only from the torrent `info` dict (name + piece data), so
// it is stable across restarts and independent of the announce list — shareIds
// stay valid even if the tracker set changes.

const path = require('path');
const createTorrent = require('create-torrent');
const torrentStream = require('torrent-stream');
const parseTorrent = require('parse-torrent');

function createTorrentBuffer(filePath, name, trackers) {
  return new Promise((resolve, reject) => {
    const opts = { name };
    if (Array.isArray(trackers) && trackers.length) opts.announceList = trackers.map((t) => [t]);
    createTorrent(filePath, opts, (err, torrent) => {
      if (err) reject(err);
      else resolve(torrent);
    });
  });
}

class Seeder {
  constructor(options) {
    const opts = options || {};
    this.trackers = Array.isArray(opts.trackers) ? opts.trackers : [];
    this.torrentDht = opts.torrentDht !== false;
    this.shares = new Map(); // shareId -> record
    this.catalogSeed = null; // { infoHash, magnet, engine }
    this._destroyed = false;
  }

  _magnetFor(infoHash, name) {
    return parseTorrent.toMagnetURI({ infoHash, name, announce: this.trackers.slice() });
  }

  async _createTorrent(filePath, name) {
    const torrentBuf = await createTorrentBuffer(filePath, name, this.trackers);
    const parsed = parseTorrent(torrentBuf);
    const infoHash = parsed.infoHash;
    return {
      torrentBuf,
      infoHash,
      magnet: this._magnetFor(infoHash, name),
      length: Number.isFinite(parsed.length) ? parsed.length : 0
    };
  }

  // Start a torrent-stream engine that verifies + seeds the file(s) already
  // present under `dir`, then begins listening for incoming peers.
  _startEngine(torrentBuf, dir) {
    return new Promise((resolve, reject) => {
      let engine;
      try {
        engine = torrentStream(torrentBuf, {
          path: dir,
          trackers: this.trackers.slice(),
          dht: this.torrentDht
        });
      } catch (err) {
        reject(err);
        return;
      }
      let settled = false;
      const onError = (err) => {
        if (settled) return;
        settled = true;
        try { engine.destroy(() => {}); } catch { /* ignore */ }
        reject(err);
      };
      engine.on('error', onError);
      engine.on('ready', () => {
        if (settled) return;
        try {
          engine.files.forEach((f) => f.select());
          engine.listen(0, () => {
            settled = true;
            resolve(engine);
          });
        } catch (err) {
          onError(err);
        }
      });
    });
  }

  // Seed a validated library item. `item` must include an absolute `path` that
  // exists (validated by the caller against the library). Idempotent by shareId.
  async seedItem(item) {
    const filePath = item.path;
    const name = path.basename(filePath);
    const info = await this._createTorrent(filePath, name);
    const existing = this.shares.get(info.infoHash);
    if (existing) {
      existing.item = item;
      existing.itemId = item.id;
      existing.magnet = info.magnet; // refresh trackers if they changed
      return existing;
    }
    const engine = await this._startEngine(info.torrentBuf, path.dirname(filePath));
    const record = {
      shareId: info.infoHash,
      infoHash: info.infoHash,
      magnet: info.magnet,
      name,
      length: info.length,
      filePath,
      itemId: item.id,
      item,
      engine
    };
    this.shares.set(info.infoHash, record);
    return record;
  }

  stopSeed(shareId) {
    const record = this.shares.get(shareId);
    if (!record) return false;
    try { record.engine.destroy(() => {}); } catch { /* ignore */ }
    this.shares.delete(shareId);
    return true;
  }

  isSeeding(shareId) {
    return this.shares.has(shareId);
  }

  getShare(shareId) {
    return this.shares.get(shareId) || null;
  }

  listShares() {
    return [...this.shares.values()];
  }

  peersFor(shareId) {
    const record = this.shares.get(shareId);
    if (!record || !record.engine || !record.engine.swarm) return 0;
    try {
      return record.engine.swarm.wires.length;
    } catch {
      return 0;
    }
  }

  // Seed the catalog file. Replaces the previous catalog engine when the content
  // (and therefore the infoHash) changed. Returns the current catalogInfoHash.
  async seedCatalog(catalogFilePath) {
    const info = await this._createTorrent(catalogFilePath, path.basename(catalogFilePath));
    if (this.catalogSeed && this.catalogSeed.infoHash === info.infoHash) {
      return this.catalogSeed.infoHash;
    }
    if (this.catalogSeed) {
      try { this.catalogSeed.engine.destroy(() => {}); } catch { /* ignore */ }
      this.catalogSeed = null;
    }
    const engine = await this._startEngine(info.torrentBuf, path.dirname(catalogFilePath));
    this.catalogSeed = { infoHash: info.infoHash, magnet: info.magnet, engine };
    return info.infoHash;
  }

  catalogInfoHash() {
    return this.catalogSeed ? this.catalogSeed.infoHash : null;
  }

  destroy() {
    this._destroyed = true;
    for (const record of this.shares.values()) {
      try { record.engine.destroy(() => {}); } catch { /* ignore */ }
    }
    this.shares.clear();
    if (this.catalogSeed) {
      try { this.catalogSeed.engine.destroy(() => {}); } catch { /* ignore */ }
      this.catalogSeed = null;
    }
  }
}

module.exports = { Seeder };
