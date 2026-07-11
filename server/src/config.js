'use strict';

// Configuration loading: /etc/homeflix/config.json (or HOMEFLIX_CONFIG) merged
// over built-in defaults, then overridden by environment variables.

const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  port: 80,
  mediaRoots: ['/media/homeflix'],
  dataDir: '/var/lib/homeflix',
  serverName: 'HomeFlix',
  transcode: {
    maxHeight: 1080,
    videoBitrate: '4M',
    audioBitrate: '160k',
    encoder: 'auto'
  },
  // HomeFlix Mesh companion (share/). The server talks to it over HTTP only;
  // when disabled or unreachable the mesh simply does not appear.
  mesh: {
    enabled: true,
    url: 'http://127.0.0.1:8100'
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
  const configPath = process.env.HOMEFLIX_CONFIG || '/etc/homeflix/config.json';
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
    mesh: { ...DEFAULTS.mesh, ...(fileConfig.mesh || {}) }
  };

  // Environment overrides (development on any Linux/Mac).
  if (process.env.HOMEFLIX_PORT) {
    const port = parseInt(process.env.HOMEFLIX_PORT, 10);
    if (Number.isInteger(port) && port > 0 && port < 65536) config.port = port;
  }
  if (process.env.HOMEFLIX_MEDIA) {
    const roots = process.env.HOMEFLIX_MEDIA.split(':').map((p) => p.trim()).filter(Boolean);
    if (roots.length) config.mediaRoots = roots.map((p) => path.resolve(p));
  }
  if (process.env.HOMEFLIX_DATA) {
    config.dataDir = path.resolve(process.env.HOMEFLIX_DATA);
  }
  if (process.env.HOMEFLIX_MESH_URL) {
    config.mesh.url = process.env.HOMEFLIX_MESH_URL;
  }
  if (process.env.HOMEFLIX_MESH_ENABLED !== undefined) {
    config.mesh.enabled = envFlag(process.env.HOMEFLIX_MESH_ENABLED);
  }

  if (!Array.isArray(config.mediaRoots)) config.mediaRoots = DEFAULTS.mediaRoots;
  config.mediaRoots = config.mediaRoots.map((p) => path.resolve(String(p)));
  config.dataDir = path.resolve(String(config.dataDir));

  if (!config.mesh || typeof config.mesh !== 'object') config.mesh = { ...DEFAULTS.mesh };
  config.mesh.enabled = config.mesh.enabled !== false;
  config.mesh.url = normalizeMeshUrl(config.mesh.url);

  return config;
}

module.exports = { loadConfig, DEFAULTS };
