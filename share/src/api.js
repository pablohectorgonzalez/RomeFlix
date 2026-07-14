'use strict';

// HTTP API for RomeFlix Mesh (port 8100). Built on Node's native http module to
// keep the mesh app dependency-light. All user-facing text is in Spanish.

const { pipeline } = require('stream');
const { Consumer } = require('./consumer');

const NODE8 = /^[a-f0-9]{8}$/;
const SHARE_ID = /^[a-f0-9]{40}$/;
const MAX_BODY_BYTES = 64 * 1024;
// Only these raster image types are ever served as a thumbnail. The declared
// MIME of a peer's data: URI is untrusted (a trusted-but-malicious node signs
// its own catalog and could ship data:image/svg+xml with an inline script), so
// anything outside this allowlist falls back to the placeholder.
const SAFE_THUMB_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

// Tiny gray 1x1 JPEG used as the thumbnail placeholder (self-contained).
const PLACEHOLDER_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof' +
  'Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAAB' +
  'AAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AfwD/2Q==',
  'base64'
);

const CONTAINER_MIME = {
  matroska: 'video/x-matroska',
  webm: 'video/webm',
  mp4: 'video/mp4',
  mov: 'video/mp4',
  quicktime: 'video/mp4',
  m4v: 'video/mp4',
  avi: 'video/x-msvideo',
  mpegts: 'video/mp2t',
  ts: 'video/mp2t',
  ogg: 'video/ogg'
};

function mimeFor(container, name) {
  if (typeof container === 'string' && CONTAINER_MIME[container.toLowerCase()]) {
    return CONTAINER_MIME[container.toLowerCase()];
  }
  if (typeof name === 'string') {
    const ext = name.split('.').pop().toLowerCase();
    if (CONTAINER_MIME[ext]) return CONTAINER_MIME[ext];
  }
  return 'application/octet-stream';
}

function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Cuerpo de la petición demasiado grande'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) { resolve({}); return; }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(Object.assign(new Error('JSON inválido'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function createHandler(ctx) {
  const { config, identity, seeder, peers, consumer } = ctx;

  // Route table: [method, RegExp with named-ish groups, handler].
  const routes = [
    ['GET', /^\/$/, handleRoot],
    ['GET', /^\/assets\/placeholder\.jpg$/, handlePlaceholder],
    ['GET', /^\/api\/status$/, handleStatus],
    ['GET', /^\/api\/identity$/, handleIdentityGet],
    ['POST', /^\/api\/identity$/, handleIdentityPost],
    ['GET', /^\/api\/shares$/, handleSharesGet],
    ['POST', /^\/api\/shares$/, handleSharesPost],
    ['POST', /^\/api\/shares\/bulk$/, handleSharesBulk],
    ['DELETE', /^\/api\/shares\/([^/]+)$/, handleSharesDelete],
    ['GET', /^\/api\/peers$/, handlePeersGet],
    ['POST', /^\/api\/peers$/, handlePeersPost],
    ['DELETE', /^\/api\/peers\/([^/]+)$/, handlePeersDelete],
    ['POST', /^\/api\/peers\/([^/]+)\/refresh$/, handlePeersRefresh],
    ['GET', /^\/api\/mesh\/catalog$/, handleMeshCatalog],
    ['GET', /^\/api\/mesh\/item\/([^/]+)\/([^/]+)$/, handleMeshItem],
    ['GET', /^\/api\/mesh\/stream\/([^/]+)\/([^/]+)$/, handleMeshStream],
    ['GET', /^\/api\/mesh\/thumb\/([^/]+)\/([^/]+)\.jpg$/, handleMeshThumb]
  ];

  function handleRoot(req, res) {
    sendJson(res, 200, {
      app: 'RomeFlix Mesh',
      nodeId: identity.id,
      node8: identity.node8,
      name: identity.name,
      engine: ctx.engineName
    });
  }

  function handlePlaceholder(req, res) {
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': PLACEHOLDER_JPEG.length });
    res.end(PLACEHOLDER_JPEG);
  }

  function handleStatus(req, res) {
    sendJson(res, 200, {
      nodeId: identity.id,
      node8: identity.node8,
      code: identity.code,
      name: identity.name,
      sharingCount: seeder.listShares().length,
      peerCount: peers.peerCount(),
      activeStreams: consumer.activeCount(),
      engine: ctx.engineName
    });
  }

  function handleIdentityGet(req, res) {
    const code = ctx.buildInviteCode();
    sendJson(res, 200, {
      id: identity.id,
      node8: identity.node8,
      code: identity.code,
      name: identity.name,
      inviteCode: code,
      link: ctx.inviteLink(code)
    });
  }

  async function handleIdentityPost(req, res) {
    const body = await readJsonBody(req);
    if (typeof body.name !== 'string' || !body.name.trim()) {
      return sendError(res, 400, 'Debes indicar un nombre para el nodo');
    }
    await ctx.renameNode(body.name);
    const code = ctx.buildInviteCode();
    return sendJson(res, 200, {
      id: identity.id,
      node8: identity.node8,
      code: identity.code,
      name: identity.name,
      inviteCode: code,
      link: ctx.inviteLink(code)
    });
  }

  function handleSharesGet(req, res) {
    sendJson(res, 200, ctx.sharesList());
  }

  async function handleSharesPost(req, res) {
    const body = await readJsonBody(req);
    if (typeof body.itemId !== 'string' || !body.itemId) {
      return sendError(res, 400, 'Debes indicar el ítem a compartir (itemId)');
    }
    try {
      const summary = await ctx.shareItem(body.itemId);
      return sendJson(res, 202, summary);
    } catch (err) {
      return sendError(res, err.status || 500, err.message || 'No se pudo compartir el ítem');
    }
  }

  async function handleSharesBulk(req, res) {
    const body = await readJsonBody(req);
    if (typeof body.category !== 'string' || !body.category) {
      return sendError(res, 400, 'Debes indicar la categoría a compartir');
    }
    try {
      const result = await ctx.shareCategory(body.category);
      return sendJson(res, 202, result);
    } catch (err) {
      return sendError(res, err.status || 500, err.message || 'No se pudo compartir la categoría');
    }
  }

  async function handleSharesDelete(req, res, params) {
    const shareId = params[0];
    if (!SHARE_ID.test(shareId)) return sendError(res, 400, 'Identificador de compartición inválido');
    const removed = await ctx.unshareItem(shareId);
    if (!removed) return sendError(res, 404, 'No se está compartiendo ese ítem');
    return sendJson(res, 200, { ok: true });
  }

  function handlePeersGet(req, res) {
    sendJson(res, 200, peers.listPeers());
  }

  async function handlePeersPost(req, res) {
    const body = await readJsonBody(req);
    if (typeof body.code !== 'string' || !body.code) {
      return sendError(res, 400, 'Debes pegar un código de invitación');
    }
    try {
      const summary = await peers.addPeer(body.code);
      return sendJson(res, 201, summary);
    } catch (err) {
      return sendError(res, err.status || 500, err.message || 'No se pudo añadir el nodo');
    }
  }

  function handlePeersDelete(req, res, params) {
    const node8 = params[0];
    if (!NODE8.test(node8)) return sendError(res, 400, 'Identificador de nodo inválido');
    const removed = peers.removePeer(node8);
    if (!removed) return sendError(res, 404, 'Nodo no encontrado');
    return sendJson(res, 200, { ok: true });
  }

  async function handlePeersRefresh(req, res, params) {
    const node8 = params[0];
    if (!NODE8.test(node8)) return sendError(res, 400, 'Identificador de nodo inválido');
    try {
      const summary = await peers.refreshPeer(node8);
      return sendJson(res, 200, summary);
    } catch (err) {
      return sendError(res, err.status || 500, err.message || 'No se pudo refrescar el nodo');
    }
  }

  function handleMeshCatalog(req, res) {
    sendJson(res, 200, { items: peers.aggregatedItems() });
  }

  function handleMeshItem(req, res, params) {
    const [node8, shareId] = params;
    if (!NODE8.test(node8) || !SHARE_ID.test(shareId)) {
      return sendError(res, 400, 'Identificador de ítem inválido');
    }
    const item = peers.getRemoteItem(node8, shareId);
    if (!item) return sendError(res, 404, 'Ítem remoto no encontrado');
    return sendJson(res, 200, item);
  }

  async function handleMeshStream(req, res, params) {
    const [node8, shareId] = params;
    if (!Consumer.validate(node8, shareId)) {
      return sendError(res, 400, 'Identificador de ítem inválido');
    }
    const target = peers.getStreamTarget(node8, shareId);
    if (!target) return sendError(res, 404, 'Ítem remoto no encontrado');

    let result;
    try {
      result = await consumer.openRange(node8, shareId, target.magnet, req.headers.range || null);
    } catch (err) {
      if (err.code === 'RANGE_NOT_SATISFIABLE') {
        res.writeHead(416, { 'Content-Range': `bytes */${err.total}`, 'X-RomeFlix-Mode': 'mesh' });
        return res.end();
      }
      if (res.headersSent) { try { res.end(); } catch { /* ignore */ } return undefined; }
      return sendError(res, err.status || 502, err.message || 'No se pudo iniciar la transmisión');
    }

    const contentType = mimeFor(target.container, result.name);
    const headers = {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Content-Length': result.length,
      'X-RomeFlix-Mode': 'mesh',
      'Cache-Control': 'no-store'
    };
    if (result.partial) {
      headers['Content-Range'] = `bytes ${result.start}-${result.end}/${result.total}`;
      res.writeHead(206, headers);
    } else {
      res.writeHead(200, headers);
    }

    // Use pipeline (not a raw .pipe) so the response is always terminated:
    // torrent-stream's FileStream signals a mid-read failure by emitting only
    // 'close' (never 'error', and never 'end'), which a bare .pipe would leave
    // hanging open forever. pipeline treats that premature close as an error and
    // destroys the response, and it also tears down the read stream (releasing
    // the reader) when the client disconnects.
    pipeline(result.stream, res, () => { /* client aborts and source failures both land here */ });
    return undefined;
  }

  function handleMeshThumb(req, res, params) {
    const [node8, shareId] = params;
    if (!NODE8.test(node8) || !SHARE_ID.test(shareId)) {
      return sendError(res, 400, 'Identificador de ítem inválido');
    }
    const placeholder = () => {
      res.writeHead(302, { Location: '/assets/placeholder.jpg' });
      return res.end();
    };
    const thumb = peers.getThumb(node8, shareId);
    if (!thumb) return placeholder();
    const comma = thumb.indexOf(',');
    if (comma < 0) return placeholder();
    const meta = thumb.slice(5, comma); // between "data:" and the first comma
    const declaredType = meta.split(';')[0].trim().toLowerCase();
    // Never trust the peer-declared MIME. Only serve a known raster image type,
    // with a hard-set Content-Type from the allowlist plus nosniff, so the
    // RomeFlix same origin can never be coerced into executing a thumbnail as
    // active content (e.g. an SVG with an inline <script>).
    if (!SAFE_THUMB_TYPES.has(declaredType)) return placeholder();
    const isBase64 = /;base64/i.test(meta);
    let buf;
    try {
      buf = Buffer.from(thumb.slice(comma + 1), isBase64 ? 'base64' : 'utf8');
    } catch {
      return placeholder();
    }
    if (!buf.length) return placeholder();
    res.writeHead(200, {
      'Content-Type': declaredType,
      'Content-Length': buf.length,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    });
    return res.end(buf);
  }

  // Main request listener.
  return function handler(req, res) {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      return sendError(res, 400, 'URL inválida');
    }
    for (const [method, pattern, fn] of routes) {
      if (req.method !== method) continue;
      const match = pattern.exec(pathname);
      if (!match) continue;
      const params = match.slice(1).map((p) => {
        try { return decodeURIComponent(p); } catch { return p; }
      });
      Promise.resolve()
        .then(() => fn(req, res, params))
        .catch((err) => {
          if (res.headersSent) { try { res.end(); } catch { /* ignore */ } return; }
          sendError(res, err.status || 500, err.message || 'Error interno del servidor');
        });
      return undefined;
    }
    return sendError(res, 404, 'Recurso no encontrado');
  };
}

module.exports = { createHandler, mimeFor };
