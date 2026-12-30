'use strict';

// RomeFlix server entrypoint: loads configuration, prepares the data
// directory, restores the library index, starts the scanner and serves the
// web app plus the /api/* endpoints.

const fs = require('fs');
const path = require('path');
const express = require('express');
const { loadConfig } = require('./config');
const { Library } = require('./library');
const { ProfileStore } = require('./profiles');
const { Scanner } = require('./scanner');
const { createApiRouter } = require('./api');
const { createMediaSourceRouter } = require('./mediasource');
const { MetadataCache, MetaState, TmdbProvider, JikanProvider, AniListProvider } = require('./metadata');
const { Enricher } = require('./enricher');
const streaming = require('./streaming');
const hls = require('./hls');
const thumbnails = require('./thumbnails');
const pkg = require('../package.json');

function main() {
  const config = loadConfig();

  // Data directory (library, profiles, progress, thumbnails cache).
  for (const dir of [config.dataDir, path.join(config.dataDir, 'thumbs'), path.join(config.dataDir, 'cache')]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (err) {
      console.error(`[server] No se pudo crear el directorio de datos ${dir}: ${err.message}`);
      process.exit(1);
    }
  }
  // Art caches (TMDB metadata) are opt-in: their creation must NOT be a hard boot
  // precondition — a full/locked dataDir should still serve the existing library.
  for (const dir of [path.join(config.dataDir, 'posters'), path.join(config.dataDir, 'backdrops')]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (err) {
      console.warn(`[server] Aviso: no se pudo crear ${dir} (metadatos sin arte en caché): ${err.message}`);
    }
  }

  const library = new Library(path.join(config.dataDir, 'library.json'));
  library.load();

  const profiles = new ProfileStore(config.dataDir);
  profiles.load();

  // Metadata / TMDB enrichment (offline-first: no-op without a key or when disabled).
  const cache = new MetadataCache(path.join(config.dataDir, 'metadata.json'));
  const metaState = new MetaState(path.join(config.dataDir, 'metadata-state.json'));
  const providerOpts = {
    language: config.metadata.language,
    posterSize: config.metadata.posterSize,
    backdropSize: config.metadata.backdropSize,
    cache,
    cacheTtlDays: config.metadata.cacheTtlDays
  };
  let provider;
  if (config.metadata.provider === 'jikan') provider = new JikanProvider(providerOpts);
  else if (config.metadata.provider === 'anilist') provider = new AniListProvider(providerOpts);
  else provider = new TmdbProvider({ apiKey: config.metadata.tmdbApiKey, ...providerOpts });
  const enricher = new Enricher({
    library,
    cache,
    provider,
    state: metaState,
    config,
    dataDir: config.dataDir,
    streaming
  });

  const scanner = new Scanner({
    config,
    library,
    onItemsRemoved: (ids) => ids.forEach((id) => profiles.removeItemEverywhere(id)),
    enricher
  });

  // Resolve the h264 encoder once at startup and cache the result.
  streaming.detectEncoder(config.transcode.encoder).then((encoder) => {
    console.log(`[streaming] Codificador de video: ${encoder}`);
  });

  const app = express();
  app.disable('x-powered-by');

  app.use('/api', createMediaSourceRouter({ config, scanner }));
  app.use('/api', createApiRouter({ config, library, profiles, scanner, enricher, metaState, version: pkg.version }));

  // Static SPA. express.static resolves paths safely (no traversal).
  const webDir = path.resolve(__dirname, '..', '..', 'web');

  // Traza de acceso a la web y a sus scripts. Sirve para diagnosticar clientes
  // sin consola (navegadores de televisor): distingue "el equipo nunca llegó al
  // servidor" de "llegó, descargó el HTML y el JS no arrancó".
  app.use((req, res, next) => {
    if (req.method === 'GET' && /^\/($|index\.html|js\/)/.test(req.path)) {
      console.log(`[web] GET ${req.path} <- ${req.ip} | UA: ${String(req.headers['user-agent'] || '').slice(0, 200)}`);
    }
    next();
  });

  app.use(express.static(webDir));

  // Fallback: any other GET/HEAD returns index.html (hash-based SPA routes).
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api/')) return next();
    res.sendFile('index.html', { root: webDir }, (err) => {
      if (err) next();
    });
  });

  app.use((req, res) => {
    res.status(404).json({ error: 'Recurso no encontrado' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    console.error('[server] Error no controlado:', err);
    res.status(500).json({ error: 'Error interno del servidor' });
  });

  const server = app.listen(config.port, () => {
    console.log(`[server] ${config.serverName} v${pkg.version} escuchando en http://0.0.0.0:${config.port}`);
    console.log(`[server] Carpetas multimedia: ${config.mediaRoots.join(', ')}`);
    console.log(`[server] Datos en: ${config.dataDir}`);
    scanner.start();
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[server] El puerto ${config.port} ya está en uso. Define ROMEFLIX_PORT para usar otro puerto.`);
    } else if (err.code === 'EACCES') {
      console.error(`[server] Sin permisos para usar el puerto ${config.port}. En desarrollo usa ROMEFLIX_PORT=8080.`);
    } else {
      console.error(`[server] No se pudo iniciar el servidor: ${err.message}`);
    }
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] Señal ${signal} recibida; cerrando…`);
    scanner.stop();
    enricher.stop();
    streaming.killAllProcesses();
    hls.killAll();
    thumbnails.killAllProcesses();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();
