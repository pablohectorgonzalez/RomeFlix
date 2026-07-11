'use strict';

// BEP44 mutable items over the BitTorrent DHT, used to publish/resolve the
// *latest* catalog infoHash under a node's public key. Signing and verification
// use Node's native ed25519 (no native DHT crypto addon).
//
// Everything degrades gracefully: if the DHT is disabled, has no peers, or a
// lookup times out, publish is a no-op and resolve returns null so callers fall
// back to the catalogInfoHash embedded in the invite code.

const crypto = require('crypto');
const DHT = require('bittorrent-dht');
const { publicKeyObjectFromRaw } = require('./identity');

const HEX40 = /^[a-f0-9]{40}$/;
const RESOLVE_TIMEOUT_MS = 4000;

class MeshDHT {
  constructor(options) {
    const opts = options || {};
    this.enabled = opts.enabled !== false;
    this.bootstrap = opts.bootstrap; // undefined = library default, false = isolated
    this.host = opts.host || '0.0.0.0';
    this.dht = null;
    this._seq = 0;
    this._ready = false;
  }

  start() {
    if (!this.enabled) return;
    const dhtOpts = {
      verify: (sig, message, publicKey) => {
        try {
          return crypto.verify(null, message, publicKeyObjectFromRaw(Buffer.from(publicKey)), Buffer.from(sig));
        } catch {
          return false;
        }
      }
    };
    if (this.bootstrap !== undefined) dhtOpts.bootstrap = this.bootstrap;
    try {
      this.dht = new DHT(dhtOpts);
      this.dht.on('error', () => { /* keep degrading silently */ });
      this.dht.listen(0, this.host, () => { this._ready = true; });
    } catch {
      this.dht = null;
    }
  }

  _nextSeq() {
    const epoch = Math.floor(Date.now() / 1000);
    this._seq = Math.max(this._seq + 1, epoch);
    return this._seq;
  }

  // Publish the current catalog infoHash under the node key. Resolves to the
  // BEP44 target hash (hex) on success or null on any failure.
  publish(identity, catalogInfoHash) {
    return new Promise((resolve) => {
      if (!this.enabled || !this.dht || typeof catalogInfoHash !== 'string' || !HEX40.test(catalogInfoHash)) {
        resolve(null);
        return;
      }
      const opts = {
        k: identity.rawPublicKey,
        seq: this._nextSeq(),
        v: Buffer.from(catalogInfoHash, 'utf8'),
        sign: (buf) => identity.sign(buf)
      };
      let done = false;
      const finish = (val) => { if (!done) { done = true; resolve(val); } };
      const timer = setTimeout(() => finish(null), RESOLVE_TIMEOUT_MS);
      try {
        this.dht.put(opts, (err, hash) => {
          clearTimeout(timer);
          // "No nodes to query" is expected on an isolated/bootstrapping DHT.
          finish(err ? null : (hash ? hash.toString('hex') : null));
        });
      } catch {
        clearTimeout(timer);
        finish(null);
      }
    });
  }

  // Resolve the latest published catalog infoHash for a raw public key, or null.
  resolve(rawPublicKey) {
    return new Promise((resolve) => {
      if (!this.enabled || !this.dht || !Buffer.isBuffer(rawPublicKey) || rawPublicKey.length !== 32) {
        resolve(null);
        return;
      }
      let target;
      try {
        target = crypto.createHash('sha1').update(rawPublicKey).digest();
      } catch {
        resolve(null);
        return;
      }
      let done = false;
      const finish = (val) => { if (!done) { done = true; resolve(val); } };
      const timer = setTimeout(() => finish(null), RESOLVE_TIMEOUT_MS);
      try {
        this.dht.get(target, (err, res) => {
          clearTimeout(timer);
          if (err || !res || !res.v) { finish(null); return; }
          try {
            const value = Buffer.from(res.v).toString('utf8').trim();
            finish(HEX40.test(value) ? value : null);
          } catch {
            finish(null);
          }
        });
      } catch {
        clearTimeout(timer);
        finish(null);
      }
    });
  }

  destroy() {
    if (this.dht) {
      try { this.dht.destroy(() => {}); } catch { /* ignore */ }
      this.dht = null;
    }
  }
}

module.exports = { MeshDHT };
