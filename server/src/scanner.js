'use strict';

// Media scanner: walks every media root, classifies files by folder layout,
// probes new/changed files with ffprobe (max concurrency 2) and updates the
// library incrementally. A watcher (fs.watch, debounce 5 s) on each media
// root detects drives being plugged or unplugged. Items whose drive is gone
// are kept in the index but flagged offline:true. Read errors (dying disk,
// permissions, stale mountpoints) are treated like a missing drive so a
// transient failure never deletes items or their saved progress.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { POSTER_NAMES } = require('./thumbnails');

const VIDEO_EXTENSIONS = new Set([
  '.mp4', '.mkv', '.webm', '.avi', '.mov', '.m4v',
  '.mpg', '.mpeg', '.ts', '.wmv', '.flv', '.3gp'
]);

const IGNORED_DIR_NAMES = new Set(['system volume information', '$recycle.bin', 'lost+found']);

const PROBE_CONCURRENCY = 2;
const WATCH_DEBOUNCE_MS = 5000;
const WATCH_RETRY_MS = 30000;
const MAX_DEPTH = 8;

// Root folder names (accent/case-insensitive) mapped to canonical categories.
const CATEGORY_FOLDERS = {
  peliculas: 'movies', movies: 'movies', cine: 'movies',
  series: 'shows', shows: 'shows', tv: 'shows',
  videos: 'home', familia: 'home', casero: 'home', home: 'home', recuerdos: 'home'
};

// Tokens that mark the start of release/quality junk in a file name.
const TAG_RE = new RegExp(
  '^(480p|576p|720p|1080p|1440p|2160p|4k|uhd|fhd|hd|sd|bluray|blu-ray|brrip|bdrip|dvdrip|dvd|dvd5|dvd9|' +
  'webrip|web-dl|webdl|web|hdtv|hdrip|camrip|hdcam|ts|telesync|x264|x265|h264|h265|h_264|hevc|avc|av1|' +
  'xvid|divx|aac|aac2|ac3|eac3|dts|dts-hd|truehd|mp3|flac|opus|5\\.1|7\\.1|10bit|8bit|hdr|hdr10|dv|sdr|' +
  'remux|proper|repack|extended|uncut|unrated|remastered|limited|internal|complete|multi|latino|castellano|' +
  'espanol|spanish|english|vose|subesp|dual)$',
  'i'
);

const CONTAINER_BY_EXT = {
  '.mp4': 'mp4', '.m4v': 'mp4', '.mov': 'mov', '.webm': 'webm', '.mkv': 'matroska',
  '.avi': 'avi', '.mpg': 'mpeg', '.mpeg': 'mpeg', '.ts': 'mpegts', '.wmv': 'asf',
  '.flv': 'flv', '.3gp': '3gp'
};

/* ------------------------------------------------------------------ */
/* Name parsing helpers                                                */
/* ------------------------------------------------------------------ */

function normalizeText(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// Exact folder-name match first; otherwise the first word decides, so natural
// compound names ("Videos Familiares", "Pel\u00edculas de acci\u00f3n") still classify.
function categoryForFolder(name) {
  const norm = normalizeText(name);
  if (CATEGORY_FOLDERS[norm]) return CATEGORY_FOLDERS[norm];
  const firstWord = norm.split(/[^a-z0-9]+/).filter(Boolean)[0];
  return (firstWord && CATEGORY_FOLDERS[firstWord]) || null;
}

function slugify(text) {
  const slug = normalizeText(text).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'sin-titulo';
}

function isIgnoredName(name) {
  if (name.startsWith('.')) return true; // dotfiles and .Trash*
  return IGNORED_DIR_NAMES.has(name.toLowerCase());
}

function isSampleFile(name) {
  return /^sample\./i.test(name);
}

function isVideoFile(name) {
  return VIDEO_EXTENSIONS.has(path.extname(name).toLowerCase());
}

/**
 * Clean a base name (no extension): "Movie.Name.1998.1080p.BluRay.x264-GRP"
 * becomes { title: "Movie Name", year: 1998 }. Year is taken from "(1998)"
 * or a dot/space-delimited "1998" that is not the very first token.
 */
function parseName(baseName) {
  let name = String(baseName || '');
  let year = null;

  // Parenthesised year takes priority; everything after it is junk.
  const paren = name.match(/\(((?:19|20)\d{2})\)/);
  if (paren) {
    year = parseInt(paren[1], 10);
    name = name.slice(0, paren.index);
  }

  name = name.replace(/\[[^\]]*\]/g, ' '); // drop [release groups]
  name = name.replace(/[._]+/g, ' ');

  const tokens = name.split(/\s+/).filter(Boolean);
  const kept = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    // A bare year (not leading, so "2001 A Space Odyssey" survives) ends the title.
    if (year === null && i > 0 && /^(19|20)\d{2}$/.test(token)) {
      year = parseInt(token, 10);
      break;
    }
    if (TAG_RE.test(token)) break; // quality tags end the title too
    kept.push(token);
  }

  let title = kept.join(' ').replace(/[\s\-–—]+$/g, '').trim();
  if (!title) title = tokens.join(' ').trim() || String(baseName);
  return { title, year };
}

/** Detect SxxExx or 1x02 patterns. Returns { season, episode, index, length } or null. */
function parseEpisodeTag(baseName) {
  let m = baseName.match(/\bS(\d{1,2})[ ._-]?E(\d{1,3})\b/i);
  if (m) return { season: parseInt(m[1], 10), episode: parseInt(m[2], 10), index: m.index, length: m[0].length };
  m = baseName.match(/\b(\d{1,2})x(\d{2,3})\b/i);
  if (m) return { season: parseInt(m[1], 10), episode: parseInt(m[2], 10), index: m.index, length: m[0].length };
  return null;
}

/**
 * Dash-delimited episode names such as
 * "Initial D - 1st Stage - 01 - The Ultimate Tofu Store Drift".
 * Splits on " - " and picks the LAST segment that is a bare 1–3 digit number
 * (never a 4-digit year) as the episode; the segments after it form the episode
 * title. Returns { episode, rest } or null when the name is not dash-numbered.
 */
function parseDashEpisode(baseName) {
  const segments = String(baseName || '').split(/\s+-\s+/);
  let numIdx = -1;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i].trim();
    if (/^\d{1,3}$/.test(seg) && !/^(?:19|20)\d{2}$/.test(seg)) numIdx = i;
  }
  if (numIdx === -1) return null;
  return {
    episode: parseInt(segments[numIdx].trim(), 10),
    rest: segments.slice(numIdx + 1).join(' - ').trim()
  };
}

/** True when a bare file name looks like a numbered episode (SxxExx, 1x02, dash-number or leading NN). */
function looksLikeEpisode(baseName) {
  return !!(parseEpisodeTag(baseName) || parseDashEpisode(baseName) || /^\d{1,3}\b/.test(baseName));
}

function parseSeasonFolder(name) {
  const m = normalizeText(name).match(/^(?:temporada|season)\s*(\d{1,3})$/);
  return m ? parseInt(m[1], 10) : null;
}

// Word ordinals used by stage/season labels ("Initial D - First Stage").
const WORD_ORDINALS = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10
};

/**
 * Derive a season number from a stage/season label:
 *   leading keyword  "Season 2"/"Temporada 2"/"Part 2"/"Parte 2" -> 2
 *   digit ordinal    "1st"/"2nd"/"3rd"/"5th"                     -> 1/2/3/5
 *   word ordinal     "First".."Tenth"                            -> 1..10
 * Returns a positive integer or null when no number is present ("Final Stage",
 * "OVAs", "Extra Stage" all yield null so the caller can assign a fallback key).
 */
function parseSeasonOrdinal(label) {
  const norm = normalizeText(label);
  if (!norm) return null;
  let m = norm.match(/\b(?:season|temporada|part|parte)\s*(\d{1,3})\b/);
  if (m) return parseInt(m[1], 10);
  m = norm.match(/\b(\d{1,3})(?:st|nd|rd|th)\b/);
  if (m) return parseInt(m[1], 10);
  for (const word of Object.keys(WORD_ORDINALS)) {
    if (new RegExp(`\\b${word}\\b`).test(norm)) return WORD_ORDINALS[word];
  }
  return null;
}

/**
 * Turn a stage folder name into a { season, seasonName } pair for a
 * series-with-seasons parent. seasonName is the folder name with a leading
 * copy of the series name (compared accent/case-insensitively) and the
 * surrounding separators/dashes stripped, keeping the original casing — e.g.
 * ("Initial D - 1st Stage", "Initial D") -> "1st Stage". When the folder does
 * not start with the series name the label falls back to parseName(folder).title
 * ("OVAs" -> "OVAs"). season is parseSeasonOrdinal(seasonName) or null.
 */
function parseSeasonLabel(folderName, seriesName) {
  const raw = String(folderName || '');
  const normFolder = normalizeText(raw);
  const normSeries = normalizeText(seriesName || '');
  let seasonName;
  if (normSeries && normFolder.startsWith(normSeries)) {
    // Case never changes code-unit length and precomposed accents keep theirs,
    // so slicing by seriesName.length lands right after the matched prefix.
    const rest = raw.slice(seriesName.length)
      .replace(/^[\s._\-–—]+/, '')
      .replace(/[\s._\-–—]+$/, '')
      .trim();
    seasonName = rest || parseName(raw).title;
  } else {
    seasonName = parseName(raw).title;
  }
  return { season: parseSeasonOrdinal(seasonName), seasonName };
}

function hashId(relPath) {
  return crypto.createHash('sha1').update(relPath).digest('hex').slice(0, 12);
}

function normalizeContainer(filePath, formatName) {
  const byExt = CONTAINER_BY_EXT[path.extname(filePath).toLowerCase()];
  if (byExt) return byExt;
  const first = String(formatName || '').split(',')[0].trim();
  return first || 'unknown';
}

/* ------------------------------------------------------------------ */
/* ffprobe                                                             */
/* ------------------------------------------------------------------ */

function ffprobe(filePath) {
  return new Promise((resolve, reject) => {
    const args = ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath];
    execFile('ffprobe', args, { maxBuffer: 16 * 1024 * 1024, timeout: 60000, killSignal: 'SIGKILL' },
      (err, stdout) => {
        if (err) return reject(new Error(err.killed ? 'tiempo de espera agotado' : err.message.split('\n')[0]));
        let data;
        try {
          data = JSON.parse(stdout);
        } catch {
          return reject(new Error('salida de ffprobe ilegible'));
        }
        resolve(data);
      });
  });
}

/* ------------------------------------------------------------------ */
/* Scanner                                                             */
/* ------------------------------------------------------------------ */

class Scanner {
  /**
   * @param {object} deps { config, library, onItemsRemoved(ids), enricher }
   */
  constructor({ config, library, onItemsRemoved, enricher }) {
    this.config = config;
    this.library = library;
    this.onItemsRemoved = onItemsRemoved || null;
    this.enricher = enricher || null;
    this.scanning = false;
    this._pending = false;
    this._pendingOrganize = false;
    this._watchers = [];
    this._watchedRoots = new Set();
    this._debounceTimer = null;
    this._retryTimer = null;
    this._stopped = false;
    this._scanFailedPaths = new Set();
    this._seenIds = new Map();
    this._driveMissingCache = null;
  }

  start() {
    this._setupWatchers();
    this._retryTimer = setInterval(() => this._retryMissingRoots(), WATCH_RETRY_MS);
    if (this._retryTimer.unref) this._retryTimer.unref();
    this.requestScan();
  }

  stop() {
    this._stopped = true;
    clearTimeout(this._debounceTimer);
    clearInterval(this._retryTimer);
    for (const w of this._watchers) {
      try { w.close(); } catch { /* already closed */ }
    }
    this._watchers = [];
    this._watchedRoots.clear();
  }

  /**
   * Fire-and-forget scan trigger. Returns false when a scan is already running.
   * organize=false is for scans triggered by the media-root watcher: organizing
   * touches that root, so it would re-trigger the watcher forever.
   */
  requestScan({ organize = true } = {}) {
    if (this.scanning) {
      this._pending = true;
      this._pendingOrganize = this._pendingOrganize || organize;
      return false;
    }
    this.scan({ organize }).catch((err) => console.error(`[scanner] Error inesperado durante el escaneo: ${err.message}`));
    return true;
  }

  /**
   * Modo "carpeta organizada" (config.organize: ROMEFLIX_ORGANIZE + ROMEFLIX_SOURCE):
   * la carpeta multimedia es una vista Movies/Shows de enlaces que organize-media.py
   * construye a partir de la carpeta de origen. Se resincroniza antes de cada escaneo
   * pedido (arranque y "Volver a escanear"); sin esto, lo que se agrega al origen no
   * aparecía hasta reiniciar el servidor. Un fallo se registra y el escaneo sigue.
   */
  _organize() {
    const org = this.config.organize;
    if (!org) return Promise.resolve();
    return new Promise((resolve) => {
      execFile('python3', ['-I', org.script, org.source, org.target],
        { timeout: 120000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 },
        (err, stdout, stderr) => {
          if (err && err.code === 3) {
            // Código 3: la carpeta no está disponible (disco desconectado o sin
            // montar). La vista se deja intacta y sus elementos quedan sin conexión.
            const why = String(stdout || '').trim().split('\n').pop();
            console.log(`[scanner] ${why || `Carpeta ${org.source} no disponible`}`);
          } else if (err) {
            const why = String(stderr || '').trim().split('\n').pop() || err.message;
            console.error(`[scanner] No se pudo organizar ${org.source}: ${why}`);
          } else {
            const summary = String(stdout).split('\n').find((l) => l.startsWith('peliculas:'));
            if (summary) console.log(`[scanner] Carpeta ${org.source} organizada: ${summary.trim()}`);
          }
          resolve();
        });
    });
  }

  async scan({ organize = true } = {}) {
    if (this.scanning || this._stopped) return false;
    this.scanning = true;
    const startedAt = Date.now();
    try {
      if (organize) await this._organize();
      console.log('[scanner] Escaneando la biblioteca…');
      const candidates = await this._collectCandidates();
      const previous = this.library.data.items;
      const nextItems = {};
      const toProbe = [];

      for (const candidate of candidates) {
        if (nextItems[candidate.id]) continue; // defensive: duplicate ids
        const old = previous[candidate.id];
        if (old && old.size === candidate.size && old.addedAt === candidate.mtimeIso &&
            Number.isFinite(old.duration)) {
          // Unchanged file: keep the probed metadata, refresh classification.
          const kept = { ...old, ...candidate.fields, path: candidate.absPath, size: candidate.size, addedAt: candidate.mtimeIso };
          delete kept.offline;
          nextItems[candidate.id] = kept;
        } else {
          toProbe.push(candidate);
        }
      }

      await this._probeAll(toProbe, nextItems);

      // Items that disappeared: offline when their drive is gone or their
      // path could not be read during this scan; dropped (with their saved
      // progress) only when the parent listing succeeded and the file is
      // really not there.
      const removedIds = [];
      let offlineCount = 0;
      this._driveMissingCache = new Map();
      for (const [id, old] of Object.entries(previous)) {
        if (nextItems[id]) continue;
        if (this._isUnderFailedPath(old.path) || this._isDriveMissing(old.path)) {
          nextItems[id] = { ...old, offline: true };
          offlineCount++;
        } else {
          removedIds.push(id);
        }
      }

      await this.library.replaceItems(nextItems);
      if (this.enricher) this.enricher.requestEnrich();
      if (removedIds.length && this.onItemsRemoved) this.onItemsRemoved(removedIds);

      const total = Object.keys(nextItems).length;
      const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
      console.log(`[scanner] Escaneo completado en ${seconds} s: ${total} elementos` +
        (offlineCount ? ` (${offlineCount} sin conexión)` : '') +
        (removedIds.length ? `, ${removedIds.length} eliminados` : ''));
    } catch (err) {
      console.error(`[scanner] El escaneo falló: ${err.message}`);
    } finally {
      this.scanning = false;
      this._setupWatchers();
      if (this._pending && !this._stopped) {
        const organizeNext = this._pendingOrganize;
        this._pending = false;
        this._pendingOrganize = false;
        setImmediate(() => this.requestScan({ organize: organizeNext }));
      }
    }
    return true;
  }

  /* ---------------- symlinks ---------------- */

  /*
   * Enlaces simbólicos. El escáner los ignora: un disco USB podría traer un
   * "x.mkv" que apunte a un archivo del sistema y la web lo serviría. EXCEPCIÓN:
   * la vista organizada (config.organize.target), cuyos enlaces crea
   * organize-media.py hacia la carpeta que eligió el usuario; si esa carpeta está
   * en otro disco no caben enlaces duros y son simbólicos. Solo cuentan enlaces a
   * ARCHIVOS (_addFile hace stat y exige un archivo regular; un enlace a carpeta
   * no se recorre), y uno roto —disco desconectado— falla ese stat y deja el
   * elemento "sin conexión" en vez de borrarlo.
   */
  _linksAllowedIn(dirPath) {
    const view = this.config.organize && this.config.organize.target;
    return !!view && (dirPath === view || dirPath.startsWith(view + path.sep));
  }

  _skipEntry(dirPath, entry) {
    if (isIgnoredName(entry.name)) return true;
    return entry.isSymbolicLink() && !this._linksAllowedIn(dirPath);
  }

  _isFileEntry(dirPath, entry) {
    return entry.isFile() || (entry.isSymbolicLink() && this._linksAllowedIn(dirPath));
  }

  /* ---------------- candidate collection ---------------- */

  async _collectCandidates() {
    const candidates = [];
    this._posterCache = new Map();
    this._scanFailedPaths = new Set(); // dirs/files that failed to read this scan
    this._seenIds = new Map(); // id → absPath, to detect cross-root collisions
    for (const root of this.config.mediaRoots) {
      let entries;
      try {
        entries = await fsp.readdir(root, { withFileTypes: true });
      } catch {
        // Media root not present or unreadable (no drives / dev machine):
        // everything below it must be flagged offline, never removed.
        this._scanFailedPaths.add(root);
        continue;
      }
      for (const entry of entries) {
        if (this._skipEntry(root, entry)) continue;
        const full = path.join(root, entry.name);
        if (entry.isDirectory()) {
          const categoryKey = categoryForFolder(entry.name);
          if (categoryKey) {
            // The media root itself acts as the drive (typical in development).
            await this._scanCategory(root, full, categoryKey, candidates);
          } else {
            // A mounted drive: its top-level folders classify the content.
            await this._scanDrive(root, full, candidates);
          }
        } else if (this._isFileEntry(root, entry) && isVideoFile(entry.name) && !isSampleFile(entry.name)) {
          await this._addFile(root, full, this._plainFields(full, 'home', 'video'), candidates);
        }
      }
    }
    return candidates;
  }

  async _scanDrive(root, drivePath, out) {
    let entries;
    try {
      entries = await fsp.readdir(drivePath, { withFileTypes: true });
    } catch (err) {
      console.warn(`[scanner] No se pudo leer ${drivePath}: ${err.message}`);
      this._scanFailedPaths.add(drivePath);
      return;
    }
    for (const entry of entries) {
      if (this._skipEntry(drivePath, entry)) continue;
      const full = path.join(drivePath, entry.name);
      if (entry.isDirectory()) {
        const categoryKey = categoryForFolder(entry.name);
        // Unknown root folders become their own collection (category = folder name).
        await this._scanCategory(root, full, categoryKey || entry.name, out);
      } else if (this._isFileEntry(drivePath, entry) && isVideoFile(entry.name) && !isSampleFile(entry.name)) {
        // Loose files at the drive root go to the home category.
        await this._addFile(root, full, this._plainFields(full, 'home', 'video'), out);
      }
    }
  }

  async _scanCategory(root, dirPath, category, out) {
    if (category === 'shows') {
      await this._scanShowsRoot(root, dirPath, out);
      return;
    }
    const type = category === 'movies' ? 'movie' : 'video';
    await this._walkVideos(root, dirPath, category, type, out, 0);
  }

  async _walkVideos(root, dirPath, category, type, out, depth, preEntries) {
    if (depth > MAX_DEPTH) return;
    // Entries are read once per directory: the series probe below reads a
    // child's listing and hands it back here as preEntries so a normal (non
    // series) subfolder is never read twice.
    let entries = preEntries || null;
    if (entries === null) {
      entries = await this._readDirEntries(dirPath);
      if (entries === null) return;
    }

    const subdirs = [];
    const directVideos = [];
    for (const entry of entries) {
      if (this._skipEntry(dirPath, entry)) continue;
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        subdirs.push(full);
      } else if (this._isFileEntry(dirPath, entry) && isVideoFile(entry.name) && !isSampleFile(entry.name)) {
        directVideos.push(full);
      }
    }

    // Content-based series auto-detection: inside a generic collection (any
    // category that is not the movies or home flow), a folder whose direct
    // files look like numbered episodes is treated as a show, so clean
    // "Show - NN - Título" files organise themselves without a Series folder.
    // Movies and home are never auto-serialised (privacy / no false episodes).
    let asShow = false;
    if (category !== 'movies' && category !== 'home' && directVideos.length >= 2) {
      let episodeLike = 0;
      for (const full of directVideos) {
        if (looksLikeEpisode(path.basename(full, path.extname(full)))) episodeLike++;
      }
      if (episodeLike * 2 >= directVideos.length) asShow = true; // at least half
    }

    if (asShow) {
      const { title: showTitle, year: showYear } = parseName(path.basename(dirPath));
      for (const full of directVideos) {
        await this._addFile(root, full, this._episodeFields(full, showTitle, showYear, null), out);
      }
    } else {
      for (const full of directVideos) {
        await this._addFile(root, full, this._plainFields(full, category, type), out);
      }
    }

    // Subdirectories. Inside a generic collection (never movies/home), a child
    // whose own subfolders are "<child> - <stage>" variants is treated as ONE
    // SERIES whose seasons are those stages (see _addSeriesWithSeasons); its
    // child listing is read here once and reused for either the series probe or
    // a normal recursion. Movies/home keep the original behaviour untouched.
    const generic = category !== 'movies' && category !== 'home';
    for (const full of subdirs) {
      if (generic) {
        const childEntries = await this._readDirEntries(full);
        if (childEntries === null) continue; // unreadable: already flagged offline
        if (this._isSeriesWithSeasons(full, childEntries)) {
          await this._addSeriesWithSeasons(root, full, childEntries, out, depth + 1);
          continue; // do not recurse this child again
        }
        await this._walkVideos(root, full, category, type, out, depth + 1, childEntries);
      } else {
        await this._walkVideos(root, full, category, type, out, depth + 1);
      }
    }
  }

  /** readdir(withFileTypes) with the scanner's standard offline-safe handling. */
  async _readDirEntries(dirPath) {
    try {
      return await fsp.readdir(dirPath, { withFileTypes: true });
    } catch (err) {
      console.warn(`[scanner] No se pudo leer ${dirPath}: ${err.message}`);
      this._scanFailedPaths.add(dirPath);
      return null;
    }
  }

  /**
   * Conservative series-with-seasons signal: dirPath has >=2 direct subfolders
   * whose normalized names start with normalize(dirPath's name) — i.e. they are
   * "<dir> - <stage>" variants. A single such subfolder is not enough.
   */
  _isSeriesWithSeasons(dirPath, entries) {
    const norm = normalizeText(path.basename(dirPath));
    if (!norm) return false;
    let variants = 0;
    for (const entry of entries) {
      if (this._skipEntry(dirPath, entry)) continue;
      if (entry.isDirectory() && normalizeText(entry.name).startsWith(norm)) {
        if (++variants >= 2) return true;
      }
    }
    return false;
  }

  /**
   * Add a series-with-seasons parent (e.g. "Initial D" whose stages are
   * "Initial D - 1st Stage", "Initial D - Final Stage", plus OVA/movie folders).
   * Each video-containing subfolder becomes a SEASON of the one series: its
   * numeric key comes from parseSeasonLabel (1st/First/Season N …) or, when the
   * stage carries no number, a stable fallback of 100 + sorted index so
   * unnumbered stages sort after numbered ones yet stay distinct. Every episode
   * is stamped with the stage's seasonName. Loose video files sitting directly
   * in the parent become season 0 "Especiales". The parent is NOT also scanned
   * as a plain collection.
   */
  async _addSeriesWithSeasons(root, dirPath, entries, out, depth) {
    const show = parseName(path.basename(dirPath)).title;
    const subfolders = [];
    const directVideos = [];
    for (const entry of entries) {
      if (this._skipEntry(dirPath, entry)) continue;
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        subfolders.push({ name: entry.name, path: full });
      } else if (this._isFileEntry(dirPath, entry) && isVideoFile(entry.name) && !isSampleFile(entry.name)) {
        directVideos.push(full);
      }
    }

    // Only subfolders that actually contain videos become seasons; sort by name
    // so the fallback (unnumbered) keys are stable across scans.
    const stages = [];
    for (const sf of subfolders) {
      const videos = await this._collectVideoFiles(sf.path, depth + 1, []);
      if (videos.length) stages.push({ name: sf.name, videos });
    }
    stages.sort((a, b) => a.name.localeCompare(b.name));

    for (let i = 0; i < stages.length; i++) {
      const { season, seasonName } = parseSeasonLabel(stages[i].name, show);
      const key = season !== null ? season : 100 + i;
      for (const file of stages[i].videos) {
        await this._addFile(root, file, this._episodeFields(file, show, null, key, seasonName), out);
      }
    }

    // Loose videos directly inside the series folder -> season 0 "Especiales".
    for (const file of directVideos) {
      await this._addFile(root, file, this._episodeFields(file, show, null, 0, 'Especiales'), out);
    }
  }

  /** Recursively gather every non-sample video file under dirPath. */
  async _collectVideoFiles(dirPath, depth, acc) {
    if (depth > MAX_DEPTH) return acc;
    const entries = await this._readDirEntries(dirPath);
    if (entries === null) return acc;
    for (const entry of entries) {
      if (this._skipEntry(dirPath, entry)) continue;
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        await this._collectVideoFiles(full, depth + 1, acc);
      } else if (this._isFileEntry(dirPath, entry) && isVideoFile(entry.name) && !isSampleFile(entry.name)) {
        acc.push(full);
      }
    }
    return acc;
  }

  async _scanShowsRoot(root, showsDir, out) {
    let entries;
    try {
      entries = await fsp.readdir(showsDir, { withFileTypes: true });
    } catch (err) {
      console.warn(`[scanner] No se pudo leer ${showsDir}: ${err.message}`);
      this._scanFailedPaths.add(showsDir);
      return;
    }
    for (const entry of entries) {
      if (this._skipEntry(showsDir, entry)) continue;
      const full = path.join(showsDir, entry.name);
      if (entry.isDirectory()) {
        const { title: showTitle, year: showYear } = parseName(entry.name);
        // A show whose subfolders are "<show> - <stage>" variants (e.g. Initial D /
        // Initial D - 1st Stage / Initial D - Battle Stage) is ONE series whose
        // seasons are those stages: map each to a season (1st→1, Final/Battle→named
        // fallback) instead of collapsing every episode into "Temporada 1".
        const childEntries = await this._readDirEntries(full);
        if (childEntries && this._isSeriesWithSeasons(full, childEntries)) {
          await this._addSeriesWithSeasons(root, full, childEntries, out, 1);
        } else {
          await this._scanShowFolder(root, full, showTitle, showYear, null, out, 0);
        }
      } else if (this._isFileEntry(showsDir, entry) && isVideoFile(entry.name) && !isSampleFile(entry.name)) {
        // Episode file directly under the shows root: derive the show from the name.
        const base = path.basename(entry.name, path.extname(entry.name));
        const tag = parseEpisodeTag(base);
        const show = tag ? parseName(base.slice(0, tag.index)).title : parseName(base).title;
        await this._addFile(root, full, this._episodeFields(full, show, null, null), out);
      }
    }
  }

  async _scanShowFolder(root, dirPath, showTitle, showYear, seasonFromFolder, out, depth) {
    if (depth > MAX_DEPTH) return;
    let entries;
    try {
      entries = await fsp.readdir(dirPath, { withFileTypes: true });
    } catch (err) {
      console.warn(`[scanner] No se pudo leer ${dirPath}: ${err.message}`);
      this._scanFailedPaths.add(dirPath);
      return;
    }
    for (const entry of entries) {
      if (this._skipEntry(dirPath, entry)) continue;
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        const season = parseSeasonFolder(entry.name);
        await this._scanShowFolder(root, full, showTitle, showYear,
          season !== null ? season : seasonFromFolder, out, depth + 1);
      } else if (this._isFileEntry(dirPath, entry) && isVideoFile(entry.name) && !isSampleFile(entry.name)) {
        await this._addFile(root, full, this._episodeFields(full, showTitle, showYear, seasonFromFolder), out);
      }
    }
  }

  /* ---------------- item field builders ---------------- */

  _plainFields(filePath, category, type) {
    const base = path.basename(filePath, path.extname(filePath));
    const parsed = parseName(base);
    let year = parsed.year;
    if (year === null && type === 'movie') {
      // Movies often live in "Title (Year)" folders with generically named files.
      year = parseName(path.basename(path.dirname(filePath))).year;
    }
    const fields = { type, title: parsed.title, category };
    if (year !== null) fields.year = year;
    return fields;
  }

  _episodeFields(filePath, showTitle, showYear, seasonFromFolder, seasonName) {
    const base = path.basename(filePath, path.extname(filePath));
    const tag = parseEpisodeTag(base);
    let season = tag ? tag.season : seasonFromFolder;
    let episode = tag ? tag.episode : null;
    if (episode === null) {
      const lead = base.match(/^(\d{1,3})\b/); // "02 - Pilot.mkv"
      if (lead) episode = parseInt(lead[1], 10);
    }
    // Dash-delimited "Show - NN - Título" when SxxExx/1x02/leading-NN did not
    // match: the last bare 1–3 digit segment is the episode and the trailing
    // segments become the episode title.
    let dashTitle = null;
    if (episode === null) {
      const dash = parseDashEpisode(base);
      if (dash) {
        episode = dash.episode;
        if (dash.rest) dashTitle = parseName(dash.rest).title;
      }
    }
    if (season === null && episode !== null) season = seasonFromFolder !== null ? seasonFromFolder : 1;

    let title = '';
    let year = null;
    if (tag) {
      const after = parseName(base.slice(tag.index + tag.length));
      title = after.title;
      year = after.year;
      // parseName falls back to the raw text when everything was junk.
      if (!base.slice(tag.index + tag.length).trim()) title = '';
    } else {
      const parsed = parseName(base);
      title = parsed.title;
      year = parsed.year;
    }
    if (dashTitle) title = dashTitle; // segments after the dash-delimited number
    if (!title) title = episode !== null ? `Episodio ${episode}` : parseName(base).title;

    const show = showTitle || parseName(base).title;
    const fields = { type: 'episode', title, category: 'shows', show };
    if (season !== null) fields.season = season;
    if (episode !== null) fields.episode = episode;
    if (year !== null) fields.year = year;
    else if (showYear !== null && showYear !== undefined) fields.year = showYear;
    // Series-with-seasons parents pass the stage label so the UI can show
    // "1st Stage" instead of "Temporada N"; absent for every other flow.
    if (seasonName !== null && seasonName !== undefined) fields.seasonName = seasonName;
    return fields;
  }

  async _addFile(root, absPath, fields, out) {
    let stat;
    try {
      stat = await fsp.stat(absPath);
    } catch (err) {
      // Enlace roto de la vista organizada = su disco está desconectado: es lo
      // esperado, no se avisa archivo por archivo (el elemento queda sin conexión).
      if (!(err.code === 'ENOENT' && this._linksAllowedIn(path.dirname(absPath)))) {
        console.warn(`[scanner] No se pudo leer ${absPath}: ${err.message}`);
      }
      this._scanFailedPaths.add(absPath);
      return;
    }
    if (!stat.isFile() || stat.size === 0) return;
    const relPath = path.relative(root, absPath);

    // Contract id: sha1(relative path). With several media roots two files
    // may share a relative path; disambiguate the collider with its root so
    // neither item silently vanishes from the library.
    let id = hashId(relPath);
    const clash = this._seenIds.get(id);
    if (clash !== undefined && clash !== absPath) {
      id = hashId(`${root}:${relPath}`);
      console.warn(`[scanner] Colisión de id entre ${clash} y ${absPath}; se usa un id alternativo para el segundo`);
    }
    this._seenIds.set(id, absPath);

    fields.hasPoster = await this._hasPosterNear(root, absPath);
    out.push({
      id,
      absPath,
      relPath,
      size: stat.size,
      mtimeIso: new Date(stat.mtimeMs).toISOString(),
      fields
    });
  }

  async _hasPosterNear(root, filePath) {
    const dir = path.dirname(filePath);
    if (await this._dirHasPoster(dir)) return true;
    const parent = path.dirname(dir);
    if (parent !== dir && (parent === root || parent.startsWith(root + path.sep))) {
      return this._dirHasPoster(parent);
    }
    return false;
  }

  async _dirHasPoster(dir) {
    if (this._posterCache.has(dir)) return this._posterCache.get(dir);
    let found = false;
    try {
      const names = await fsp.readdir(dir);
      found = names.some((name) => POSTER_NAMES.has(name.toLowerCase()));
    } catch { /* unreadable dir: no poster */ }
    this._posterCache.set(dir, found);
    return found;
  }

  /* ---------------- probing ---------------- */

  async _probeAll(candidates, nextItems) {
    if (!candidates.length) return;
    console.log(`[scanner] Analizando ${candidates.length} archivos con ffprobe…`);
    let index = 0;
    const worker = async () => {
      while (index < candidates.length) {
        const candidate = candidates[index++];
        try {
          nextItems[candidate.id] = await this._probeOne(candidate);
        } catch (err) {
          console.warn(`[scanner] ffprobe falló en ${candidate.absPath}: ${err.message} (archivo omitido)`);
          // A previously indexed item must survive a failed probe as
          // offline:true instead of being dropped with its progress.
          this._scanFailedPaths.add(candidate.absPath);
        }
      }
    };
    const workers = [];
    for (let i = 0; i < Math.min(PROBE_CONCURRENCY, candidates.length); i++) workers.push(worker());
    await Promise.all(workers);
  }

  async _probeOne(candidate) {
    const data = await ffprobe(candidate.absPath);
    const streams = Array.isArray(data.streams) ? data.streams : [];
    const format = data.format || {};
    const video = streams.find((s) => s.codec_type === 'video' &&
      !(s.disposition && s.disposition.attached_pic));
    const audio = streams.find((s) => s.codec_type === 'audio');
    if (!video && !audio) throw new Error('sin pistas de audio ni vídeo');

    const duration = parseFloat(format.duration) ||
      (video && parseFloat(video.duration)) || (audio && parseFloat(audio.duration)) || 0;

    const item = {
      id: candidate.id,
      ...candidate.fields,
      path: candidate.absPath,
      size: candidate.size,
      duration: Math.round(duration * 10) / 10,
      container: normalizeContainer(candidate.absPath, format.format_name),
      addedAt: candidate.mtimeIso
    };
    if (video) {
      item.width = video.width || undefined;
      item.height = video.height || undefined;
      item.vcodec = video.codec_name || undefined;
    }
    if (audio) item.acodec = audio.codec_name || undefined;
    return item;
  }

  /* ---------------- offline detection ---------------- */

  /** True when itemPath is (or lives under) a path that failed to read during this scan. */
  _isUnderFailedPath(itemPath) {
    if (!this._scanFailedPaths || !this._scanFailedPaths.size) return false;
    for (const failed of this._scanFailedPaths) {
      if (itemPath === failed || itemPath.startsWith(failed + path.sep)) return true;
    }
    return false;
  }

  _isDriveMissing(itemPath) {
    for (const root of this.config.mediaRoots) {
      if (!itemPath.startsWith(root + path.sep)) continue;
      const firstSegment = itemPath.slice(root.length + 1).split(path.sep)[0];
      // The drive (or dev category folder) directly under the media root;
      // loose files at the root itself use the root as their "drive".
      const drivePath = path.join(root, firstSegment);
      const probe = drivePath === itemPath ? root : drivePath;
      if (this._driveMissingCache && this._driveMissingCache.has(probe)) {
        return this._driveMissingCache.get(probe);
      }
      // An unreadable or empty directory counts as an absent drive: a dying
      // disk giving I/O errors or a stale mountpoint left behind by
      // "umount -l" must mark items offline, never delete them.
      let missing;
      try {
        missing = fs.readdirSync(probe).length === 0;
      } catch {
        missing = true;
      }
      if (this._driveMissingCache) this._driveMissingCache.set(probe, missing);
      return missing;
    }
    return true; // not under any configured root: treat as offline
  }

  /* ---------------- watchers ---------------- */

  _setupWatchers() {
    if (this._stopped) return;
    for (const w of this._watchers) {
      try { w.close(); } catch { /* already closed */ }
    }
    this._watchers = [];
    this._watchedRoots.clear();
    for (const root of this.config.mediaRoots) {
      try {
        const watcher = fs.watch(root, () => this._onFsEvent());
        watcher.on('error', () => {
          try { watcher.close(); } catch { /* noop */ }
          this._watchedRoots.delete(root);
        });
        this._watchers.push(watcher);
        this._watchedRoots.add(root);
      } catch { /* root does not exist yet; the retry timer handles it */ }
    }
  }

  _onFsEvent() {
    if (this._stopped) return;
    clearTimeout(this._debounceTimer);
    this._debounceTimer = setTimeout(() => this.requestScan({ organize: false }), WATCH_DEBOUNCE_MS);
  }

  /**
   * La carpeta de medios cambió (Ajustes → Carpeta de videos): vigilar las raíces
   * nuevas y escanear organizando. Si hay un escaneo en curso, queda pendiente.
   */
  reconfigure() {
    this._sourceAvailable = undefined;
    this._setupWatchers();
    return this.requestScan({ organize: true });
  }

  _retryMissingRoots() {
    if (this._stopped || this.scanning) return;
    // Carpeta de videos elegida en Ajustes (escritorio): puede estar en un disco
    // externo que se monta después de arrancar o se desenchufa. En modo organizar se
    // mira la carpeta de origen; en "respetar mis carpetas", la raíz misma (el
    // fs.watch sobre un disco desmontado puede quedarse pegado al directorio viejo
    // y no avisar). Vacía cuenta como no disponible: es un punto de montaje sin
    // disco. Al cambiar, se vuelve a vigilar y se reescanea (organizando si toca).
    const org = this.config.organize;
    const watched = org ? org.source : (this.config.mediaSource ? this.config.mediaRoots[0] : null);
    if (watched) {
      let available = false;
      try { available = fs.readdirSync(watched).length > 0; } catch { /* no disponible */ }
      const changed = this._sourceAvailable !== undefined && available !== this._sourceAvailable;
      this._sourceAvailable = available;
      if (changed) {
        this._setupWatchers();
        this.requestScan({ organize: !!org });
        return;
      }
    }
    for (const root of this.config.mediaRoots) {
      if (!this._watchedRoots.has(root) && fs.existsSync(root)) {
        this.requestScan({ organize: false }); // scan() re-establishes watchers when it finishes
        return;
      }
    }
  }
}

module.exports = { Scanner, parseName, parseEpisodeTag, parseSeasonLabel, slugify, normalizeText, hashId, VIDEO_EXTENSIONS, categoryForFolder };
