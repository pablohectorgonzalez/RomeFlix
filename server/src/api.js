'use strict';

// REST API under /api/*. Every error response is JSON: { "error": "mensaje" }.
// Item ids are always resolved through the in-memory library index — client
// supplied paths are never touched.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const express = require('express');
const { HttpError } = require('./profiles');
const { slugify, normalizeText } = require('./scanner');
const streaming = require('./streaming');
const hls = require('./hls');
const thumbnails = require('./thumbnails');
const { MeshClient, MESH_ID_RE, parseMeshId } = require('./mesh');

const ID_RE = /^[a-f0-9]{12}$/;
const SLUG_RE = /^[a-z0-9-]+$/;
const RECENT_LIMIT = 20;
const SEARCH_LIMIT = 100;

const ES_COLLATOR = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

function createApiRouter({ config, library, profiles, scanner, version, enricher, metaState }) {
  const router = express.Router();
  router.use(express.json({ limit: '1mb' }));

  // HTTP client / reverse proxy for the RomeFlix Mesh companion. A single
  // instance lives for the router's lifetime so its catalog cache is shared.
  const mesh = new MeshClient(config);

  // Wrap async handlers so rejections reach the error middleware.
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  function getItemOr404(rawId) {
    const id = String(rawId || '');
    if (!ID_RE.test(id)) throw new HttpError(400, 'Identificador inválido');
    const item = library.getItem(id);
    if (!item) throw new HttpError(404, 'Elemento no encontrado');
    return item;
  }

  /**
   * Resuelve un id para ARTE (miniatura/póster/fondo). Además de un id normal
   * acepta el id sintético de una serie (`show:<slug>`), que no existe como
   * elemento: devuelve entonces un episodio representativo —el primero por
   * temporada/episodio— para que la tarjeta de la serie tenga imagen en vez de
   * quedar vacía. Las series solo tienen arte propia cuando los metadatos la
   * descargan; esto cubre el resto.
   */
  function getArtItemOr404(rawId) {
    const id = String(rawId || '');
    if (!id.startsWith('show:')) return getItemOr404(id);
    const slug = id.slice('show:'.length);
    const group = groupShows(library.onlineItems()).get(slug);
    if (!group || !group.episodes.length) throw new HttpError(404, 'Serie no encontrada');
    const ordered = [...group.episodes].sort((a, b) =>
      (a.season || 0) - (b.season || 0) || (a.episode || 0) - (b.episode || 0));
    return ordered[0];
  }

  function toSummary(item, progressEntry) {
    const summary = {
      id: item.id,
      type: item.type,
      title: item.title,
      year: item.year ?? null,
      duration: item.duration ?? null,
      category: item.category
    };
    if (item.show) {
      summary.show = item.show;
      summary.season = item.season ?? null;
      summary.episode = item.episode ?? null;
    }
    // Additive TMDB projection: only surface enrichment for a confirmed match,
    // and never assume the shape of a meta that may be absent or partial.
    if (item.meta && item.meta.status === 'ok') {
      const meta = item.meta;
      summary.metaTitle = meta.title || item.title;
      summary.metaYear = meta.year ?? null;
      summary.tmdbRating = meta.tmdbRating ?? null;
      summary.metaSource = meta.source || 'tmdb';
      summary.genres = Array.isArray(meta.genres) ? meta.genres.slice(0, 2) : [];
      summary.hasArt = !!meta.poster;
    }
    if (progressEntry) {
      summary.progress = { position: progressEntry.position, duration: progressEntry.duration };
    }
    return summary;
  }

  // ItemSummary for a remote (mesh) catalog entry. Same shape as toSummary
  // plus the extra `nodeName` (and `node8`) that identify the origin node. An
  // optional progress entry attaches the same `progress` field local summaries
  // carry, so remote items render a resume bar in the "Seguir viendo" row.
  function meshSummary(entry, progressEntry) {
    const summary = {
      id: entry.id,
      type: entry.type,
      title: entry.title,
      year: entry.year ?? null,
      duration: entry.duration ?? null,
      category: 'mesh',
      node8: entry.node8,
      nodeName: entry.nodeName,
      hasThumb: !!entry.hasThumb
    };
    if (entry.show) {
      summary.show = entry.show;
      summary.season = entry.season ?? null;
      summary.episode = entry.episode ?? null;
    }
    if (progressEntry) {
      summary.progress = { position: progressEntry.position, duration: progressEntry.duration };
    }
    return summary;
  }

  /* ---------------- status & scan ---------------- */

  async function listDrives() {
    const drives = [];
    const seen = new Set();
    for (const root of config.mediaRoots) {
      let entries;
      try {
        entries = await fsp.readdir(root, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        const drivePath = path.join(root, entry.name);
        if (seen.has(drivePath)) continue;
        seen.add(drivePath);
        const drive = { path: drivePath, label: entry.name, totalBytes: 0, freeBytes: 0 };
        if (typeof fsp.statfs === 'function') {
          try {
            const stats = await fsp.statfs(drivePath);
            drive.totalBytes = stats.bsize * stats.blocks;
            drive.freeBytes = stats.bsize * stats.bavail;
          } catch { /* unreadable mount: report zeros */ }
        }
        drives.push(drive);
      }
    }
    return drives;
  }

  /**
   * Telemetría de diagnóstico del cliente web. Los navegadores de televisor no
   * tienen consola ni depurador accesible: la página envía aquí su User-Agent,
   * qué soporta el motor y cualquier error de JavaScript, usando una <img> (el
   * único transporte que existe en TODOS los motores). Responde un PNG de 1x1.
   */
  router.get('/clientlog', (req, res) => {
    const msg = String(req.query.m || '').slice(0, 900);
    const ua = String(req.headers['user-agent'] || '').slice(0, 300);
    console.log(`[web] ${req.ip || ''} ${msg} | UA: ${ua}`);
    res.set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store' });
    res.end(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'));
  });

  router.get('/status', wrap(async (req, res) => {
    res.json({
      name: config.serverName,
      version,
      mode: 'normal',
      scanning: scanner.scanning,
      drives: await listDrives(),
      itemCount: library.onlineItems().length,
      metadata: {
        enabled: !!(enricher && enricher.isEnabled()),
        provider: config.metadata && config.metadata.provider,
        hasKey: !!(config.metadata && config.metadata.tmdbApiKey),
        state: metaState ? metaState.get() : null
      }
    });
  }));

  router.post('/scan', (req, res) => {
    const started = scanner.requestScan();
    res.status(202).json({ started });
  });

  /* ---------------- library rows ---------------- */

  function groupShows(items) {
    const bySlug = new Map();
    for (const item of items) {
      if (item.type !== 'episode' || !item.show) continue;
      const slug = slugify(item.show);
      if (!bySlug.has(slug)) bySlug.set(slug, { slug, title: item.show, episodes: [] });
      bySlug.get(slug).episodes.push(item);
    }
    return bySlug;
  }

  // Assemble a series-level meta from the enriched episodes of a show. Episode
  // metas carry series-level fields (title/genres/seriesTmdbId) alongside the
  // per-episode ones, so we pick a representative confirmed match and note which
  // episode ids actually hold downloaded poster/backdrop art (art is keyed per
  // item id). Returns null when nothing in the show has an 'ok' match, so the
  // response simply omits meta and everything behaves exactly as before.
  function seriesMeta(episodes) {
    let best = null;
    let posterItemId = null;
    let backdropItemId = null;
    for (const ep of episodes) {
      const meta = ep.meta;
      if (!meta || meta.status !== 'ok') continue;
      if (!best || (!best.seriesTmdbId && meta.seriesTmdbId)) best = meta;
      if (!posterItemId && meta.poster) posterItemId = ep.id;
      if (!backdropItemId && meta.backdrop) backdropItemId = ep.id;
    }
    if (!best) return null;
    return {
      source: best.source || 'tmdb',
      status: 'ok',
      seriesTmdbId: best.seriesTmdbId || best.tmdbId || null,
      tmdbId: best.seriesTmdbId || best.tmdbId || null,
      imdbId: best.imdbId || null,
      title: best.title || '',
      year: best.year ?? null,
      overview: best.overview || '',
      genres: Array.isArray(best.genres) ? best.genres : [],
      tmdbRating: best.tmdbRating ?? null,
      poster: !!posterItemId,
      backdrop: !!backdropItemId,
      posterItemId,
      backdropItemId
    };
  }

  router.get('/library', wrap(async (req, res) => {
    const items = library.onlineItems();
    const rows = [];

    const profileId = typeof req.query.profile === 'string' ? req.query.profile : '';
    const progressMap = profileId && profiles.get(profileId) ? profiles.getProgress(profileId) : {};
    const summarize = (item) => toSummary(item, progressMap[item.id]);

    // Remote (mesh) catalog, fetched once and reused for both resolving remote
    // entries in "Seguir viendo" and building the "Compartido en la red" row.
    // getCatalog degrades to [] internally, so a down/slow mesh just yields no
    // remote items and never breaks /api/library.
    let meshEntries = [];
    if (mesh.enabled) {
      try {
        meshEntries = (await mesh.getCatalog())
          .filter((entry) => entry && typeof entry.id === 'string' && MESH_ID_RE.test(entry.id));
      } catch (err) {
        console.warn(`[mesh] No se pudo obtener el catálogo de la malla: ${err.message}`);
        meshEntries = [];
      }
    }
    const meshById = new Map(meshEntries.map((entry) => [entry.id, entry]));

    // Seguir viendo: items with saved progress, most recently watched first.
    // Local ids resolve through the library index; remote (mesh) ids resolve
    // through the mesh catalog. Entries that no longer resolve (offline disk,
    // unsubscribed peer, mesh down) are simply dropped.
    const continueItems = Object.entries(progressMap)
      .map(([itemId, entry]) => {
        if (MESH_ID_RE.test(itemId)) {
          const remote = meshById.get(itemId);
          return remote ? { summary: meshSummary(remote, entry), entry } : null;
        }
        const item = library.getItem(itemId);
        return item && !item.offline ? { summary: summarize(item), entry } : null;
      })
      .filter(Boolean)
      .sort((a, b) => String(b.entry.updatedAt || '').localeCompare(String(a.entry.updatedAt || '')))
      .map(({ summary }) => summary);
    if (continueItems.length) rows.push({ key: 'continue', title: 'Seguir viendo', items: continueItems });

    // Añadido recientemente.
    const recent = [...items]
      .sort((a, b) => String(b.addedAt || '').localeCompare(String(a.addedAt || '')))
      .slice(0, RECENT_LIMIT)
      .map(summarize);
    if (recent.length) rows.push({ key: 'recent', title: 'Añadido recientemente', items: recent });

    // Películas.
    const movies = items.filter((i) => i.type === 'movie')
      .sort((a, b) => ES_COLLATOR.compare(a.title, b.title))
      .map(summarize);
    if (movies.length) rows.push({ key: 'movies', title: 'Películas', items: movies });

    // Series: one card per show.
    const showCards = [...groupShows(items).values()]
      .map((group) => ({
        id: `show:${group.slug}`,
        type: 'show',
        title: group.title,
        itemCount: group.episodes.length,
        meta: seriesMeta(group.episodes) || undefined
      }))
      .sort((a, b) => ES_COLLATOR.compare(a.title, b.title));
    if (showCards.length) rows.push({ key: 'shows', title: 'Series', items: showCards });

    // Videos familiares.
    const home = items.filter((i) => i.category === 'home')
      .sort((a, b) => ES_COLLATOR.compare(a.title, b.title))
      .map(summarize);
    if (home.length) rows.push({ key: 'home', title: 'Videos familiares', items: home });

    // Extra collections: any category beyond the canonical three.
    const collections = new Map();
    for (const item of items) {
      if (['movies', 'shows', 'home'].includes(item.category)) continue;
      if (!collections.has(item.category)) collections.set(item.category, []);
      collections.get(item.category).push(item);
    }
    for (const name of [...collections.keys()].sort((a, b) => ES_COLLATOR.compare(a, b))) {
      rows.push({
        key: `col-${slugify(name)}`,
        title: name,
        items: collections.get(name)
          .sort((a, b) => ES_COLLATOR.compare(a.title, b.title))
          .map(summarize)
      });
    }

    // Compartido en la red: appended last, reusing the catalog fetched above.
    // Only rendered when the mesh is enabled and Share actually returned items.
    if (meshEntries.length) {
      rows.push({
        key: 'mesh',
        title: 'Compartido en la red',
        items: meshEntries.map((entry) => meshSummary(entry, progressMap[entry.id]))
      });
    }

    res.json({ rows });
  }));

  /* ---------------- items, shows, search ---------------- */

  router.get('/items/:id', wrap(async (req, res) => {
    const rawId = String(req.params.id || '');
    if (MESH_ID_RE.test(rawId)) {
      const { node8, shareId } = parseMeshId(rawId);
      const meta = await mesh.getItem(node8, shareId);
      if (!meta) throw new HttpError(404, 'Elemento de la red no encontrado');
      const profileId = typeof req.query.profile === 'string' ? req.query.profile : '';
      if (profileId && profiles.get(profileId)) {
        const entry = profiles.getProgress(profileId)[rawId];
        if (entry) meta.resumePosition = entry.position;
      }
      return res.json(meta);
    }
    const item = getItemOr404(rawId);
    const response = { ...item };
    const profileId = typeof req.query.profile === 'string' ? req.query.profile : '';
    if (profileId && profiles.get(profileId)) {
      const entry = profiles.getProgress(profileId)[item.id];
      if (entry) response.resumePosition = entry.position;
    }
    res.json(response);
  }));

  router.get('/shows/:slug', (req, res) => {
    const slug = String(req.params.slug || '');
    if (!SLUG_RE.test(slug)) throw new HttpError(400, 'Identificador de serie inválido');
    const group = groupShows(library.onlineItems()).get(slug);
    if (!group) throw new HttpError(404, 'Serie no encontrada');

    const bySeason = new Map();
    for (const episode of group.episodes) {
      const season = Number.isFinite(episode.season) ? episode.season : 1;
      if (!bySeason.has(season)) bySeason.set(season, []);
      bySeason.get(season).push(episode);
    }
    const seasons = [...bySeason.keys()].sort((a, b) => a - b).map((season) => {
      const episodes = bySeason.get(season).sort((a, b) => {
        const ea = Number.isFinite(a.episode) ? a.episode : Number.MAX_SAFE_INTEGER;
        const eb = Number.isFinite(b.episode) ? b.episode : Number.MAX_SAFE_INTEGER;
        return ea - eb || ES_COLLATOR.compare(a.title, b.title);
      });
      // Named-season label (e.g. "1st Stage") taken from the first episode that
      // carries one; absent for classic Season-N libraries (UI falls back).
      const named = episodes.find((e) => e.seasonName);
      return { season, ...(named ? { seasonName: named.seasonName } : {}), episodes };
    });
    const meta = seriesMeta(group.episodes);
    res.json({ title: group.title, seasons, ...(meta ? { meta } : {}) });
  });

  router.get('/search', (req, res) => {
    const query = normalizeText(String(req.query.q || '').trim());
    if (!query) return res.json({ items: [] });
    const matched = library.onlineItems()
      .filter((item) => normalizeText(item.title).includes(query) ||
        (item.show && normalizeText(item.show).includes(query)));
    // Collapse episode matches into one card per show (with series-level meta so
    // the card can show a poster/rating); everything else passes through as-is.
    const showCards = [...groupShows(matched).values()].map((g) => ({
      id: `show:${g.slug}`,
      type: 'show',
      title: g.title,
      itemCount: g.episodes.length,
      meta: seriesMeta(g.episodes) || undefined
    }));
    const others = matched
      .filter((i) => i.type !== 'episode' || !i.show)
      .map((i) => toSummary(i));
    const items = [...showCards, ...others]
      .sort((a, b) => ES_COLLATOR.compare(a.title, b.title))
      .slice(0, SEARCH_LIMIT);
    res.json({ items });
  });

  /* ---------------- media: stream, thumb, poster ---------------- */

  router.get('/stream/:id', wrap(async (req, res) => {
    const rawId = String(req.params.id || '');
    if (MESH_ID_RE.test(rawId)) {
      const { node8, shareId } = parseMeshId(rawId);
      return mesh.proxyStream(req, res, node8, shareId);
    }
    const item = getItemOr404(rawId);
    await streaming.handleStream(req, res, item, config);
  }));

  /* HLS adaptativo (ABR): el cliente elige la calidad según el ancho de banda. */
  router.get('/hls/:id/master.m3u8', wrap(async (req, res) => {
    await hls.handleMaster(req, res, getItemOr404(String(req.params.id || '')));
  }));

  // Subtítulos (WebVTT). Antes que la ruta de calidad: "subs" no es una altura.
  router.get('/hls/:id/subs/:idx/index.m3u8', wrap(async (req, res) => {
    const item = getItemOr404(String(req.params.id || ''));
    const idx = parseInt(req.params.idx, 10);
    if (!Number.isInteger(idx) || idx < 0) throw new HttpError(400, 'Pista de subtítulos inválida');
    hls.handleSubPlaylist(req, res, item, idx);
  }));

  router.get('/hls/:id/subs/:idx/:seg.vtt', wrap(async (req, res) => {
    const item = getItemOr404(String(req.params.id || ''));
    const idx = parseInt(req.params.idx, 10);
    if (!Number.isInteger(idx) || idx < 0) throw new HttpError(400, 'Pista de subtítulos inválida');
    hls.handleSubSegment(req, res, item, idx);
  }));

  // Pistas de audio como renditions (permiten cambiar de idioma en HLS).
  router.get('/hls/:id/audio/:idx/index.m3u8', wrap(async (req, res) => {
    const item = getItemOr404(String(req.params.id || ''));
    const idx = parseInt(req.params.idx, 10);
    if (!Number.isInteger(idx) || idx < 0) throw new HttpError(400, 'Pista de audio inválida');
    hls.handleAudioPlaylist(req, res, item, idx);
  }));

  router.get('/hls/:id/audio/:idx/:seg.ts', wrap(async (req, res) => {
    const item = getItemOr404(String(req.params.id || ''));
    const idx = parseInt(req.params.idx, 10);
    const seg = parseInt(req.params.seg, 10);
    if (!Number.isInteger(idx) || idx < 0) throw new HttpError(400, 'Pista de audio inválida');
    if (!Number.isInteger(seg) || seg < 0) throw new HttpError(400, 'Segmento inválido');
    await hls.handleAudioSegment(req, res, item, idx, seg);
  }));

  router.get('/hls/:id/:h/index.m3u8', wrap(async (req, res) => {
    const item = getItemOr404(String(req.params.id || ''));
    hls.handlePlaylist(req, res, item, parseInt(req.params.h, 10) || 0);
  }));

  router.get('/hls/:id/:h/:seg.ts', wrap(async (req, res) => {
    const item = getItemOr404(String(req.params.id || ''));
    const height = parseInt(req.params.h, 10) || 0;
    const seg = parseInt(req.params.seg, 10);
    if (!Number.isInteger(seg) || seg < 0) return res.status(400).json({ error: 'Segmento inválido' });
    await hls.handleSegment(req, res, item, config, height, seg);
  }));

  router.get('/thumb/:id.jpg', wrap(async (req, res) => {
    const rawId = String(req.params.id || '');
    if (MESH_ID_RE.test(rawId)) {
      const { node8, shareId } = parseMeshId(rawId);
      return mesh.proxyThumb(req, res, node8, shareId);
    }
    const item = getArtItemOr404(rawId);
    let file;
    try {
      file = await thumbnails.ensureThumb(item, config.dataDir);
    } catch (err) {
      console.warn(`[thumbnails] No se pudo generar la miniatura de ${item.path}: ${err.message}`);
      throw new HttpError(404, 'No se pudo generar la miniatura');
    }
    res.set('Cache-Control', 'public, max-age=86400');
    res.sendFile(file);
  }));

  router.get('/poster/:id.jpg', wrap(async (req, res) => {
    const rawId = String(req.params.id || '');
    if (MESH_ID_RE.test(rawId)) {
      // Remote items have no local poster; reuse the catalog thumbnail.
      const { node8, shareId } = parseMeshId(rawId);
      return mesh.proxyThumb(req, res, node8, shareId);
    }
    const item = getArtItemOr404(rawId);
    // Precedence: a user-provided poster.jpg/folder.jpg next to the media wins;
    // then the cached TMDB poster under dataDir (available even when the drive
    // is offline); otherwise fall back to the generated frame thumbnail.
    const poster = item.offline ? null : await thumbnails.findPoster(item);
    if (poster) {
      res.set('Cache-Control', 'public, max-age=86400');
      return res.sendFile(poster);
    }
    const cached = thumbnails.posterFilePath(config.dataDir, item.id);
    if (thumbnails.artExists(cached)) {
      res.set('Cache-Control', 'public, max-age=86400');
      return res.sendFile(cached);
    }
    return res.redirect(302, `/api/thumb/${item.id}.jpg`);
  }));

  router.get('/backdrop/:id.jpg', wrap(async (req, res) => {
    const rawId = String(req.params.id || '');
    if (MESH_ID_RE.test(rawId)) {
      // Remote items have no local backdrop; reuse the catalog thumbnail.
      const { node8, shareId } = parseMeshId(rawId);
      return mesh.proxyThumb(req, res, node8, shareId);
    }
    const item = getArtItemOr404(rawId);
    // Precedence: cached TMDB backdrop -> cached TMDB poster -> frame thumbnail.
    const backdrop = thumbnails.backdropFilePath(config.dataDir, item.id);
    if (thumbnails.artExists(backdrop)) {
      res.set('Cache-Control', 'public, max-age=86400');
      return res.sendFile(backdrop);
    }
    const poster = thumbnails.posterFilePath(config.dataDir, item.id);
    if (thumbnails.artExists(poster)) {
      res.set('Cache-Control', 'public, max-age=86400');
      return res.sendFile(poster);
    }
    return res.redirect(302, `/api/thumb/${item.id}.jpg`);
  }));

  /* ---------------- mesh management proxy ---------------- */

  // Same-origin gateway so the web can administer the mesh (identity, shares,
  // peers, status, catalog) through RomeFlix. Strict allowlist inside
  // MeshClient — never an open proxy.
  router.all('/mesh/*', wrap((req, res) => mesh.proxyManagement(req, res)));

  /* ---------------- profiles ---------------- */

  router.get('/profiles', (req, res) => {
    res.json({ profiles: profiles.list() });
  });

  router.post('/profiles', (req, res) => {
    const body = req.body || {};
    const profile = profiles.create(body.name, body.avatar);
    res.status(201).json(profile);
  });

  router.delete('/profiles/:id', (req, res) => {
    if (!profiles.remove(String(req.params.id || ''))) {
      throw new HttpError(404, 'Perfil no encontrado');
    }
    res.json({ ok: true });
  });

  /* ---------------- progress ---------------- */

  router.get('/progress', (req, res) => {
    const profileId = typeof req.query.profile === 'string' ? req.query.profile : '';
    if (!profileId) throw new HttpError(400, 'Falta el parámetro profile');
    res.json(profiles.getProgress(profileId));
  });

  router.post('/progress', (req, res) => {
    const body = req.body || {};
    const profileId = typeof body.profile === 'string' ? body.profile : '';
    const itemId = typeof body.item === 'string' ? body.item : '';
    if (!profileId) throw new HttpError(400, 'Falta el perfil');
    const isMesh = MESH_ID_RE.test(itemId);
    if (!isMesh && !ID_RE.test(itemId)) throw new HttpError(400, 'Identificador de elemento inválido');
    // Remote (mesh) items are not in the local library index; their existence is
    // vouched for by the trusted Share companion, so only the id shape is
    // checked. Persisting their progress lets mesh titles be resumed and show
    // up in "Seguir viendo" just like local ones.
    if (!isMesh && !library.getItem(itemId)) throw new HttpError(404, 'Elemento no encontrado');
    profiles.setProgress(profileId, itemId, Number(body.position), Number(body.duration));
    res.json({ ok: true });
  });

  /* ---------------- metadata / TMDB enrichment ---------------- */

  // The enricher/metaState are only constructed when the metadata feature is
  // wired up (index.js builds both together). Absent them, these routes 503 and
  // the rest of RomeFlix keeps working exactly as it does without the feature.
  function requireMetadata() {
    if (!enricher || !metaState) throw new HttpError(503, 'Metadatos no disponibles');
  }

  // Kick off a background enrichment pass: a single item when `id` is given,
  // otherwise the whole library. Fire-and-forget — always answers 202.
  router.post('/metadata/refresh', wrap(async (req, res) => {
    requireMetadata();
    const body = req.body || {};
    const force = !!body.force;
    const id = typeof body.id === 'string' ? body.id : '';
    if (id) {
      if (!ID_RE.test(id)) throw new HttpError(400, 'Identificador inválido');
      enricher.enrichOne(id, { force }).catch((err) => console.warn(`[enricher] ${err.message}`));
    } else {
      enricher.requestEnrich();
    }
    res.status(202).json({ started: true });
  }));

  // Manual match picker: up to 8 TMDB candidates for an item, optionally biased
  // by a free-text query (?q=). Degrades to an empty list when disabled/offline.
  router.get('/items/:id/matches', wrap(async (req, res) => {
    requireMetadata();
    const id = String(req.params.id || '');
    if (!ID_RE.test(id)) throw new HttpError(400, 'Identificador inválido');
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const candidates = await enricher.matches(id, q);
    res.json({ candidates });
  }));

  // Apply (or clear) a manual match for an item, writing meta + artwork.
  router.post('/items/:id/metadata', wrap(async (req, res) => {
    requireMetadata();
    const id = String(req.params.id || '');
    if (!ID_RE.test(id)) throw new HttpError(400, 'Identificador inválido');
    const body = req.body || {};
    if (body.clear) {
      await enricher.clearMatch(id);
      return res.json({ ok: true, meta: null });
    }
    const tmdbId = Number(body.tmdbId);
    const type = (body.type === 'tv' || body.type === 'movie') ? body.type : undefined;
    const lock = body.lock === undefined ? true : !!body.lock;
    const meta = await enricher.setMatch(id, { tmdbId, type, lock });
    res.json({ ok: !!meta, meta: meta || null });
  }));

  // Runtime enable/disable override for enrichment (persisted in metaState).
  router.post('/metadata/enabled', wrap(async (req, res) => {
    requireMetadata();
    const body = req.body || {};
    const enabled = !!body.enabled;
    await metaState.set({ enabledOverride: enabled });
    if (enabled) enricher.requestEnrich();
    res.json({ ok: true });
  }));

  /* ---------------- fallthrough & errors ---------------- */

  router.use((req, res) => {
    res.status(404).json({ error: 'Ruta de API no encontrada' });
  });

  // eslint-disable-next-line no-unused-vars
  router.use((err, req, res, next) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Cuerpo JSON inválido' });
    // Other body-parser client errors (entity.too.large → 413,
    // charset.unsupported, aborted body…) carry a 4xx status: honour it
    // instead of logging a spurious internal error with a stack trace.
    if (Number.isInteger(err.status) && err.status >= 400 && err.status < 500) {
      return res.status(err.status).json({ error: 'Cuerpo de la petición inválido o demasiado grande' });
    }
    console.error('[api] Error no controlado:', err);
    res.status(500).json({ error: 'Error interno del servidor' });
  });

  return router;
}

module.exports = { createApiRouter };
