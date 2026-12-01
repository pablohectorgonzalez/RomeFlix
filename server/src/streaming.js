'use strict';

// Playback engine. Three modes, advertised via the X-RomeFlix-Mode header:
//   direct    — the file itself, with full HTTP Range support (206 responses)
//   remux     — compatible codecs in an incompatible container: ffmpeg -c copy
//               piped as fragmented MP4 (progressive, chunked, no HLS)
//   transcode — everything else: h264/aac fragmented MP4, hardware encoder
//               (h264_v4l2m2m) when available, libx264 otherwise
// ?start=<seconds> performs a server-side seek for remux/transcode (the web
// player keeps a virtual timeline). With a stream-copied video the stream may
// begin a little BEFORE <seconds> (see planAlignment); the real start goes back in
// the X-RomeFlix-Start header. At most 2 simultaneous transcodes (503).

const fs = require('fs');
const fsp = fs.promises;
const { spawn, execFile } = require('child_process');

const DIRECT_CONTAINERS = new Set(['mp4', 'mov', 'webm']);
const COMPAT_VIDEO = new Set(['h264', 'vp9', 'av1']);
const COMPAT_AUDIO = new Set(['aac', 'mp3', 'opus', 'vorbis']);
// Audio codecs safe to stream-copy INTO a fragmented MP4 (a subset of COMPAT_AUDIO;
// opus/vorbis are playable but not cleanly muxable into MP4, so they get re-encoded).
const COPY_SAFE_AUDIO = new Set(['aac', 'mp3']);
// Video codecs a full native player (ExoPlayer/Android) decodes on its own. For
// those clients we serve the file DIRECTO — todas las pistas de audio y subtítulos
// intactas, para poder cambiar idioma/subtítulos — sin remuxar a una sola pista.
const FULL_PLAYER_VIDEO = new Set([
  'h264', 'hevc', 'h265', 'vp8', 'vp9', 'av1',
  'mpeg4', 'msmpeg4v3', 'mpeg2video', 'mpeg1video',
]);
const MAX_TRANSCODES = 2;

const MIME_BY_CONTAINER = {
  mp4: 'video/mp4',
  mov: 'video/mp4', // ISO-BMFF family: browsers play it better as video/mp4
  webm: 'video/webm',
  matroska: 'video/x-matroska', // el scanner guarda .mkv como 'matroska'
  avi: 'video/x-msvideo',
  mpeg: 'video/mpeg',
  mpegts: 'video/mp2t',
};

let encoderPromise = null;
let activeTranscodes = 0;
const activeProcesses = new Set();

/**
 * Resolve the h264 encoder once and cache the result. "auto" runs a real
 * one-frame test encode with h264_v4l2m2m: the wrapper is listed by
 * `ffmpeg -encoders` on virtually every Linux build even when no V4L2 M2M
 * device exists (x86 dev machines, Raspberry Pi 5 — which has no H.264
 * hardware encoder), so only a functional probe proves it actually works.
 * Anything short of a clean exit falls back to libx264.
 */
function detectEncoder(configured) {
  if (configured && configured !== 'auto') {
    encoderPromise = Promise.resolve(configured);
    return encoderPromise;
  }
  if (!encoderPromise) {
    encoderPromise = new Promise((resolve) => {
      const args = [
        '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'color=c=black:s=128x128:d=0.1',
        '-frames:v', '1', '-c:v', 'h264_v4l2m2m', '-f', 'null', '-'
      ];
      execFile('ffmpeg', args, { timeout: 15000, killSignal: 'SIGKILL' },
        (err) => resolve(err ? 'libx264' : 'h264_v4l2m2m'));
    });
  }
  return encoderPromise;
}

/** Number of transcodes currently running (0 for direct/remux). */
function getActiveTranscodes() {
  return activeTranscodes;
}

/** Kill every ffmpeg child still running (used on shutdown). */
function killAllProcesses() {
  for (const child of activeProcesses) {
    try { child.kill('SIGKILL'); } catch { /* already dead */ }
  }
  activeProcesses.clear();
}

function codecsCompatible(item) {
  const vcodec = String(item.vcodec || '').toLowerCase();
  const acodec = String(item.acodec || '').toLowerCase();
  return (!vcodec || COMPAT_VIDEO.has(vcodec)) && (!acodec || COMPAT_AUDIO.has(acodec));
}

/**
 * Decide the playback mode. An explicit downscale request (quality lower
 * than the source height) forces a transcode even for compatible codecs.
 */
function chooseMode(item, qualityHeight, opts = {}) {
  const container = String(item.container || '').toLowerCase();
  const vcodec = String(item.vcodec || '').toLowerCase();
  const compatible = codecsCompatible(item);
  const wantsDownscale = qualityHeight !== null &&
    Number.isFinite(item.height) && qualityHeight < item.height;

  // Cliente con reproductor pleno (ExoPlayer/Android): si puede con el video y no
  // se pidió bajar la calidad, se sirve el archivo TAL CUAL, con todas sus pistas
  // de audio y subtítulos. El remux/transcode solo dejaría una pista sin subs.
  if (opts.fullPlayer && !wantsDownscale && (!vcodec || FULL_PLAYER_VIDEO.has(vcodec))) {
    return 'direct';
  }

  if (compatible && DIRECT_CONTAINERS.has(container)) return 'direct';
  if (compatible && !wantsDownscale) return 'remux';
  return 'transcode';
}

/** quality=1080|720|480 → number; max/auto/absent/garbage → null. */
function parseQuality(raw) {
  if (raw === undefined || raw === null) return null;
  const value = String(raw).toLowerCase();
  if (value === 'max' || value === 'auto' || value === '') return null;
  const num = parseInt(value, 10);
  return Number.isInteger(num) && num >= 144 && num <= 4320 ? num : null;
}

function parseStart(raw, duration) {
  const start = Number(raw);
  if (!Number.isFinite(start) || start <= 0) return 0;
  if (Number.isFinite(duration) && duration > 2) return Math.min(start, duration - 1);
  return start;
}

/**
 * Parse a Range header against a file size.
 * Returns { start, end }, the string 'unsatisfiable', or null (malformed →
 * per RFC 9110 the header is ignored and the full file is served).
 */
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)\s*$/.exec(String(header));
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    // Suffix range: last N bytes.
    const suffix = parseInt(m[2], 10);
    if (suffix === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = parseInt(m[1], 10);
  const end = m[2] === '' ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
  if (start >= size || start > end) return 'unsatisfiable';
  return { start, end };
}

/* ------------------------------------------------------------------ */
/* Handlers                                                            */
/* ------------------------------------------------------------------ */

async function handleStream(req, res, item, config) {
  if (item.offline) {
    return res.status(404).json({ error: 'El disco que contiene este video no está conectado' });
  }
  let stat;
  try {
    stat = await fsp.stat(item.path);
  } catch {
    return res.status(404).json({ error: 'El archivo de video no está disponible' });
  }

  const quality = parseQuality(req.query.quality);
  // Reproductor pleno: el cliente Android (o cualquiera cuyo UA sea ExoPlayer)
  // pide el archivo directo para conservar todas las pistas de audio/subtítulos.
  const fullPlayer = String(req.query.client || '').toLowerCase() === 'android'
    || /ExoPlayer/i.test(req.headers['user-agent'] || '');
  const mode = chooseMode(item, quality, { fullPlayer });

  if (mode === 'direct') return serveDirect(req, res, item, stat.size);

  // Resolve the encoder before the slot check so the section below is
  // synchronous (no await between the limit test and the counter increment).
  const encoder = await detectEncoder(config.transcode.encoder);
  if (mode === 'transcode' && activeTranscodes >= MAX_TRANSCODES) {
    return res.status(503).json({
      error: 'Demasiadas transcodificaciones simultáneas. Inténtalo de nuevo en unos momentos.'
    });
  }
  const start = parseStart(req.query.start, item.duration);
  const align = await planAlignment(item, config, mode, quality, start);
  return serveFfmpeg(req, res, item, config, { mode, start, quality, encoder, ...align });
}

/**
 * True when this request stream-copies the video (no re-encode): always in remux,
 * and in transcode when the codec is already compatible and no downscale is needed.
 * Same criterion buildFfmpegArgs applies.
 */
function copiesVideo(item, config, mode, quality) {
  if (mode === 'remux') return true;
  const vcodec = String(item.vcodec || '').toLowerCase();
  const maxHeight = Number(config.transcode.maxHeight) || 1080;
  const target = Math.min(quality !== null ? quality : Infinity, maxHeight);
  const wantsDownscale = Number.isFinite(item.height) && item.height > target;
  return (!vcodec || COMPAT_VIDEO.has(vcodec)) && !wantsDownscale;
}

/*
 * Sincronía audio/video con el video COPIADO (remux, o transcode de solo audio,
 * el caso típico MKV h264 + ac3).
 *
 * ffmpeg solo puede empezar un video copiado en el punto de índice anterior a
 * -ss (en MKV, el Cue previo: medido hasta ~6 s antes, y ffmpeg aún retrocede
 * 0.13 s más si hay B-frames). Con la búsqueda precisa por defecto el audio
 * recodificado empezaba EXACTO en -ss, y el MP4 fragmentado con empty_moov
 * arranca CADA pista en 0 por separado (no puede escribir listas de edición):
 * el video quedaba atrasado justo esa distancia (medido en una película real:
 * 0.6 s al saltar a 1234.5 s, 6 s al saltar a 3000.3 s, 0.083 s desde el inicio).
 *
 * Arreglo, medido ≤10 ms en los tres casos:
 *  - Al saltar, -noaccurate_seek: el audio sale del MISMO punto de aterrizaje que
 *    el video, así que ambas pistas arrancan juntas.
 *  - Un sondeo (ffmpeg -copyts, 1 paquete por pista, ~15 ms) dice dónde aterriza:
 *    el primer dts del video es el t=0 real del stream (X-RomeFlix-Start), y si
 *    el audio empieza después que el video (p. ej. los B-frames desde el inicio)
 *    se le antepone ese silencio con adelay, para que no vaya adelantado.
 */
const startProbeCache = new Map(); // `${path}|${start}` → { at, promise }
const START_PROBE_TTL_MS = 60000;

/** First video dts and first audio pts (seconds, source timeline) after seeking to start. */
function probeFirstPackets(filePath, start) {
  const key = `${filePath}|${start}`;
  const hit = startProbeCache.get(key);
  if (hit && Date.now() - hit.at < START_PROBE_TTL_MS) return hit.promise;

  const promise = new Promise((resolve) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
    if (start > 0) args.push('-ss', String(start), '-noaccurate_seek');
    // Se limita la LECTURA (-t de entrada), no con -frames: con -frames:v y
    // -frames:a a la vez, ffmpeg 7 descarta el paquete de video.
    args.push(
      '-t', '0.2', '-i', filePath, '-map', '0:v:0', '-map', '0:a:0?',
      '-c', 'copy', '-copyts', '-f', 'framecrc', '-'
    );
    execFile('ffmpeg', args, { timeout: 8000, killSignal: 'SIGKILL', maxBuffer: 1 << 20 },
      (err, stdout) => {
        // framecrc: "#tb <idx>: num/den" y luego "idx, dts, pts, duración, tamaño, crc".
        const tb = {};
        const first = {};
        for (const line of String(stdout || '').split('\n')) {
          const m = /^#tb (\d+): (\d+)\/(\d+)/.exec(line);
          if (m) { tb[m[1]] = Number(m[2]) / Number(m[3]); continue; }
          if (!line || line[0] === '#') continue;
          const f = line.split(',').map((s) => s.trim());
          if (first[f[0]] || !tb[f[0]]) continue;
          first[f[0]] = { dts: Number(f[1]) * tb[f[0]], pts: Number(f[2]) * tb[f[0]] };
        }
        const v = first['0'];
        if (!v || !Number.isFinite(v.dts)) return resolve(null);
        const a = first['1'];
        resolve({ videoDts: v.dts, audioPts: a && Number.isFinite(a.pts) ? a.pts : null });
      });
  });

  startProbeCache.set(key, { at: Date.now(), promise });
  if (startProbeCache.size > 200) startProbeCache.delete(startProbeCache.keys().next().value);
  return promise;
}

/** Seek/alignment plan for buildFfmpegArgs; realStart = source second at t=0 of the stream. */
async function planAlignment(item, config, mode, quality, start) {
  const plan = { inexactSeek: false, audioDelay: 0, realStart: start };
  if (!copiesVideo(item, config, mode, quality)) return plan; // todo se decodifica: -ss preciso basta
  plan.inexactSeek = start > 0;

  const probe = await probeFirstPackets(item.path, start);
  if (!probe) return plan;
  if (start > 0) plan.realStart = Math.min(start, Math.max(0, probe.videoDts));

  const acodec = String(item.acodec || '').toLowerCase();
  const audioReencoded = mode !== 'remux' && !COPY_SAFE_AUDIO.has(acodec);
  if (audioReencoded && probe.audioPts !== null) {
    const gap = probe.audioPts - probe.videoDts;
    if (gap > 0.015 && gap < 5) plan.audioDelay = gap;
  }
  return plan;
}

function serveDirect(req, res, item, size) {
  const container = String(item.container || '').toLowerCase();
  res.set({
    'Accept-Ranges': 'bytes',
    'Content-Type': MIME_BY_CONTAINER[container] || 'video/mp4',
    'X-RomeFlix-Mode': 'direct'
  });

  let start = 0;
  let end = size - 1;
  let status = 200;
  if (req.headers.range) {
    const range = parseRange(req.headers.range, size);
    if (range === 'unsatisfiable') {
      res.set('Content-Range', `bytes */${size}`);
      return res.status(416).json({ error: 'Rango solicitado no satisfacible' });
    }
    if (range) {
      ({ start, end } = range);
      status = 206;
      res.set('Content-Range', `bytes ${start}-${end}/${size}`);
    }
  }

  res.status(status);
  res.set('Content-Length', String(end - start + 1));
  if (req.method === 'HEAD') return res.end();

  const stream = fs.createReadStream(item.path, { start, end });
  stream.on('error', (err) => {
    console.warn(`[streaming] Error leyendo ${item.path}: ${err.message}`);
    if (!res.headersSent) res.status(500).json({ error: 'No se pudo leer el archivo de video' });
    else res.destroy();
  });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

function buildFfmpegArgs(item, config, { mode, start, quality, encoder, inexactSeek = false, audioDelay = 0 }) {
  const args = ['-hide_banner', '-loglevel', 'error'];
  if (start > 0) {
    args.push('-ss', String(start));
    if (inexactSeek) args.push('-noaccurate_seek'); // ver planAlignment
  }
  args.push('-i', item.path, '-map', '0:v:0?', '-map', '0:a:0?', '-sn', '-dn');

  if (mode === 'remux') {
    args.push('-c', 'copy');
  } else {
    // Transcode branch: re-encode ONLY what a player can't handle, per stream.
    // Critically, COPY the video when it is already a compatible codec (and no
    // downscale is needed): the Pi's hardware H.264 encoder (h264_v4l2m2m) emits an
    // EMPTY avcC — no SPS/PPS — into fragmented MP4, which ExoPlayer/ffprobe reject.
    // Copying preserves the source's valid decoder config and is far cheaper (this
    // reaches here for the very common h264-video + ac3/dts-audio MKV, so it becomes
    // an audio-only transcode).
    const acodec = String(item.acodec || '').toLowerCase();
    const maxHeight = Number(config.transcode.maxHeight) || 1080;
    const target = Math.min(quality !== null ? quality : Infinity, maxHeight);

    if (copiesVideo(item, config, mode, quality)) {
      args.push('-c:v', 'copy');
    } else {
      args.push('-c:v', encoder);
      if (encoder === 'libx264') args.push('-preset', 'veryfast');
      // Downscale only; never upscale a smaller source.
      if (!Number.isFinite(item.height) || item.height > target) {
        args.push('-vf', `scale=-2:${target}`);
      }
      args.push(
        '-pix_fmt', 'yuv420p',
        '-b:v', String(config.transcode.videoBitrate || '4M')
      );
    }

    if (COPY_SAFE_AUDIO.has(acodec)) {
      args.push('-c:a', 'copy');
    } else {
      if (audioDelay > 0) args.push('-af', `adelay=${Math.round(audioDelay * 1000)}:all=1`);
      args.push(
        '-c:a', 'aac',
        '-b:a', String(config.transcode.audioBitrate || '160k'),
        '-ac', '2'
      );
    }
  }

  args.push('-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1');
  return args;
}

function serveFfmpeg(req, res, item, config, options) {
  const { mode } = options;
  const args = buildFfmpegArgs(item, config, options);

  const headers = {
    'Content-Type': 'video/mp4',
    'X-RomeFlix-Mode': mode,
    // Segundo del original que corresponde a t=0 de este stream (puede ser algo
    // anterior al ?start pedido): el reproductor web lo usa como desplazamiento.
    'X-RomeFlix-Start': String(Math.round((options.realStart ?? options.start) * 1000) / 1000),
    'Accept-Ranges': 'none',
    'Cache-Control': 'no-store'
  };
  if (req.method === 'HEAD') return res.status(200).set(headers).end();

  const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  activeProcesses.add(child);
  if (mode === 'transcode') activeTranscodes++;

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    activeProcesses.delete(child);
    if (mode === 'transcode') activeTranscodes--;
  };

  let stderrTail = '';
  child.stderr.on('data', (chunk) => {
    stderrTail = (stderrTail + chunk).slice(-1000);
  });

  // res 'close' also fires after a normal finish, so it only counts as a
  // client abort when the response did not complete (writableFinished).
  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableFinished) clientClosed = true;
    release();
    try { child.kill('SIGKILL'); } catch { /* already dead */ }
  });

  child.on('error', (err) => {
    release();
    console.error(`[streaming] No se pudo ejecutar ffmpeg: ${err.message}`);
    if (!res.headersSent) res.status(500).json({ error: 'FFmpeg no está disponible en el servidor' });
    else if (!res.writableEnded && !res.destroyed) res.end();
  });

  child.on('close', (code) => {
    release();
    if (code !== 0 && !clientClosed) {
      console.warn(`[streaming] ffmpeg terminó con código ${code} en ${item.path}: ${stderrTail.trim()}`);
      if (!res.headersSent) {
        // Early failure (e.g. broken encoder): ffmpeg produced no output,
        // so we can still answer with the JSON error the contract requires.
        return res.status(500).json({ error: 'No se pudo procesar el video' });
      }
    }
    if (!res.writableEnded && !res.destroyed) {
      if (!res.headersSent) res.status(200).set(headers);
      res.end();
    }
  });

  // Headers are deferred until ffmpeg produces its first chunk, so an
  // immediate failure is reported as a 500 instead of an empty 200 stream.
  child.stdout.once('data', (chunk) => {
    if (clientClosed || res.destroyed) return;
    if (!res.headersSent) res.status(200).set(headers);
    res.write(chunk);
    child.stdout.pipe(res);
  });
}

module.exports = {
  handleStream,
  detectEncoder,
  killAllProcesses,
  getActiveTranscodes,
  chooseMode,
  parseRange,
  parseQuality
};
