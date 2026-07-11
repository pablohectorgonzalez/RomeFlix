'use strict';

// Configuration for RomeFlix Mesh, read from environment variables with sane
// defaults. Share has no mandatory config file of its own (per the mesh
// contract); everything is overridable via env so the same code runs on a Pi
// and in a local dev/e2e setup.

const path = require('path');

const GIB = 1024 * 1024 * 1024;

// A small set of public trackers used as default discovery hints when the
// operator does not provide their own. They are embedded in invite codes and
// magnets. Nodes on the same trusted mesh can also configure a private tracker
// via ROMEFLIX_MESH_TRACKERS. The e2e overrides this with a local tracker.
const DEFAULT_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://tracker.openbittorrent.com:6969/announce'
];

function toInt(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number.parseInt(String(value), 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function toBool(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const s = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'off'].includes(s)) return false;
  return fallback;
}

// Parse a space/comma separated tracker list. Empty string means "no trackers".
function parseTrackers(value) {
  if (value === undefined || value === null) return DEFAULT_TRACKERS.slice();
  const list = String(value)
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  return list;
}

// The BEP44 DHT bootstrap. "false"/"none"/"off" produces an isolated DHT (used
// by the e2e and offline setups); a comma/space list overrides the default
// public routers; anything else keeps the library default (public bootstrap).
function parseDhtBootstrap(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const s = String(value).trim().toLowerCase();
  if (['false', 'none', 'off', '0'].includes(s)) return false;
  const list = String(value)
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  return list.length ? list : undefined;
}

function loadConfig(env) {
  const e = env || process.env;
  const dataDir = e.ROMEFLIX_MESH_DATA && e.ROMEFLIX_MESH_DATA.trim()
    ? path.resolve(e.ROMEFLIX_MESH_DATA.trim())
    : '/var/lib/romeflix/mesh';

  const cacheDir = e.ROMEFLIX_MESH_CACHE && e.ROMEFLIX_MESH_CACHE.trim()
    ? path.resolve(e.ROMEFLIX_MESH_CACHE.trim())
    : path.join(dataDir, 'cache');

  const libraryPath = e.ROMEFLIX_MESH_LIBRARY && e.ROMEFLIX_MESH_LIBRARY.trim()
    ? path.resolve(e.ROMEFLIX_MESH_LIBRARY.trim())
    : '/var/lib/romeflix/library.json';

  return {
    // HTTP API
    port: toInt(e.ROMEFLIX_MESH_PORT, 8100),
    host: e.ROMEFLIX_MESH_HOST && e.ROMEFLIX_MESH_HOST.trim() ? e.ROMEFLIX_MESH_HOST.trim() : '127.0.0.1',

    // Paths
    dataDir,
    cacheDir,
    libraryPath,

    // Node / torrent binding
    bindAddress: e.ROMEFLIX_MESH_BOOTSTRAP && e.ROMEFLIX_MESH_BOOTSTRAP.trim()
      ? e.ROMEFLIX_MESH_BOOTSTRAP.trim()
      : '0.0.0.0',

    // Consumption limits and cache
    cacheLimit: toInt(e.ROMEFLIX_MESH_CACHE_LIMIT, 8 * GIB),
    maxStreams: Math.max(1, toInt(e.ROMEFLIX_MESH_MAX_STREAMS, 3)),
    idleTimeout: toInt(e.ROMEFLIX_MESH_IDLE_TIMEOUT, 5 * 60 * 1000),
    // How long a fresh peerflix connect may take to become ready before the
    // stream slot is released (a stalled connect to an offline peer otherwise
    // ties up a slot for this long).
    acquireTimeout: toInt(e.ROMEFLIX_MESH_ACQUIRE_TIMEOUT, 30000),

    // Discovery
    trackers: parseTrackers(e.ROMEFLIX_MESH_TRACKERS),
    // Whether torrent-stream uses its own DHT for peer discovery of file/catalog
    // torrents (independent of the BEP44 catalog-pointer DHT below).
    torrentDht: toBool(e.ROMEFLIX_MESH_TORRENT_DHT, true),
    // Bootstrap for the BEP44 "latest catalog" DHT node.
    dhtBootstrap: parseDhtBootstrap(e.ROMEFLIX_MESH_DHT_BOOTSTRAP),
    // Whether to run the BEP44 DHT at all (disabled -> always fall back to the
    // catalogInfoHash embedded in invite codes).
    dhtEnabled: toBool(e.ROMEFLIX_MESH_DHT_ENABLED, true),

    version: '1.0.0'
  };
}

module.exports = { loadConfig, DEFAULT_TRACKERS };
