'use strict';

// RomeFlix Mesh entrypoint: loads config + identity, wires the engine modules
// together, seeds previously-shared items and the signed catalog, and serves
// the HTTP API. Runs as its own process/service, independent of the RomeFlix
// server (which talks to it over HTTP only).

const fs = require('fs');
const http = require('http');
const path = require('path');

const { loadConfig } = require('./config');
const { loadOrCreateIdentity } = require('./identity');
const { MeshLibrary } = require('./library');
const { Seeder } = require('./seeder');
const { MeshDHT } = require('./dht');
const { PeersStore } = require('./peers');
const { Consumer } = require('./consumer');
const { encodeInvite, toLink } = require('./invite');
const {
  catalogItemFromShare,
  buildCatalogObject,
  signCatalog
} = require('./catalog');
const { createHandler } = require('./api');

const ENGINE_NAME = 'peerflix + torrent-stream';

async function createNode(env) {
  const config = loadConfig(env || process.env);
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.cacheDir, { recursive: true });

  const identity = loadOrCreateIdentity(config.dataDir);
  const library = new MeshLibrary(config.libraryPath);

  const dht = new MeshDHT({
    enabled: config.dhtEnabled,
    bootstrap: config.dhtBootstrap,
    host: config.bindAddress
  });
  dht.start();

  const seeder = new Seeder({ trackers: config.trackers, torrentDht: config.torrentDht });
  const peers = new PeersStore({
    dataDir: config.dataDir,
    cacheDir: config.cacheDir,
    trackers: config.trackers,
    torrentDht: config.torrentDht,
    dht
  });
  peers.load();

  const consumer = new Consumer({
    cacheDir: config.cacheDir,
    cacheLimit: config.cacheLimit,
    maxStreams: config.maxStreams,
    idleTimeout: config.idleTimeout,
    acquireTimeout: config.acquireTimeout,
    trackers: config.trackers,
    torrentDht: config.torrentDht
  });

  const sharesPath = path.join(config.dataDir, 'shares.json');
  const catalogPath = path.join(config.dataDir, 'catalog.json');
  const sharedIds = new Set();

  function loadSharedIds() {
    try {
      const parsed = JSON.parse(fs.readFileSync(sharesPath, 'utf8'));
      if (parsed && Array.isArray(parsed.items)) {
        for (const id of parsed.items) if (typeof id === 'string') sharedIds.add(id);
      }
    } catch { /* no shares yet */ }
  }

  function persistShares() {
    const out = { version: 1, items: [...sharedIds] };
    const tmp = `${sharesPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2), 'utf8');
    fs.renameSync(tmp, sharesPath);
  }

  // Serialize catalog rebuilds so create-torrent never races the file write.
  let rebuildChain = Promise.resolve();
  let catalogInfoHash = null;

  function rebuildCatalog() {
    rebuildChain = rebuildChain.then(doRebuild, doRebuild);
    return rebuildChain;
  }

  async function doRebuild() {
    const items = seeder.listShares().map((record) => catalogItemFromShare(record, record.item));
    const catalogObject = buildCatalogObject(identity, items);
    const signed = signCatalog(catalogObject, identity);
    const tmp = `${catalogPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(signed, null, 2), 'utf8');
    fs.renameSync(tmp, catalogPath);
    catalogInfoHash = await seeder.seedCatalog(catalogPath);
    // Best-effort BEP44 publish: (1) latest catalog pointer under the node key,
    // (2) the full node record under the short-code-derived key so the 8-char
    // code resolves this node from the DHT alone (no central directory).
    dht.publish(identity, catalogInfoHash).catch(() => {});
    dht.publishNodeRecord(identity, catalogInfoHash, seeder.trackers).catch(() => {});
    return catalogInfoHash;
  }

  function buildInviteCode() {
    const cat = catalogInfoHash || '0'.repeat(40);
    return encodeInvite({
      id: identity.id,
      pk: identity.rawPublicKeyBase64url(),
      name: identity.name,
      cat,
      tr: config.trackers
    });
  }

  function shareSummary(record) {
    const item = record.item || {};
    return {
      shareId: record.shareId,
      // Local library id of the shared item, so the web can join a share back to
      // its exact library row by id instead of degrading to a title match (two
      // library items with the same title would otherwise be indistinguishable).
      itemId: record.itemId,
      title: item.title || record.name,
      type: item.type || 'video',
      category: item.category || 'home',
      length: record.length,
      seeding: true,
      peers: seeder.peersFor(record.shareId)
    };
  }

  async function shareItem(itemId) {
    const item = library.getItem(itemId);
    if (!item) { const e = new Error('Ítem no encontrado en la biblioteca'); e.status = 404; throw e; }
    const filePath = library.resolvePath(itemId);
    if (!filePath) { const e = new Error('El archivo del ítem no está disponible'); e.status = 404; throw e; }
    const withPath = Object.assign({}, item, { id: itemId, path: filePath });
    const record = await seeder.seedItem(withPath);
    sharedIds.add(itemId);
    persistShares();
    await rebuildCatalog();
    return shareSummary(record);
  }

  async function shareCategory(category) {
    const items = library.itemsByCategory(category);
    let shared = 0;
    for (const it of items) {
      const filePath = library.resolvePath(it.id);
      if (!filePath) continue;
      const withPath = Object.assign({}, it, { path: filePath });
      await seeder.seedItem(withPath);
      sharedIds.add(it.id);
      shared += 1;
    }
    persistShares();
    await rebuildCatalog();
    return { shared };
  }

  async function unshareItem(shareId) {
    const record = seeder.getShare(shareId);
    if (!record) return false;
    seeder.stopSeed(shareId);
    if (record.itemId) sharedIds.delete(record.itemId);
    persistShares();
    await rebuildCatalog();
    return true;
  }

  async function renameNode(name) {
    identity.setName(name);
    await rebuildCatalog();
    return identity.name;
  }

  function sharesList() {
    return seeder.listShares().map(shareSummary);
  }

  // Seed previously-shared items on startup (only those still in the library).
  loadSharedIds();
  for (const id of [...sharedIds]) {
    const item = library.getItem(id);
    const filePath = item ? library.resolvePath(id) : null;
    if (!item || !filePath) {
      sharedIds.delete(id);
      continue;
    }
    try {
      await seeder.seedItem(Object.assign({}, item, { id, path: filePath }));
    } catch {
      sharedIds.delete(id);
    }
  }
  persistShares();
  await rebuildCatalog();

  const ctx = {
    config,
    identity,
    library,
    seeder,
    dht,
    peers,
    consumer,
    engineName: ENGINE_NAME,
    buildInviteCode,
    inviteLink: (code) => toLink(code),
    shareItem,
    shareCategory,
    unshareItem,
    renameNode,
    sharesList
  };

  const server = http.createServer(createHandler(ctx));

  function listen() {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(config.port, config.host, () => resolve(server));
    });
  }

  async function shutdown() {
    try { server.close(); } catch { /* ignore */ }
    try { consumer.destroy(); } catch { /* ignore */ }
    try { seeder.destroy(); } catch { /* ignore */ }
    try { dht.destroy(); } catch { /* ignore */ }
  }

  return { ctx, server, config, listen, shutdown };
}

async function main() {
  const node = await createNode(process.env);
  await node.listen();
  // eslint-disable-next-line no-console
  console.log(`[mesh] RomeFlix Mesh escuchando en http://${node.config.host}:${node.config.port} ` +
    `(nodo ${node.ctx.identity.node8} "${node.ctx.identity.name}", motor: ${ENGINE_NAME})`);

  let closing = false;
  const stop = async (signal) => {
    if (closing) return;
    closing = true;
    // eslint-disable-next-line no-console
    console.log(`[mesh] Señal ${signal} recibida, cerrando...`);
    await node.shutdown();
    const force = setTimeout(() => process.exit(0), 3000);
    force.unref();
    setTimeout(() => process.exit(0), 300).unref();
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
}

if (require.main === module) {
  main().catch((err) => {
    // eslint-disable-next-line no-console
    console.error('[mesh] Error fatal al arrancar:', err && err.message ? err.message : err);
    process.exit(1);
  });
}

module.exports = { createNode };
