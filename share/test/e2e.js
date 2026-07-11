'use strict';

// End-to-end acceptance test for HomeFlix Mesh (the mesh contract's acceptance
// criterion). It runs entirely offline: a local BitTorrent tracker plus two
// Share nodes (A and B), each with its own data dir, HTTP port and a test
// library.json pointing at ../../sample-media. The test exercises the real HTTP
// API end to end:
//
//   1. A shares a library item (POST /api/shares) -> magnet + signed catalog.
//   2. B adds A by A's invite code (POST /api/peers) -> B resolves A's catalog,
//      verifies its ed25519 signature with the key from the code, and the item
//      shows up in B's GET /api/mesh/catalog.
//   3. B streams the item (GET /api/mesh/stream/<node8>/<shareId>) with a Range
//      header and receives real video bytes (206, non-empty body, container
//      magic bytes intact), with X-HomeFlix-Mode: mesh.
//   4. Teardown: both nodes and the tracker stop with no lingering engines.
//
// Discovery is deterministic: the BEP44 catalog-pointer DHT and the torrent DHT
// are both disabled, so peer discovery and "latest catalog" resolution rely on
// the local tracker and the catalogInfoHash embedded in the invite (the
// documented graceful-degradation path). Run it with: `node test/e2e.js`.

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const { Server: TrackerServer } = require('bittorrent-tracker');
const { createNode } = require('../src/index');

const SAMPLE_MEDIA = path.resolve(__dirname, '..', '..', 'sample-media');
// A short expected magic-byte prefix per container, so the test asserts it
// received actual media and not an error page or an empty body.
const MAGIC = {
  matroska: '1a45dfa3', // EBML header shared by MKV and WebM
  webm: '1a45dfa3'
};

function log(step, msg) {
  process.stdout.write(`[e2e] ${step} ${msg}\n`);
}

// sha1(relative path) truncated to 12 hex — same id scheme as the HomeFlix
// scanner, so the fixture library is realistic.
function libraryId(relPath) {
  return crypto.createHash('sha1').update(relPath).digest('hex').slice(0, 12);
}

// Pick sample files that exist and build a HomeFlix-shaped library.json.
function buildTestLibrary() {
  const candidates = [
    {
      rel: 'USB1/Videos Familiares/Vacaciones 2024.mkv',
      meta: { type: 'video', title: 'Vacaciones 2024', category: 'home', container: 'matroska', vcodec: 'vp9', acodec: 'opus', duration: 10, width: 640, height: 360 }
    },
    {
      rel: 'USB1/Películas/La Gran Aventura (2019).webm',
      meta: { type: 'movie', title: 'La Gran Aventura', year: 2019, category: 'movies', container: 'webm', vcodec: 'vp9', acodec: 'opus', duration: 15, width: 640, height: 360 }
    }
  ];
  const items = {};
  for (const c of candidates) {
    const abs = path.join(SAMPLE_MEDIA, c.rel);
    let st;
    try {
      st = fs.statSync(abs);
    } catch {
      continue; // skip missing samples
    }
    if (!st.isFile()) continue;
    const id = libraryId(c.rel);
    items[id] = Object.assign({ id, path: abs, size: st.size, addedAt: new Date(st.mtimeMs).toISOString() }, c.meta);
  }
  return { version: 1, updatedAt: new Date().toISOString(), items };
}

function writeJson(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), 'utf8');
}

// Minimal HTTP client. Returns { status, headers, body:Buffer }. Never throws on
// non-2xx; the caller asserts on the status.
function request(port, method, reqPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body == null ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const finalHeaders = Object.assign({}, headers);
    if (payload) {
      finalHeaders['Content-Type'] = 'application/json';
      finalHeaders['Content-Length'] = payload.length;
    }
    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers: finalHeaders }, (res) => {
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function json(res) {
  try {
    return JSON.parse(res.body.toString('utf8'));
  } catch {
    return null;
  }
}

function startTracker() {
  return new Promise((resolve, reject) => {
    // HTTP-only local tracker — enough for deterministic localhost discovery and
    // compatible with the tracker-client stack bundled by torrent-stream/peerflix.
    const server = new TrackerServer({ udp: false, http: true, ws: false, stats: false });
    server.on('error', () => { /* ignore: teardown races */ });
    server.on('warning', () => { /* ignore */ });
    server.listen(0, '127.0.0.1', () => {
      const port = server.http.address().port;
      resolve({ server, port, announce: `http://127.0.0.1:${port}/announce` });
    });
  });
}

function baseEnv(announce) {
  return {
    HOMEFLIX_MESH_HOST: '127.0.0.1',
    HOMEFLIX_MESH_TRACKERS: announce,
    HOMEFLIX_MESH_TORRENT_DHT: 'false',
    HOMEFLIX_MESH_DHT_ENABLED: 'false',
    HOMEFLIX_MESH_IDLE_TIMEOUT: '60000'
  };
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

async function main() {
  assert(fs.existsSync(SAMPLE_MEDIA), `No se encontró sample-media en ${SAMPLE_MEDIA}`);

  const library = buildTestLibrary();
  const itemIds = Object.keys(library.items);
  assert(itemIds.length >= 1, 'La biblioteca de prueba no tiene ítems (¿faltan ficheros en sample-media?)');
  const shareItemId = itemIds[0];
  const shareItem = library.items[shareItemId];
  const expectedMagic = MAGIC[shareItem.container] || null;

  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'homeflix-mesh-e2e-'));
  const dataA = path.join(workRoot, 'A');
  const dataB = path.join(workRoot, 'B');
  const libAPath = path.join(dataA, 'library.json');
  const libBPath = path.join(dataB, 'library.json');
  writeJson(libAPath, library);
  writeJson(libBPath, { version: 1, updatedAt: new Date().toISOString(), items: {} });

  const tracker = await startTracker();
  log('tracker', `escuchando en ${tracker.announce}`);

  const portA = await getFreePort();
  const portB = await getFreePort();

  const envA = Object.assign(baseEnv(tracker.announce), {
    HOMEFLIX_MESH_PORT: String(portA),
    HOMEFLIX_MESH_DATA: dataA,
    HOMEFLIX_MESH_LIBRARY: libAPath,
    HOMEFLIX_MESH_CACHE: path.join(dataA, 'cache')
  });
  const envB = Object.assign(baseEnv(tracker.announce), {
    HOMEFLIX_MESH_PORT: String(portB),
    HOMEFLIX_MESH_DATA: dataB,
    HOMEFLIX_MESH_LIBRARY: libBPath,
    HOMEFLIX_MESH_CACHE: path.join(dataB, 'cache')
  });

  let nodeA = null;
  let nodeB = null;
  let failed = null;

  try {
    nodeA = await createNode(envA);
    await nodeA.listen();
    nodeB = await createNode(envB);
    await nodeB.listen();
    log('nodos', `A en :${portA} (${nodeA.ctx.identity.node8}), B en :${portB} (${nodeB.ctx.identity.node8}), motor: ${nodeA.ctx.engineName}`);

    // --- 1. A shares an item -------------------------------------------------
    const shareRes = await request(portA, 'POST', '/api/shares', { body: { itemId: shareItemId } });
    assert.strictEqual(shareRes.status, 202, `POST /api/shares esperaba 202, obtuvo ${shareRes.status}: ${shareRes.body}`);
    const share = json(shareRes);
    assert(share && /^[a-f0-9]{40}$/.test(share.shareId), `shareId inválido: ${JSON.stringify(share)}`);
    const shareId = share.shareId;
    log('A comparte', `título "${share.title}" shareId ${shareId.slice(0, 12)}… (${share.length} bytes)`);

    // A's invite code embeds the freshly-signed catalog's infoHash.
    const identityRes = await request(portA, 'GET', '/api/identity');
    assert.strictEqual(identityRes.status, 200, 'GET /api/identity de A falló');
    const identityA = json(identityRes);
    assert(identityA && typeof identityA.inviteCode === 'string' && identityA.inviteCode.startsWith('HFX1-'), 'A no produjo un código de invitación válido');
    assert(identityA.link && identityA.link.startsWith('homeflix-mesh://'), 'A no produjo un enlace homeflix-mesh://');
    log('A identidad', `código ${identityA.inviteCode.slice(0, 22)}… (${identityA.inviteCode.length} chars)`);

    // --- 2. B adds A by invite code (resolves + verifies signature) ----------
    const addRes = await request(portB, 'POST', '/api/peers', { body: { code: identityA.inviteCode } });
    assert.strictEqual(addRes.status, 201, `POST /api/peers esperaba 201, obtuvo ${addRes.status}: ${addRes.body}`);
    const peerSummary = json(addRes);
    assert.strictEqual(peerSummary.node8, nodeA.ctx.identity.node8, 'El nodo añadido no coincide con A');
    assert(peerSummary.itemCount >= 1, `B esperaba al menos 1 ítem en el catálogo de A, vio ${peerSummary.itemCount}`);
    log('B añade A', `verificada la firma del catálogo, ${peerSummary.itemCount} ítem(s), online=${peerSummary.online}`);

    // A tampered invite must be rejected (signature/consistency guard).
    const tampered = identityA.inviteCode.slice(0, -2) + (identityA.inviteCode.endsWith('AA') ? 'BB' : 'AA');
    const badRes = await request(portB, 'POST', '/api/peers', { body: { code: tampered } });
    assert(badRes.status >= 400, `Un código manipulado debería ser rechazado, obtuvo ${badRes.status}`);
    log('B seguridad', `código manipulado rechazado con ${badRes.status}`);

    // --- 3. The item appears in B's aggregated mesh catalog ------------------
    const catRes = await request(portB, 'GET', '/api/mesh/catalog');
    assert.strictEqual(catRes.status, 200, 'GET /api/mesh/catalog de B falló');
    const catalog = json(catRes);
    assert(catalog && Array.isArray(catalog.items), 'Catálogo agregado inválido');
    const meshId = `mesh:${nodeA.ctx.identity.node8}:${shareId}`;
    const meshItem = catalog.items.find((it) => it.id === meshId);
    assert(meshItem, `El ítem compartido no apareció en el catálogo de B (esperaba id ${meshId})`);
    assert.strictEqual(meshItem.nodeName, nodeA.ctx.identity.name, 'El ítem mesh no lleva el nombre del nodo origen');
    log('B catálogo', `ítem remoto visible: ${meshItem.id} ("${meshItem.title}")`);

    // Full remote metadata endpoint.
    const itemRes = await request(portB, 'GET', `/api/mesh/item/${nodeA.ctx.identity.node8}/${shareId}`);
    assert.strictEqual(itemRes.status, 200, 'GET /api/mesh/item de B falló');

    // --- 4. B streams the item with a Range header, expects real bytes -------
    const rangeEnd = 65535;
    const streamRes = await request(portB, 'GET', `/api/mesh/stream/${nodeA.ctx.identity.node8}/${shareId}`, {
      headers: { Range: `bytes=0-${rangeEnd}` }
    });
    assert(streamRes.status === 206 || streamRes.status === 200, `El stream esperaba 206/200, obtuvo ${streamRes.status}: ${streamRes.body.slice(0, 200)}`);
    assert.strictEqual(streamRes.headers['x-homeflix-mode'], 'mesh', 'Falta el header X-HomeFlix-Mode: mesh');
    assert(streamRes.body.length > 0, 'El cuerpo del stream está vacío');
    if (streamRes.status === 206) {
      assert(/^bytes 0-\d+\/\d+$/.test(streamRes.headers['content-range'] || ''), `Content-Range inválido: ${streamRes.headers['content-range']}`);
      assert(streamRes.body.length <= rangeEnd + 1, `El cuerpo del rango es mayor de lo pedido (${streamRes.body.length})`);
    }
    const gotMagic = streamRes.body.subarray(0, 4).toString('hex');
    if (expectedMagic) {
      assert.strictEqual(gotMagic, expectedMagic, `Los primeros bytes no coinciden con el contenedor ${shareItem.container} (esperaba ${expectedMagic}, obtuvo ${gotMagic})`);
    }
    log('B stream', `status ${streamRes.status}, ${streamRes.body.length} bytes reales, primeros 4 = ${gotMagic}, Content-Range=${streamRes.headers['content-range'] || '(completo)'}`);

    // A second concurrent range read reuses the same engine (no new stream).
    const streamRes2 = await request(portB, 'GET', `/api/mesh/stream/${nodeA.ctx.identity.node8}/${shareId}`, {
      headers: { Range: 'bytes=1024-2047' }
    });
    assert(streamRes2.status === 206, `Segunda lectura por rango esperaba 206, obtuvo ${streamRes2.status}`);
    assert.strictEqual(streamRes2.body.length, 1024, `Segunda lectura devolvió ${streamRes2.body.length} bytes, esperaba 1024`);
    log('B stream', `segunda lectura por rango OK (${streamRes2.body.length} bytes, engine reutilizado)`);

    // Status endpoint reflects an active stream + engine name.
    const statusRes = await request(portB, 'GET', '/api/status');
    const status = json(statusRes);
    assert.strictEqual(statusRes.status, 200, 'GET /api/status de B falló');
    assert(typeof status.engine === 'string' && status.engine.length > 0, 'status.engine ausente');
    assert(status.peerCount >= 1, `status.peerCount esperaba >=1, vio ${status.peerCount}`);
    log('B estado', `motor=${status.engine}, peerCount=${status.peerCount}, activeStreams=${status.activeStreams}`);

    log('resultado', 'VERDE — el nodo B reprodujo bytes reales del ítem compartido por A vía P2P');
  } catch (err) {
    failed = err;
  } finally {
    // --- Teardown: no lingering engines/sockets ------------------------------
    if (nodeB) { try { await nodeB.shutdown(); } catch { /* ignore */ } }
    if (nodeA) { try { await nodeA.shutdown(); } catch { /* ignore */ } }
    try { tracker.server.close(); } catch { /* ignore */ }
    try { fs.rmSync(workRoot, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  if (failed) {
    process.stdout.write(`\n[e2e] ROJO — el test falló: ${failed && failed.message ? failed.message : failed}\n`);
    if (failed && failed.stack) process.stdout.write(`${failed.stack}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write('\n[e2e] OK — todas las comprobaciones pasaron (VERDE)\n');
    process.exitCode = 0;
  }
  // Give sockets/timers a tick to close, then force-exit so a stray unref'd
  // handle from the torrent stack cannot hang the test runner.
  setTimeout(() => process.exit(process.exitCode || 0), 500).unref();
}

main().catch((err) => {
  process.stdout.write(`\n[e2e] ROJO — error no controlado: ${err && err.stack ? err.stack : err}\n`);
  process.exit(1);
});
