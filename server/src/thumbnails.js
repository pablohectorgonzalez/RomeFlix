'use strict';

// Lazy thumbnail generation (a 480px-wide JPEG from the frame at 20% of the
// duration) cached in <dataDir>/thumbs/<id>.jpg, plus lookup of local
// poster.jpg / folder.jpg files next to the media.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { execFile } = require('child_process');

const THUMB_WIDTH = 480;
const FFMPEG_TIMEOUT_MS = 30000;
// At most 2 simultaneous ffmpeg extractions (same spirit as the scanner's
// PROBE_CONCURRENCY): a freshly scanned Home page can request dozens of
// thumbnails at once, which would otherwise fork one ffmpeg per card and
// starve a Raspberry Pi of CPU/RAM.
const THUMB_CONCURRENCY = 2;

const POSTER_NAMES = new Set([
  'poster.jpg', 'poster.jpeg', 'poster.png',
  'folder.jpg', 'folder.jpeg', 'folder.png'
]);

// De-duplicate concurrent generation requests for the same item.
const inflight = new Map();

// ffmpeg children still running, so the server can kill them on shutdown.
const activeChildren = new Set();

/* Tiny semaphore: serialize excess thumbnail jobs instead of forking. */
let runningJobs = 0;
const waitingJobs = [];

function acquireSlot() {
  return new Promise((resolve) => {
    if (runningJobs < THUMB_CONCURRENCY) {
      runningJobs++;
      resolve();
    } else {
      waitingJobs.push(resolve);
    }
  });
}

function releaseSlot() {
  const next = waitingJobs.shift();
  if (next) next();
  else runningJobs--;
}

function thumbFilePath(dataDir, id) {
  return path.join(dataDir, 'thumbs', `${id}.jpg`);
}

/** Cached TMDB poster path for an item: <dataDir>/posters/<id>.jpg. */
function posterFilePath(dataDir, id) {
  return path.join(dataDir, 'posters', `${id}.jpg`);
}

/** Cached TMDB backdrop path for an item: <dataDir>/backdrops/<id>.jpg. */
function backdropFilePath(dataDir, id) {
  return path.join(dataDir, 'backdrops', `${id}.jpg`);
}

/**
 * Persist a downloaded artwork buffer (poster/backdrop) at `target`, writing to
 * a temp file and renaming over it so readers never see a half-written image —
 * the same atomic idiom generateThumb uses for ffmpeg output.
 */
async function saveArtwork(buffer, target) {
  await fsp.mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp.jpg`;
  await fsp.writeFile(tmp, buffer);
  await fsp.rename(tmp, target);
  return target;
}

/** True when a cached artwork file already exists on disk. */
function artExists(target) {
  try {
    return fs.statSync(target).size > 0;
  } catch {
    return false;
  }
}

/**
 * Return the cached thumbnail path for an item, generating it on first use.
 * Rejects when the source file is unreachable and no cache exists.
 */
async function ensureThumb(item, dataDir) {
  const target = thumbFilePath(dataDir, item.id);
  try {
    await fsp.access(target);
    return target; // already cached (works even when the drive is offline)
  } catch { /* not cached yet */ }

  if (inflight.has(item.id)) return inflight.get(item.id);
  const job = generateThumb(item, target).finally(() => inflight.delete(item.id));
  inflight.set(item.id, job);
  return job;
}

async function generateThumb(item, target) {
  await fsp.mkdir(path.dirname(target), { recursive: true });
  await fsp.access(item.path); // throws when the file/drive is gone

  const duration = Number(item.duration) || 0;
  const seek = duration > 1 ? Math.min(duration * 0.2, duration - 0.5) : 0;
  const tmp = `${target}.tmp.jpg`; // .jpg suffix so ffmpeg picks the muxer

  await acquireSlot(); // hold one slot for the whole job (including the retry)
  try {
    try {
      await extractFrame(item.path, seek, tmp);
    } catch (err) {
      // Some files fail to decode near the seek point: retry at the start.
      if (seek > 1) await extractFrame(item.path, 0, tmp);
      else throw err;
    }
  } finally {
    releaseSlot();
  }
  await fsp.rename(tmp, target);
  return target;
}

function extractFrame(input, seek, output) {
  return new Promise((resolve, reject) => {
    const args = [
      '-hide_banner', '-loglevel', 'error',
      '-ss', String(Math.round(seek * 10) / 10),
      '-i', input,
      '-frames:v', '1',
      '-vf', `scale=${THUMB_WIDTH}:-2`,
      '-q:v', '4',
      '-y', output
    ];
    const child = execFile('ffmpeg', args, { timeout: FFMPEG_TIMEOUT_MS, killSignal: 'SIGKILL' }, (err) => {
      activeChildren.delete(child);
      if (err) {
        fs.unlink(output, () => {});
        return reject(new Error(err.killed ? 'tiempo de espera agotado' : err.message.split('\n')[0]));
      }
      fs.stat(output, (statErr, stat) => {
        if (statErr || !stat.size) {
          fs.unlink(output, () => {});
          return reject(new Error('no se pudo extraer un fotograma'));
        }
        resolve();
      });
    });
    activeChildren.add(child);
  });
}

/** Kill every thumbnail ffmpeg still running (used on shutdown). */
function killAllProcesses() {
  for (const child of activeChildren) {
    try { child.kill('SIGKILL'); } catch { /* already dead */ }
  }
  activeChildren.clear();
}

/**
 * Find a poster.jpg/folder.jpg (case-insensitive, also .jpeg/.png) in the
 * item's directory or its parent (movie/show folder). Returns the absolute
 * path or null.
 */
async function findPoster(item) {
  const dir = path.dirname(item.path);
  const parent = path.dirname(dir);
  const dirs = parent && parent !== dir ? [dir, parent] : [dir];
  for (const d of dirs) {
    let names;
    try {
      names = await fsp.readdir(d);
    } catch {
      continue;
    }
    for (const name of names) {
      if (POSTER_NAMES.has(name.toLowerCase())) return path.join(d, name);
    }
  }
  return null;
}

module.exports = {
  ensureThumb, findPoster, thumbFilePath, killAllProcesses, POSTER_NAMES,
  posterFilePath, backdropFilePath, saveArtwork, artExists
};
