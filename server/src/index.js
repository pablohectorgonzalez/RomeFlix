'use strict';

// HomeFlix server entrypoint: loads configuration, prepares the data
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
const streaming = require('./streaming');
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

  const library = new Library(path.join(config.dataDir, 'library.json'));
  library.load();

  const profiles = new ProfileStore(config.dataDir);
  profiles.load();

  const scanner = new Scanner({
    config,
    library,
    onItemsRemoved: (ids) => ids.forEach((id) => profiles.removeItemEverywhere(id))
  });

  // Resolve the h264 encoder once at startup and cache the result.
  streaming.detectEncoder(config.transcode.encoder).then((encoder) => {
    console.log(`[streaming] Codificador de video: ${encoder}`);
  });

  const app = express();
  app.disable('x-powered-by');

  app.use('/api', createApiRouter({ config, library, profiles, scanner, version: pkg.version }));

  // Static SPA. express.static resolves paths safely (no traversal).
  const webDir = path.resolve(__dirname, '..', '..', 'web');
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
      console.error(`[server] El puerto ${config.port} ya está en uso. Define HOMEFLIX_PORT para usar otro puerto.`);
    } else if (err.code === 'EACCES') {
      console.error(`[server] Sin permisos para usar el puerto ${config.port}. En desarrollo usa HOMEFLIX_PORT=8080.`);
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
    streaming.killAllProcesses();
    thumbnails.killAllProcesses();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();
