'use strict';

// Node identity: an ed25519 key pair generated on first start using Node's
// native crypto (no native addons). The private key is stored as PEM with 0600
// permissions; public identity is persisted in node.json.

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

// DER SPKI prefix for an ed25519 public key. The final 32 bytes of an exported
// SPKI key are the raw public key; prepending this prefix rebuilds a KeyObject.
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function rawPublicKeyFromKeyObject(publicKey) {
  const der = publicKey.export({ type: 'spki', format: 'der' });
  return der.subarray(der.length - 32);
}

// Crockford base32 (no I, L, O, U): unambiguous when read aloud or typed on a
// TV remote. 5 bytes -> exactly 8 characters.
const MESH_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function base32Crockford(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += MESH_CODE_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += MESH_CODE_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

// The node's short code: 8-char base32 of the first 40 bits of sha256(pubkey).
// Stable, unique per node, and cryptographically bound to the key — a resolver
// re-derives it from the record's public key to reject spoofed rendezvous data.
function codeForPublicKey(rawPublicKey) {
  const digest = crypto.createHash('sha256').update(rawPublicKey).digest();
  return base32Crockford(digest.subarray(0, 5));
}

// A friendly default node name from the machine hostname: just the first label,
// title-cased, so a DHCP FQDN like "customer.foo.isp.net" becomes "RomeFlix de
// Customer" instead of leaking the whole ISP hostname into invite codes.
function defaultNodeName() {
  const label = String(os.hostname() || 'RomeFlix').split('.')[0].trim() || 'RomeFlix';
  // A plain "romeflix" host would produce "RomeFlix de Romeflix"; just use the brand.
  if (/^rome-?flix$/i.test(label)) return 'RomeFlix';
  const pretty = label.charAt(0).toUpperCase() + label.slice(1);
  return `RomeFlix de ${pretty}`.slice(0, 80);
}

// Rebuild a public KeyObject from a raw 32-byte ed25519 key.
function publicKeyObjectFromRaw(raw) {
  if (!Buffer.isBuffer(raw) || raw.length !== 32) {
    throw new Error('clave pública ed25519 inválida (se esperan 32 bytes)');
  }
  return crypto.createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
    format: 'der',
    type: 'spki'
  });
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

class Identity {
  constructor(privateKey, publicKey, meta) {
    this.privateKey = privateKey;
    this.publicKey = publicKey;
    this.rawPublicKey = rawPublicKeyFromKeyObject(publicKey);
    this.id = this.rawPublicKey.toString('hex'); // 64 hex chars
    this.node8 = this.id.slice(0, 8);
    this.code = codeForPublicKey(this.rawPublicKey); // 8-char short code

    this.name = meta.name;
    this.createdAt = meta.createdAt;
    this._keyPath = meta.keyPath;
    this._metaPath = meta.metaPath;
  }

  // Sign a message buffer with the node private key -> raw ed25519 signature.
  sign(message) {
    return crypto.sign(null, message, this.privateKey);
  }

  rawPublicKeyBase64url() {
    return this.rawPublicKey.toString('base64url');
  }

  setName(name) {
    const clean = String(name || '').trim().slice(0, 80);
    if (!clean) throw new Error('El nombre del nodo no puede estar vacío');
    this.name = clean;
    this._persistMeta();
    return this.name;
  }

  _persistMeta() {
    const data = { id: this.id, name: this.name, createdAt: this.createdAt };
    const tmp = `${this._metaPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, this._metaPath);
  }
}

// Load an existing identity or generate a new one under dataDir.
function loadOrCreateIdentity(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const keyPath = path.join(dataDir, 'node.key');
  const metaPath = path.join(dataDir, 'node.json');

  let privateKey;
  let publicKey;

  if (fs.existsSync(keyPath)) {
    const pem = fs.readFileSync(keyPath, 'utf8');
    privateKey = crypto.createPrivateKey(pem);
    publicKey = crypto.createPublicKey(privateKey);
  } else {
    const kp = crypto.generateKeyPairSync('ed25519');
    privateKey = kp.privateKey;
    publicKey = kp.publicKey;
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    // Write with 0600 permissions from the start.
    const fd = fs.openSync(keyPath, 'w', 0o600);
    try {
      fs.writeFileSync(fd, pem);
    } finally {
      fs.closeSync(fd);
    }
    fs.chmodSync(keyPath, 0o600);
  }

  const existingMeta = readJsonSafe(metaPath) || {};
  const meta = {
    name: typeof existingMeta.name === 'string' && existingMeta.name.trim()
      ? existingMeta.name.trim().slice(0, 80)
      : defaultNodeName(),
    createdAt: typeof existingMeta.createdAt === 'string' ? existingMeta.createdAt : new Date().toISOString(),
    keyPath,
    metaPath
  };

  const identity = new Identity(privateKey, publicKey, meta);
  identity._persistMeta();
  return identity;
}

module.exports = {
  Identity,
  loadOrCreateIdentity,
  publicKeyObjectFromRaw,
  rawPublicKeyFromKeyObject,
  codeForPublicKey,
  base32Crockford,
  MESH_CODE_ALPHABET,
  ED25519_SPKI_PREFIX
};
