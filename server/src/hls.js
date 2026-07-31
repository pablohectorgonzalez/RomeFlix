'use strict';

// HLS adaptativo (ABR) bajo demanda. El cliente pide un "master" con varias
// calidades; ExoPlayer mide el ancho de banda y salta entre ellas al vuelo, igual
// que Netflix/YouTube. Cada segmento se transcodifica en el momento SOLO de la
// calidad que el reproductor está pidiendo (una a la vez), así que el costo es el
// de un transcode, no el de toda la escalera.
//
//   GET /api/hls/:id/master.m3u8      -> lista de calidades
//   GET /api/hls/:id/:h/index.m3u8    -> playlist de segmentos de la calidad h
//   GET /api/hls/:id/:h/:n.ts         -> segmento n (mpegts) de la calidad h

const { spawn, execFile } = require('child_process');
const fsp = require('fs').promises;
const { detectEncoder } = require('./streaming');

const SEG_DUR = 4; // segundos por segmento (corto = adaptación más ágil)

// Subtítulos de TEXTO: los únicos convertibles a WebVTT. Los de imagen
// (dvd_subtitle/VobSub, PGS de Blu-ray) requerirían OCR o quemarlos en el video,
// así que no se anuncian en el master.
const TEXT_SUBTITLE_CODECS = new Set(['ass', 'ssa', 'subrip', 'srt', 'webvtt', 'mov_text', 'text']);

const LANG_NAMES = {
  eng: 'Inglés', en: 'Inglés', spa: 'Español', es: 'Español', 'es-419': 'Español (Latino)',
  jpn: 'Japonés', ja: 'Japonés', fre: 'Francés', fra: 'Francés', ger: 'Alemán', deu: 'Alemán',
  ita: 'Italiano', por: 'Portugués', hun: 'Húngaro', chi: 'Chino', zho: 'Chino', kor: 'Coreano',
};

// Cache de sondeo por ruta+mtime: ffprobe por petición de master sería un gasto
// inútil, y el archivo no cambia entre peticiones de la misma reproducción.
const subsCache = new Map();

function probeTracks(filePath) {
  return new Promise((resolve) => {
    execFile('ffprobe', [
      '-v', 'error', '-select_streams', 'a',
      '-show_entries', 'stream=index,codec_name,channels:stream_tags=language,title',
      '-of', 'json', filePath,
    ], { timeout: 20000, maxBuffer: 4 * 1024 * 1024 }, (aErr, aOut) => {
      const audio = [];
      if (!aErr) {
        let streams = [];
        try { streams = (JSON.parse(aOut) || {}).streams || []; } catch { streams = []; }
        streams.forEach((s, ordinal) => {
          const tags = s.tags || {};
          const lang = String(tags.language || '').toLowerCase();
          const chans = Number(s.channels) || 0;
          let name = tags.title || LANG_NAMES[lang] || (lang && lang !== 'und' ? lang.toUpperCase() : '');
          if (!name) name = `Pista ${ordinal + 1}`;
          if (chans >= 6 && !/5\.1|7\.1|surround/i.test(name)) name += ' 5.1';
          audio.push({ idx: ordinal, lang: lang || 'und', name: String(name).slice(0, 40) });
        });
      }
      execFile('ffprobe', [
        '-v', 'error', '-select_streams', 's',
        '-show_entries', 'stream=index,codec_name:stream_tags=language,title',
        '-of', 'json', filePath,
      ], { timeout: 20000, maxBuffer: 4 * 1024 * 1024 }, (sErr, sOut) => {
        const subs = [];
        if (!sErr) {
          let streams = [];
          try { streams = (JSON.parse(sOut) || {}).streams || []; } catch { streams = []; }
          // `-map 0:s:N` cuenta sobre TODOS los subtítulos del archivo, no solo los
          // de texto: el ordinal se lleva sobre la lista completa y solo se publican
          // los convertibles (si no, un VobSub delante desplazaría los índices).
          streams.forEach((s, ordinal) => {
            if (!TEXT_SUBTITLE_CODECS.has(String(s.codec_name || '').toLowerCase())) return;
            const tags = s.tags || {};
            const lang = String(tags.language || '').toLowerCase();
            const name = tags.title || LANG_NAMES[lang] ||
              (lang && lang !== 'und' ? lang.toUpperCase() : `Subtítulos ${ordinal + 1}`);
            subs.push({ idx: ordinal, lang: lang || 'und', name: String(name).slice(0, 40) });
          });
        }
        resolve({ audio, subs });
      });
    });
  });
}

/** Pistas de audio y subtítulos del archivo, cacheadas por ruta+mtime. */
async function mediaTracks(item) {
  const key = item.path;
  let stat = null;
  try { stat = await fsp.stat(item.path); } catch { return { audio: [], subs: [] }; }
  const stamp = `${stat.mtimeMs}:${stat.size}`;
  const hit = subsCache.get(key);
  if (hit && hit.stamp === stamp) return hit.tracks;
  const tracks = await probeTracks(item.path);
  subsCache.set(key, { stamp, tracks });
  return tracks;
}

async function textSubtitles(item) {
  return (await mediaTracks(item)).subs;
}

// Escalera de calidades: altura, bitrate de video (kbps) y ancho de banda anunciado.
const LADDER = [
  { h: 1080, vb: 6000, maxrate: 7200, bufsize: 12000, bw: 6800000 },
  { h: 720, vb: 3000, maxrate: 3600, bufsize: 6000, bw: 3600000 },
  { h: 480, vb: 1400, maxrate: 1800, bufsize: 3000, bw: 1800000 },
  { h: 360, vb: 800, maxrate: 1000, bufsize: 1600, bw: 1000000 },
];

const activeSegments = new Set();

function killAll() {
  for (const child of activeSegments) {
    try { child.kill('SIGKILL'); } catch { /* ya murió */ }
  }
  activeSegments.clear();
}

// Calidades que tienen sentido para este archivo: nunca por encima de la fuente.
function variantsFor(item) {
  const srcH = Number(item.height) || 1080;
  const list = LADDER.filter((v) => v.h <= srcH + 8); // +8 tolera 1088/1082/etc.
  return list.length ? list : [LADDER[LADDER.length - 1]];
}

function resolutionFor(item, h) {
  const w0 = Number(item.width);
  const h0 = Number(item.height);
  let w = w0 && h0 ? Math.round((w0 * h) / h0) : Math.round((h * 16) / 9);
  if (w % 2) w += 1;
  return `${w}x${h}`;
}

function segCount(item) {
  const dur = Number(item.duration) || 0;
  return dur > 0 ? Math.ceil(dur / SEG_DUR) : 0;
}

function sendPlaylist(res, body) {
  res.set({
    'Content-Type': 'application/vnd.apple.mpegurl',
    'Cache-Control': 'no-store',
    'X-RomeFlix-Mode': 'hls',
  });
  res.send(body);
}

async function handleMaster(req, res, item) {
  if (segCount(item) === 0) {
    return res.status(422).json({ error: 'Este archivo no tiene duración conocida para HLS' });
  }
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3'];
  const { audio, subs } = await mediaTracks(item);

  // Renditions de AUDIO. Multiplexar varias pistas en el mismo mpegts NO sirve:
  // el reproductor solo expone la primera, así que el usuario perdería el
  // selector de idioma. Como renditions, cada pista es seleccionable y el video
  // viaja sin audio (ver `-an` en el segmento de video).
  const multiAudio = audio.length > 1;
  if (multiAudio) {
    for (let i = 0; i < audio.length; i++) {
      const a = audio[i];
      lines.push(
        `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="${escapeAttr(a.name)}",` +
        `LANGUAGE="${escapeAttr(a.lang)}",DEFAULT=${i === 0 ? 'YES' : 'NO'},` +
        `AUTOSELECT=${i === 0 ? 'YES' : 'NO'},CHANNELS="2",URI="audio/${a.idx}/index.m3u8"`
      );
    }
  }

  // Renditions de subtítulos (WebVTT). Sin pistas de texto no se emite el grupo
  // ni el atributo SUBTITLES, para no anunciar algo que no se puede servir.
  for (let i = 0; i < subs.length; i++) {
    const s = subs[i];
    lines.push(
      `#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="${escapeAttr(s.name)}",` +
      `LANGUAGE="${escapeAttr(s.lang)}",DEFAULT=NO,AUTOSELECT=${i === 0 ? 'YES' : 'NO'},` +
      `FORCED=NO,URI="subs/${s.idx}/index.m3u8"`
    );
  }
  const subsAttr = subs.length ? ',SUBTITLES="subs"' : '';
  const audioAttr = multiAudio ? ',AUDIO="aud"' : '';

  for (const v of variantsFor(item)) {
    lines.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${v.bw},RESOLUTION=${resolutionFor(item, v.h)},` +
      `CODECS="avc1.640029,mp4a.40.2"${audioAttr}${subsAttr}`
    );
    lines.push(`${v.h}/index.m3u8`);
  }
  sendPlaylist(res, lines.join('\n') + '\n');
}

/**
 * Limpia restos de ASS que el conversor a WebVTT deja como texto plano: bloques
 * `{...}` (overrides de estilo y, en fansubs, el romaji del karaoke) y las marcas
 * de salto `\N`/`\n`. Sin esto la pantalla muestra cosas como
 * "{Tsukame brand new tomorrow}Take hold…". Solo toca las líneas de texto: las
 * cabeceras y las marcas de tiempo se dejan intactas.
 */
function cleanVtt(vtt) {
  return vtt.split('\n').map((line) => {
    if (!line || line.includes('-->') || line.startsWith('WEBVTT') ||
        line.startsWith('X-TIMESTAMP-MAP') || line.startsWith('NOTE')) {
      return line;
    }
    return line
      .replace(/\{[^}]*\}/g, '')       // bloques ASS { ... }
      .replace(/\\[Nnh]/g, ' ')        // saltos/espacios duros de ASS
      .replace(/[ \t]+/g, ' ')
      .trim();
  }).join('\n');
}

/** Comillas dobles fuera de los valores de atributo del m3u8. */
function escapeAttr(value) {
  return String(value == null ? '' : value).replace(/"/g, "'").replace(/[\r\n]+/g, ' ');
}

/**
 * Playlist de una pista de subtítulos: un único "segmento" WebVTT que cubre toda
 * la duración. Es válido en HLS y evita partir los diálogos en fronteras de 4 s
 * (una frase a caballo entre dos segmentos se perdería o duplicaría).
 */
function handleSubPlaylist(req, res, item, idx) {
  const dur = Number(item.duration) || 0;
  if (dur <= 0) return res.status(422).json({ error: 'Duración desconocida para HLS' });
  sendPlaylist(res, [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${Math.ceil(dur)}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    `#EXTINF:${dur.toFixed(3)},`,
    `${idx}.vtt`,
    '#EXT-X-ENDLIST',
  ].join('\n') + '\n');
}

/** Convierte la pista [idx] a WebVTT completo. */
function handleSubSegment(req, res, item, idx) {
  const headers = {
    'Content-Type': 'text/vtt; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-RomeFlix-Mode': 'hls',
  };
  if (req.method === 'HEAD') return res.status(200).set(headers).end();

  const child = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-i', item.path,
    '-map', `0:s:${idx}`,
    '-f', 'webvtt', 'pipe:1',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  activeSegments.add(child);

  let body = '';
  let tail = '';
  child.stdout.on('data', (chunk) => { body += chunk; });
  child.stderr.on('data', (chunk) => { tail = (tail + chunk).slice(-500); });
  res.on('close', () => {
    activeSegments.delete(child);
    try { child.kill('SIGKILL'); } catch { /* ya murió */ }
  });
  child.on('error', (err) => {
    activeSegments.delete(child);
    if (!res.headersSent) res.status(500).json({ error: `FFmpeg no disponible: ${err.message}` });
  });
  child.on('close', (code) => {
    activeSegments.delete(child);
    if (res.destroyed || res.headersSent) return;
    if (code !== 0 || !body.trim()) {
      console.warn(`[hls] subtítulo ${idx} falló (${code}) en ${item.path}: ${tail.trim()}`);
      return res.status(500).json({ error: 'No se pudo extraer el subtítulo' });
    }
    // Los segmentos de media llevan PTS = tiempo real (output_ts_offset), que en
    // mpegts arranca en 0; el mapa alinea el reloj del VTT con ese timeline.
    const withMap = body.replace(/^WEBVTT[^\n]*\n/, (m) =>
      `${m.trimEnd()}\nX-TIMESTAMP-MAP=MPEGTS:0,LOCAL:00:00:00.000\n`);
    res.status(200).set(headers).send(cleanVtt(withMap));
  });
}

function handlePlaylist(req, res, item, height) {
  segmentPlaylist(res, item, (i) => `${i}.ts`);
}

/** Playlist de una rendition de audio: mismo particionado que el video. */
function handleAudioPlaylist(req, res, item, idx) {
  segmentPlaylist(res, item, (i) => `${i}.ts`);
}

/** Lista de segmentos comun a video y audio (misma rejilla temporal). */
function segmentPlaylist(res, item, nameFor) {
  const n = segCount(item);
  if (n === 0) return res.status(422).json({ error: 'Duración desconocida para HLS' });
  const dur = Number(item.duration);
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${SEG_DUR}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
  ];
  for (let i = 0; i < n; i++) {
    const d = i === n - 1 ? dur - i * SEG_DUR : SEG_DUR;
    lines.push(`#EXTINF:${Math.max(0.001, d).toFixed(3)},`);
    lines.push(nameFor(i));
  }
  lines.push('#EXT-X-ENDLIST');
  sendPlaylist(res, lines.join('\n') + '\n');
}

/** Segmento de SOLO audio de la pista [idx] (rendition seleccionable). */
async function handleAudioSegment(req, res, item, idx, index) {
  if (item.offline) return res.status(404).json({ error: 'El disco no está conectado' });
  try { await fsp.stat(item.path); } catch { return res.status(404).json({ error: 'Archivo no disponible' }); }
  const start = index * SEG_DUR;
  const args = [
    '-hide_banner', '-loglevel', 'error',
    '-ss', String(start),
    '-i', item.path,
    '-t', String(SEG_DUR),
    '-map', `0:a:${idx}`, '-vn', '-sn', '-dn',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
    '-output_ts_offset', String(start),
    '-muxdelay', '0', '-muxpreload', '0',
    '-f', 'mpegts', 'pipe:1',
  ];
  pipeSegment(req, res, args, `audio ${idx} seg ${index}`, item.path);
}

/** Lanza ffmpeg y transmite su mpegts al cliente (video y audio comparten esto). */
function pipeSegment(req, res, args, label, srcPath) {
  pipeSegment(req, res, args, `video ${height}p seg ${index}`, item.path);
}

function handlePlaylist(req, res, item, height) {
  segmentPlaylist(res, item, (i) => `${i}.ts`);
}

/** Playlist de una rendition de audio: mismo particionado que el video. */
function handleAudioPlaylist(req, res, item, idx) {
  segmentPlaylist(res, item, (i) => `${i}.ts`);
}

/** Lista de segmentos comun a video y audio (misma rejilla temporal). */
function segmentPlaylist(res, item, nameFor) {
  const n = segCount(item);
  if (n === 0) return res.status(422).json({ error: 'Duración desconocida para HLS' });
  const dur = Number(item.duration);
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${SEG_DUR}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
  ];
  for (let i = 0; i < n; i++) {
    const d = i === n - 1 ? dur - i * SEG_DUR : SEG_DUR;
    lines.push(`#EXTINF:${Math.max(0.001, d).toFixed(3)},`);
    lines.push(nameFor(i));
  }
  lines.push('#EXT-X-ENDLIST');
  sendPlaylist(res, lines.join('\n') + '\n');
}

/** Segmento de SOLO audio de la pista [idx] (rendition seleccionable). */
async function handleAudioSegment(req, res, item, idx, index) {
  if (item.offline) return res.status(404).json({ error: 'El disco no está conectado' });
  try { await fsp.stat(item.path); } catch { return res.status(404).json({ error: 'Archivo no disponible' }); }
  const start = index * SEG_DUR;
  const args = [
    '-hide_banner', '-loglevel', 'error',
    '-ss', String(start),
    '-i', item.path,
    '-t', String(SEG_DUR),
    '-map', `0:a:${idx}`, '-vn', '-sn', '-dn',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
    '-output_ts_offset', String(start),
    '-muxdelay', '0', '-muxpreload', '0',
    '-f', 'mpegts', 'pipe:1',
  ];
  pipeSegment(req, res, args, `audio ${idx} seg ${index}`, item.path);
}

/** Lanza ffmpeg y transmite su mpegts al cliente (video y audio comparten esto). */
function pipeSegment(req, res, args, label, srcPath) {
  const headers = { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store', 'X-RomeFlix-Mode': 'hls' };
  if (req.method === 'HEAD') return res.status(200).set(headers).end();

  const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  activeSegments.add(child);
  let tail = '';
  child.stderr.on('data', (chunk) => { tail = (tail + chunk).slice(-800); });

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableFinished) clientClosed = true;
    activeSegments.delete(child);
    try { child.kill('SIGKILL'); } catch { /* ya murió */ }
  });

  child.on('error', (err) => {
    activeSegments.delete(child);
    console.error(`[hls] no se pudo ejecutar ffmpeg: ${err.message}`);
    if (!res.headersSent) res.status(500).json({ error: 'FFmpeg no disponible' });
    else if (!res.writableEnded && !res.destroyed) res.end();
  });

  child.on('close', (code) => {
    activeSegments.delete(child);
    if (code !== 0 && !clientClosed) {
      console.warn(`[hls] ${label} código ${code} en ${srcPath}: ${tail.trim()}`);
      if (!res.headersSent) return res.status(500).json({ error: 'No se pudo generar el segmento' });
    }
    if (!res.writableEnded && !res.destroyed) {
      if (!res.headersSent) res.status(200).set(headers);
      res.end();
    }
  });

  child.stdout.once('data', (chunk) => {
    if (clientClosed || res.destroyed) return;
    if (!res.headersSent) res.status(200).set(headers);
    res.write(chunk);
    child.stdout.pipe(res);
  });
}

async function handleSegment(req, res, item, config, height, index) {
  if (item.offline) return res.status(404).json({ error: 'El disco no está conectado' });
  try { await fsp.stat(item.path); } catch { return res.status(404).json({ error: 'Archivo no disponible' }); }

  const rung = LADDER.find((v) => v.h === height) || LADDER[LADDER.length - 1];
  const maxH = Number(config.transcode.maxHeight) || 1080;
  const targetH = Math.min(height, maxH);
  const start = index * SEG_DUR;
  const encoder = await detectEncoder(config.transcode.encoder);

  // Con varias pistas de audio, éstas viajan como renditions aparte y el segmento
  // de video va MUDO: si se multiplexaran aquí, el reproductor solo expondría la
  // primera y se perdería el selector de idioma.
  const { audio } = await mediaTracks(item);
  const multiAudio = audio.length > 1;

  const args = [
    '-hide_banner', '-loglevel', 'error',
    '-ss', String(start),
    '-i', item.path,
    '-t', String(SEG_DUR),
    '-map', '0:v:0',
  ];
  if (multiAudio) args.push('-an');
  else args.push('-map', '0:a?');
  args.push('-sn', '-dn', '-vf', `scale=-2:${targetH}`, '-c:v', encoder);
  if (encoder === 'libx264') args.push('-preset', 'veryfast', '-profile:v', 'high', '-level', '4.1');
  args.push(
    '-b:v', `${rung.vb}k`, '-maxrate', `${rung.maxrate}k`, '-bufsize', `${rung.bufsize}k`,
    '-pix_fmt', 'yuv420p'
  );
  if (!multiAudio) args.push('-c:a', 'aac', '-b:a', '128k', '-ac', '2');
  args.push(
    // Cada segmento se codifica desde 0 y se reubica en su posición del timeline
    // (start) para que las marcas de tiempo sean continuas entre segmentos.
    '-output_ts_offset', String(start),
    '-muxdelay', '0', '-muxpreload', '0',
    '-f', 'mpegts', 'pipe:1'
  );

  const headers = { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store', 'X-RomeFlix-Mode': 'hls' };
  if (req.method === 'HEAD') return res.status(200).set(headers).end();

  const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  activeSegments.add(child);
  let tail = '';
  child.stderr.on('data', (chunk) => { tail = (tail + chunk).slice(-800); });

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableFinished) clientClosed = true;
    activeSegments.delete(child);
    try { child.kill('SIGKILL'); } catch { /* ya murió */ }
  });

  child.on('error', (err) => {
    activeSegments.delete(child);
    console.error(`[hls] no se pudo ejecutar ffmpeg: ${err.message}`);
    if (!res.headersSent) res.status(500).json({ error: 'FFmpeg no disponible' });
    else if (!res.writableEnded && !res.destroyed) res.end();
  });

  child.on('close', (code) => {
    activeSegments.delete(child);
    if (code !== 0 && !clientClosed) {
      console.warn(`[hls] seg ${index}@${height}p código ${code} en ${item.path}: ${tail.trim()}`);
      if (!res.headersSent) return res.status(500).json({ error: 'No se pudo generar el segmento' });
    }
    if (!res.writableEnded && !res.destroyed) {
      if (!res.headersSent) res.status(200).set(headers);
      res.end();
    }
  });

  child.stdout.once('data', (chunk) => {
    if (clientClosed || res.destroyed) return;
    if (!res.headersSent) res.status(200).set(headers);
    res.write(chunk);
    child.stdout.pipe(res);
  });
}

module.exports = {
  handleMaster, handlePlaylist, handleSegment,
  handleAudioPlaylist, handleAudioSegment,
  handleSubPlaylist, handleSubSegment, textSubtitles, mediaTracks,
  killAll, SEG_DUR, LADDER,
};
