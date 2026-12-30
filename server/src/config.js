'use strict';

// Configuration loading: /etc/romeflix/config.json (or ROMEFLIX_CONFIG) merged
// over built-in defaults, then overridden by environment variables.

const fs = require('fs');
const path = require('path');
const { initMediaSource } = require('./mediasource');

const DEFAULTS = {
  port: 80,
  mediaRoots: ['/media/romeflix'],
  dataDir: '/var/lib/romeflix',
  serverName: 'RomeFlix',
  transcode: {
    maxHeight: 1080,
    videoBitrate: '4M',
    audioBitrate: '160k',
    encoder: 'auto'
  },
  // RomeFlix Mesh companion (share/). The server talks to it over HTTP only;
  // when disabled or unreachable the mesh simply does not appear.
  mesh: {
    enabled: true,
    url: 'http://127.0.0.1:8100'
  },
  // TMDB metadata enrichment (auto-organizer). Default OFF and offline-first:
  // with no key or no internet RomeFlix behaves exactly as without this block.
  metadata: {
    enabled: false,
    provider: 'tmdb',
    tmdbApiKey: '',
    language: 'es-ES',
    posterSize: 'w500',
    backdropSize: 'w780',
    cacheTtlDays: 30,
    nomatchTtlDays: 3,
    categories: ['movies', 'shows']
  }
};

/**
 * Normalise the mesh URL to a bare origin (no path, no trailing slash) so all
 * request targets are built from a trusted base — the server always appends
 * its own paths, never the client's. Invalid values fall back to the default.
 */
function normalizeMeshUrl(raw) {
  const value = String(raw == null ? DEFAULTS.mesh.url : raw).trim();
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('protocolo no soportado');
    }
    return parsed.origin;
  } catch {
    console.warn(`[config] URL de malla inválida (${value}); se usa ${DEFAULTS.mesh.url}`);
    return DEFAULTS.mesh.url;
  }
}

/** Interpret an env flag as boolean; "0/false/no/off" (any case) disable it. */
function envFlag(value) {
  const v = String(value).trim().toLowerCase();
  return !(v === '0' || v === 'false' || v === 'no' || v === 'off');
}

function loadConfig() {
  const configPath = process.env.ROMEFLIX_CONFIG || '/etc/romeflix/config.json';
  let fileConfig = {};
  try {
    fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    if (!fileConfig || typeof fileConfig !== 'object' || Array.isArray(fileConfig)) {
      throw new Error('el contenido no es un objeto JSON');
    }
  } catch (err) {
    fileConfig = {};
    if (err.code !== 'ENOENT') {
      console.warn(`[config] No se pudo leer ${configPath}: ${err.message} (se usan valores por defecto)`);
    }
  }

  const config = {
    ...DEFAULTS,
    ...fileConfig,
    transcode: { ...DEFAULTS.transcode, ...(fileConfig.transcode || {}) },
    mesh: { ...DEFAULTS.mesh, ...(fileConfig.mesh || {}) },
    metadata: { ...DEFAULTS.metadata, ...(fileConfig.metadata || {}) }
  };

  // Environment overrides (development on any Linux/Mac).
  if (process.env.ROMEFLIX_PORT) {
    const port = parseInt(process.env.ROMEFLIX_PORT, 10);
    if (Number.isInteger(port) && port > 0 && port < 65536) config.port = port;
  }
  if (process.env.ROMEFLIX_MEDIA) {
    const roots = process.env.ROMEFLIX_MEDIA.split(':').map((p) => p.trim()).filter(Boolean);
    if (roots.length) config.mediaRoots = roots.map((p) => path.resolve(p));
  }
  if (process.env.ROMEFLIX_DATA) {
    config.dataDir = path.resolve(process.env.ROMEFLIX_DATA);
  }
  if (process.env.ROMEFLIX_MESH_URL) {
    config.mesh.url = process.env.ROMEFLIX_MESH_URL;
  }
  if (process.env.ROMEFLIX_MESH_ENABLED !== undefined) {
    config.mesh.enabled = envFlag(process.env.ROMEFLIX_MESH_ENABLED);
  }
  if (process.env.ROMEFLIX_METADATA_ENABLED !== undefined) {
    config.metadata.enabled = envFlag(process.env.ROMEFLIX_METADATA_ENABLED);
  }
  if (process.env.ROMEFLIX_TMDB_KEY) {
    config.metadata.tmdbApiKey = process.env.ROMEFLIX_TMDB_KEY;
  }
  if (process.env.ROMEFLIX_METADATA_LANG) {
    config.metadata.language = process.env.ROMEFLIX_METADATA_LANG;
  }

  if (!Array.isArray(config.mediaRoots)) config.mediaRoots = DEFAULTS.mediaRoots;
  config.mediaRoots = config.mediaRoots.map((p) => path.resolve(String(p)));
  config.dataDir = path.resolve(String(config.dataDir));

  // Modo "carpeta organizada" (run-native.sh con ROMEFLIX_ORGANIZE=1): la 1ª carpeta
  // multimedia es una vista Movies/Shows de enlaces que organize-media.py construye a
  // partir de ROMEFLIX_SOURCE; el escáner la resincroniza antes de cada escaneo pedido.
  config.organize = null;
  if (process.env.ROMEFLIX_ORGANIZE !== undefined && envFlag(process.env.ROMEFLIX_ORGANIZE) &&
      process.env.ROMEFLIX_SOURCE) {
    config.organize = {
      source: path.resolve(process.env.ROMEFLIX_SOURCE),
      target: config.mediaRoots[0],
      script: path.resolve(__dirname, '..', '..', 'organize-media.py'),
    };
  }

  if (!config.mesh || typeof config.mesh !== 'object') config.mesh = { ...DEFAULTS.mesh };
  config.mesh.enabled = config.mesh.enabled !== false;
  config.mesh.url = normalizeMeshUrl(config.mesh.url);

  // Metadata: trim credentials, keep booleans strict, and degrade gracefully.
  // Enabling without a key is allowed (cache-only mode) — never throw here so
  // the server always boots exactly as it does without this feature.
  if (!config.metadata || typeof config.metadata !== 'object') {
    config.metadata = { ...DEFAULTS.metadata };
  }
  config.metadata.enabled = config.metadata.enabled === true;
  // Provider: 'tmdb' (default, needs a key) or 'jikan' (MyAnimeList, keyless).
  config.metadata.provider = ['tmdb', 'jikan', 'anilist'].includes(config.metadata.provider)
    ? config.metadata.provider
    : 'tmdb';
  config.metadata.tmdbApiKey = String(config.metadata.tmdbApiKey || '').trim();
  config.metadata.language = String(config.metadata.language || DEFAULTS.metadata.language).trim();
  if (!Array.isArray(config.metadata.categories)) {
    config.metadata.categories = [...DEFAULTS.metadata.categories];
  }
  // Only TMDB needs a key; Jikan is fully keyless, so never warn for it.
  if (config.metadata.enabled && config.metadata.provider === 'tmdb' && !config.metadata.tmdbApiKey) {
    console.warn('[config] metadata.enabled sin tmdbApiKey; funciona en modo solo caché (sin consultas a TMDB)');
  }

  // Carpeta de videos elegida desde la web (Ajustes), si la hay: gana sobre el entorno.
  initMediaSource(config);

  return config;
}

module.exports = { loadConfig, DEFAULTS };
