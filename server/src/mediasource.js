'use strict';

// Carpeta de videos elegible desde la web (Ajustes → "Carpeta de videos").
//
// Solo en instalaciones de escritorio (run-native.sh, ROMEFLIX_ORGANIZE), donde
// RomeFlix sirve UNA carpeta del equipo. En la Raspberry Pi la fuente son los
// discos USB automontados en /media/romeflix y esto no se ofrece (editable:false).
//
// Dos formas de usar la carpeta elegida:
//  - "organize" (Ordenar por nombre): organize-media.py arma una vista
//    Películas/Series con enlaces, detectando series por el nombre del archivo
//    (S01E01, 1x01). Para carpetas de descargas sueltas.
//  - "direct" (Respetar mis carpetas): el escáner lee la carpeta tal cual, con sus
//    carpetas Películas, Series, etc., igual que un disco USB en la Pi. Para
//    bibliotecas ya ordenadas (temporadas, "stages"…).
//
// La elección se guarda en <dataDir>/media-source.json y gana sobre el entorno;
// "Restablecer" la borra y vuelve a la carpeta predeterminada (ROMEFLIX_SOURCE).
//
// Seguridad: la web no tiene contraseña y la ve cualquiera en la red local, así
// que solo se puede explorar y elegir dentro de la carpeta personal y de los
// puntos de montaje de discos (/run/media, /media, /mnt); solo se listan carpetas
// (nunca nombres de archivo) y se omiten las ocultas.

const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');

const STATE_FILE = 'media-source.json';
const MODES = new Set(['organize', 'direct']);

/* ------------------------------------------------------------------ */
/* Estado (lo usa config.js al arrancar)                               */
/* ------------------------------------------------------------------ */

function statePath(config) {
  return path.join(config.dataDir, STATE_FILE);
}

function readSaved(config) {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(config), 'utf8'));
    if (raw && typeof raw.path === 'string' && path.isAbsolute(raw.path) && MODES.has(raw.mode)) {
      return { path: path.resolve(raw.path), mode: raw.mode };
    }
  } catch { /* sin elección guardada */ }
  return null;
}

/** Aplica { path, mode } a la config viva (el escáner y la API la comparten). */
function applySource(config, source) {
  const ms = config.mediaSource;
  ms.current = { path: source.path, mode: source.mode };
  if (source.mode === 'direct') {
    config.organize = null;
    config.mediaRoots = [source.path];
  } else {
    config.organize = { source: source.path, target: ms.view, script: ms.script };
    config.mediaRoots = [ms.view];
  }
}

/**
 * Llamado al final de loadConfig(). Solo hay carpeta editable en modo organizar
 * (escritorio); aplica la elección guardada si la hay.
 */
function initMediaSource(config) {
  if (!config.organize) {
    config.mediaSource = null;
    return;
  }
  const def = { path: config.organize.source, mode: 'organize' };
  config.mediaSource = {
    default: def,
    view: config.organize.target,
    script: config.organize.script,
    current: { ...def },
  };
  const saved = readSaved(config);
  if (saved) applySource(config, saved);
}

/* ------------------------------------------------------------------ */
/* Exploración                                                         */
/* ------------------------------------------------------------------ */

function mountBases() {
  const user = os.userInfo().username;
  return [`/run/media/${user}`, `/media/${user}`, '/media', '/mnt'];
}

function allowedRoots() {
  return [os.homedir(), ...mountBases()].map((p) => path.resolve(p));
}

function within(p, base) {
  return p === base || p.startsWith(base + path.sep);
}

/** Ruta real (sin enlaces) si existe y está dentro de las raíces permitidas; si no, null. */
function resolveAllowed(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let real;
  try {
    real = fs.realpathSync(path.resolve(raw.trim()));
  } catch {
    return null;
  }
  return allowedRoots().some((r) => within(real, r)) ? real : null;
}

function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function diskInfo(p) {
  try {
    const s = fs.statfsSync(p);
    return { totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize };
  } catch {
    return {};
  }
}

/** Subcarpetas visibles de dir (sin ocultas ni enlaces), ordenadas. */
function subdirs(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  return entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('$'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true }));
}

/** Accesos rápidos: discos montados y carpetas habituales del usuario. */
function listPlaces(config) {
  const places = [];
  const seen = new Set();
  const add = (place) => {
    if (seen.has(place.path)) return;
    seen.add(place.path);
    places.push(place);
  };
  const user = os.userInfo().username;
  for (const base of mountBases()) {
    for (const name of subdirs(base) || []) {
      if (base === '/media' && name === user) continue; // ya cubierto por /media/<usuario>
      const full = path.join(base, name);
      add({ kind: 'drive', name, path: full, ...diskInfo(full) });
    }
  }
  const home = os.homedir();
  const folders = [
    ['Escritorio', ['Desktop', 'Escritorio']],
    ['Videos', ['Videos', 'Vídeos']],
    ['Descargas', ['Downloads', 'Descargas']],
  ];
  for (const [label, names] of folders) {
    const found = names.map((n) => path.join(home, n)).find(isDir);
    if (found) add({ kind: 'folder', name: label, path: found });
  }
  const def = config.mediaSource.default.path;
  if (isDir(def)) add({ kind: 'folder', name: `${path.basename(def)} (predeterminada)`, path: def });
  add({ kind: 'folder', name: 'Carpeta personal', path: home });
  return places;
}

/**
 * Lo que hay en una carpeta para ayudar a elegir el modo: cuántos videos sueltos
 * y si tiene carpetas que el escáner reconoce (Películas, Series…) en el primer o
 * segundo nivel ("Disco/RomeFlix/Series" también cuenta).
 */
function describeFolder(dir) {
  const { VIDEO_EXTENSIONS, categoryForFolder } = require('./scanner');
  let videoFiles = 0;
  const categoryFolders = [];
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { /* ilegible */ }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    if (e.isFile() && VIDEO_EXTENSIONS.has(path.extname(e.name).toLowerCase())) videoFiles++;
    if (!e.isDirectory()) continue;
    if (categoryForFolder(e.name)) {
      categoryFolders.push(e.name);
      continue;
    }
    for (const child of subdirs(path.join(dir, e.name)) || []) {
      if (categoryForFolder(child)) categoryFolders.push(`${e.name}/${child}`);
    }
  }
  return { videoFiles, categoryFolders, suggestedMode: categoryFolders.length ? 'direct' : 'organize' };
}

/** Motivo para no aceptar dir como carpeta de videos, o null si vale. */
function rejectReason(dir, config) {
  if (!isDir(dir)) return 'La carpeta no existe o no es una carpeta';
  try {
    fs.accessSync(dir, fs.constants.R_OK | fs.constants.X_OK);
  } catch {
    return 'RomeFlix no tiene permiso para leer esa carpeta';
  }
  const dataDir = fs.existsSync(config.dataDir) ? fs.realpathSync(config.dataDir) : config.dataDir;
  if (within(dir, dataDir)) return 'Esa carpeta es de datos internos de RomeFlix';
  // Demasiado amplias: se recorrerían enteras (y podrían incluir la propia vista).
  // La carpeta personal y las bases de montaje lo son siempre, contengan o no los
  // datos de RomeFlix; hay que elegir una carpeta o un disco concretos.
  const tooBroad = allowedRoots().map((r) => (fs.existsSync(r) ? fs.realpathSync(r) : r));
  if (tooBroad.includes(dir) || within(dataDir, dir)) {
    return 'Esa carpeta es demasiado general: elige una más concreta';
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */

function createMediaSourceRouter({ config, scanner }) {
  const router = express.Router();
  router.use('/media-source', express.json({ limit: '16kb' }));

  const fail = (res, status, error) => res.status(status).json({ error });

  function currentInfo() {
    const ms = config.mediaSource;
    return {
      editable: true,
      current: { ...ms.current, available: isDir(ms.current.path) },
      default: ms.default,
      isDefault: ms.current.path === ms.default.path && ms.current.mode === ms.default.mode,
    };
  }

  router.get('/media-source', (req, res) => {
    if (!config.mediaSource) return res.json({ editable: false });
    res.json({ ...currentInfo(), places: listPlaces(config) });
  });

  router.get('/media-source/browse', (req, res) => {
    if (!config.mediaSource) return fail(res, 404, 'La carpeta de videos no se puede cambiar en este servidor');
    const dir = resolveAllowed(String(req.query.path || os.homedir()));
    if (!dir) return fail(res, 403, 'Esa ubicación no se puede explorar desde la web');
    const names = subdirs(dir);
    if (names === null) return fail(res, 404, 'No se pudo abrir la carpeta');
    const parent = path.dirname(dir);
    res.json({
      path: dir,
      name: path.basename(dir) || dir,
      parent: parent !== dir && resolveAllowed(parent) ? parent : null,
      dirs: names.map((name) => ({ name, path: path.join(dir, name) })),
      selectable: rejectReason(dir, config) === null,
      ...describeFolder(dir),
    });
  });

  router.put('/media-source', (req, res) => {
    if (!config.mediaSource) return fail(res, 404, 'La carpeta de videos no se puede cambiar en este servidor');
    const body = req.body || {};
    const mode = String(body.mode || '');
    if (!MODES.has(mode)) return fail(res, 400, 'Modo inválido');
    const dir = resolveAllowed(body.path);
    if (!dir) return fail(res, 403, 'Esa carpeta no se puede usar desde la web');
    const why = rejectReason(dir, config);
    if (why) return fail(res, 400, why);

    const saved = { path: dir, mode, updatedAt: new Date().toISOString() };
    try {
      const file = statePath(config);
      fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(saved, null, 2)}\n`);
      fs.renameSync(`${file}.tmp`, file);
    } catch (err) {
      return fail(res, 500, `No se pudo guardar el ajuste: ${err.message}`);
    }
    applySource(config, saved);
    console.log(`[server] Carpeta de videos: ${dir} (${mode === 'direct' ? 'respetar carpetas' : 'ordenar por nombre'})`);
    scanner.reconfigure();
    res.json(currentInfo());
  });

  router.delete('/media-source', (req, res) => {
    if (!config.mediaSource) return fail(res, 404, 'La carpeta de videos no se puede cambiar en este servidor');
    try {
      fs.rmSync(statePath(config), { force: true });
    } catch (err) {
      return fail(res, 500, `No se pudo restablecer: ${err.message}`);
    }
    applySource(config, config.mediaSource.default);
    console.log(`[server] Carpeta de videos restablecida: ${config.mediaSource.default.path}`);
    scanner.reconfigure();
    res.json(currentInfo());
  });

  return router;
}

module.exports = { initMediaSource, createMediaSourceRouter };
