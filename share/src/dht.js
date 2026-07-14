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
const { publicKeyObjectFromRaw, rawPublicKeyFromKeyObject } = require('./identity');

const HEX40 = /^[a-f0-9]{40}$/;
const RESOLVE_TIMEOUT_MS = 4000;
// BEP44 put/get over the real DHT needs time to find the closest nodes, collect
// write tokens and store — the short 4s pointer timeout is too tight for the
// code rendezvous, whose success is required (there is no embedded fallback).
const PUBLISH_TIMEOUT_MS = 25000;
const CODE_RESOLVE_TIMEOUT_MS = 15000;
const NODE_RECORD_MAX = 950; // BEP44 mutable value limit is ~1000 bytes

// Deterministic ed25519 keypair derived from the node's short code. Both the
// publisher and any resolver that knows the 8-char code derive the SAME keypair,
// so the code alone locates the node's record in the DHT (target = sha1(pub)).
function codeKeyPair(code) {
  const seed = crypto.createHash('sha256').update('romeflix-mesh-code:' + code).digest(); // 32 bytes
  const pkcs8 = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]);
  const privateKey = crypto.createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
  const publicKey = crypto.createPublicKey(privateKey);
  return { privateKey, rawPublicKey: rawPublicKeyFromKeyObject(publicKey) };
}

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

  // Publish the node's own record (real pubkey + catalog infoHash + trackers)
  // under the code-derived key, so anyone who knows the 8-char code can resolve
  // this node from the DHT alone — no server, no directory. Returns the BEP44
  // target hash (hex) on success or null on any failure.
  publishNodeRecord(identity, catalogInfoHash, trackers) {
    return new Promise((resolve) => {
      if (!this.enabled || !this.dht || !identity || typeof identity.code !== 'string') {
        resolve(null);
        return;
      }
      let kp;
      try { kp = codeKeyPair(identity.code); } catch { resolve(null); return; }
      const record = JSON.stringify({
        v: 1,
        pk: identity.rawPublicKeyBase64url(),
        name: String(identity.name || '').slice(0, 80),
        cat: HEX40.test(String(catalogInfoHash || '')) ? catalogInfoHash : '',
        tr: (Array.isArray(trackers) ? trackers : []).slice(0, 12)
      });
      const v = Buffer.from(record, 'utf8');
      if (v.length > NODE_RECORD_MAX) { resolve(null); return; }
      const opts = { k: kp.rawPublicKey, seq: this._nextSeq(), v, sign: (buf) => crypto.sign(null, buf, kp.privateKey) };
      let done = false;
      const finish = (val) => { if (!done) { done = true; resolve(val); } };
      const timer = setTimeout(() => finish(null), PUBLISH_TIMEOUT_MS);
      try {
        this.dht.put(opts, (err, hash) => {
          clearTimeout(timer);
          finish(err ? null : (hash ? hash.toString('hex') : null));
        });
      } catch {
        clearTimeout(timer);
        finish(null);
      }
    });
  }

  // Resolve a node record by its 8-char code. Returns { pk, name, cat, tr } or
  // null. The caller MUST verify codeForPublicKey(pk) === code before trusting it.
  resolveByCode(code) {
    return new Promise((resolve) => {
      if (!this.enabled || !this.dht || typeof code !== 'string' || !code) { resolve(null); return; }
      let target;
      try {
        const kp = codeKeyPair(code);
        target = crypto.createHash('sha1').update(kp.rawPublicKey).digest();
      } catch { resolve(null); return; }
      let done = false;
      const finish = (val) => { if (!done) { done = true; resolve(val); } };
      const timer = setTimeout(() => finish(null), CODE_RESOLVE_TIMEOUT_MS);
      try {
        this.dht.get(target, (err, res) => {
          clearTimeout(timer);
          if (err || !res || !res.v) { finish(null); return; }
          try {
            const parsed = JSON.parse(Buffer.from(res.v).toString('utf8'));
            finish(parsed && typeof parsed.pk === 'string' ? parsed : null);
          } catch { finish(null); }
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
