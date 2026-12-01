// player.js — fullscreen video player with custom controls.
//
// Playback modes:
//   direct  — the browser streams the file itself (Range requests): native
//             timeline, native seeking.
//   virtual — the server remuxes/transcodes to fragmented MP4, so
//             video.duration is Infinity/NaN and native seeking is
//             impossible. The timeline is drawn from item.duration and a
//             seek reloads /api/stream/:id?start=N, adding N as an offset
//             to video.currentTime.
//
// The mode is decided from item metadata (same direct-play criteria as the
// server contract). If the guess was "direct" but the browser reports an
// infinite duration once metadata loads, the player upgrades to the virtual
// timeline. The opposite correction is deliberately absent: a remuxed fMP4
// stream may report a finite (or growing) duration even though it is not
// natively seekable, so a "virtual" decision always stands.
//
//   mesh    — remote (P2P) items behave like "direct": the peerflix-backed
//             stream honours Range, so the timeline is native and seeking is
//             native, using item.duration from the signed catalog as the
//             length. Playback may stall while the P2P buffer refills; that
//             surfaces as a "Cargando de la red…" indicator. The quality
//             selector never applies to mesh (there is no server transcode).

import { api, streamUrl, saveProgressBeacon, isMeshId } from './api.js';
import { getProfile, getVolumePrefs, setVolumePrefs } from './state.js';
import { el, ICONS, formatTime, slugify } from './ui.js';

const SAVE_INTERVAL_MS = 10000;
const HIDE_CONTROLS_MS = 3000;
const SKIP_SECONDS = 10;

const QUALITIES = [
  { value: 'auto', label: 'Auto' },
  { value: '1080', label: '1080p' },
  { value: '720', label: '720p' },
  { value: '480', label: '480p' },
];

/** Client-side copy of the server's direct-play criteria. */
function guessDirectPlay(item) {
  const container = String(item.container || '').toLowerCase();
  const vcodec = String(item.vcodec || '').toLowerCase();
  const acodec = String(item.acodec || '').toLowerCase();

  // The file extension is the most reliable container signal: ffprobe
  // reports "matroska,webm" for both .mkv and .webm files.
  const extMatch = String(item.path || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  let containerOk;
  if (extMatch) {
    containerOk = ['mp4', 'm4v', 'mov', 'webm'].includes(extMatch[1]);
  } else {
    const parts = container.split(/[\s,]+/).filter(Boolean);
    containerOk = !parts.includes('matroska')
      && parts.some((p) => ['mp4', 'm4v', 'm4a', 'mov', 'webm'].includes(p));
  }
  const videoOk = !vcodec || ['h264', 'vp9', 'av1'].includes(vcodec);
  const audioOk = !acodec || ['aac', 'mp3', 'opus', 'vorbis'].includes(acodec);
  return containerOk && videoOk && audioOk;
}

function btn(className, iconName, label) {
  const b = el('button', { class: className, type: 'button', 'aria-label': label, title: label });
  b.innerHTML = ICONS[iconName];
  return b;
}

export async function render(root, params, query) {
  const id = params[0];
  const profile = getProfile();
  const profileId = profile ? profile.id : '';

  root.append(el('div', { class: 'player-root buffering' }, el('div', { class: 'player-spinner' })));

  let item;
  try {
    item = await api.item(id, profileId);
  } catch (err) {
    root.innerHTML = '';
    root.append(buildFatal(err.message, id));
    return;
  }

  root.innerHTML = '';
  document.title = `RomeFlix — ${item.title || 'Reproduciendo'}`;

  // Remote (P2P) items stream with real Range support from peerflix, so they
  // use the native timeline like a direct-play file and never transcode.
  const isMesh = isMeshId(item.id);

  /* ------------------------------------------------------------ */
  /* State                                                          */
  /* ------------------------------------------------------------ */

  const state = {
    // Mesh is always native (never a server-side virtual timeline).
    virtual: isMesh ? false : !guessDirectPlay(item), // provisional until metadata loads
    offset: 0,                        // seconds skipped server-side (virtual)
    pendingSeek: null,                // seek to apply once metadata loads (direct)
    quality: 'auto',
    scrubbing: false,
    scrubFraction: 0,
    next: null,                       // next episode, resolved async
    destroyed: false,
  };

  /* ------------------------------------------------------------ */
  /* DOM                                                            */
  /* ------------------------------------------------------------ */

  const video = el('video', { playsinline: '', preload: 'auto' });
  const prefs = getVolumePrefs();
  video.volume = prefs.volume;
  video.muted = prefs.muted;

  const playerRoot = el('div', { class: 'player-root buffering' });
  playerRoot.append(video, el('div', { class: 'player-spinner' }));

  // Mesh playback can stall while the P2P buffer refills. This label rides
  // along with the buffering spinner (shown via CSS while `.buffering`).
  if (isMesh) {
    playerRoot.append(el('div', {
      class: 'player-net-loading', role: 'status', text: 'Cargando de la red…',
    }));
  }

  // --- top bar
  const backBtn = btn('ctrl-btn', 'back', 'Volver');
  const titleBox = el('div', { class: 'player-title' });
  if (item.type === 'episode' && item.show) {
    titleBox.append(
      el('h1', { text: item.show }),
      el('p', { text: `T${item.season ?? '?'} E${item.episode ?? '?'} · ${item.title || ''}` }));
  } else {
    titleBox.append(el('h1', { text: item.title || 'Sin título' }));
    if (item.year) titleBox.append(el('p', { text: String(item.year) }));
  }
  const topBar = el('div', { class: 'player-top' }, backBtn, titleBox);

  // --- seek bar
  const seekFill = el('div', { class: 'seek-fill' });
  const seekBuffered = el('div', { class: 'seek-buffered' });
  const seekHandle = el('div', { class: 'seek-handle' });
  const seekBubble = el('div', { class: 'seek-bubble', text: '00:00' });
  const seekTrack = el('div', { class: 'seek-track' }, seekBuffered, seekFill, seekHandle);
  const seek = el('div', {
    class: 'seek',
    role: 'slider',
    tabindex: '0',
    'aria-label': 'Posición de reproducción',
    'aria-valuemin': '0',
  }, seekTrack, seekBubble);

  // --- control row
  const playBtn = btn('ctrl-btn big', 'play', 'Reproducir');
  const rewindBtn = btn('ctrl-btn', 'rewind10', 'Retroceder 10 segundos');
  const forwardBtn = btn('ctrl-btn', 'forward10', 'Avanzar 10 segundos');

  const muteBtn = btn('ctrl-btn', 'volume', 'Silenciar');
  const volumeSlider = el('input', {
    type: 'range', min: '0', max: '1', step: '0.05',
    value: String(video.volume),
    'aria-label': 'Volumen',
  });
  const volumeGroup = el('div', { class: 'volume-group' }, muteBtn, volumeSlider);

  const timeLabel = el('span', { class: 'time-label' });

  const nextBtn = el('button', { class: 'next-btn', type: 'button', hidden: '' });
  nextBtn.innerHTML = `${ICONS.next}<span>Siguiente episodio</span>`;

  const qualityBtn = el('button', {
    class: 'quality-btn', type: 'button',
    'aria-haspopup': 'true', 'aria-expanded': 'false',
  }, 'Calidad: Auto');
  const qualityMenu = el('div', { class: 'quality-menu', hidden: '' });
  const qualityWrap = el('div', { class: 'quality-wrap', hidden: '' }, qualityBtn, qualityMenu);

  const fsBtn = btn('ctrl-btn', 'fullscreen', 'Pantalla completa');

  const controls = el('div', { class: 'controls' },
    playBtn, rewindBtn, forwardBtn, volumeGroup, timeLabel,
    el('div', { class: 'spacer' }),
    nextBtn, qualityWrap, fsBtn);

  const bottomBar = el('div', { class: 'player-bottom' }, seek, controls);
  const ui = el('div', { class: 'player-ui' }, topBar, bottomBar);
  playerRoot.append(ui);
  root.append(playerRoot);

  /* ------------------------------------------------------------ */
  /* Timeline helpers                                               */
  /* ------------------------------------------------------------ */

  function totalDuration() {
    if (!state.virtual && Number.isFinite(video.duration) && video.duration > 0) {
      return video.duration;
    }
    return Number(item.duration) || 0;
  }

  function currentPosition() {
    return state.offset + (video.currentTime || 0);
  }

  function loadStream(position) {
    playerRoot.classList.add('buffering');
    // Never ask the server for a start point at or past the end of the media
    // (an empty stream): clamp like seekTo does, since loadStream is also
    // reached directly from the quality selector and the error overlay.
    const total = totalDuration();
    if (total > 2 && position > total - 1) position = total - 1;
    if (state.virtual) {
      state.offset = Math.max(0, Math.floor(position));
      state.pendingSeek = null;
      const url = streamUrl(item.id, { start: state.offset, quality: state.quality });
      video.src = url;
      syncRealStart(url);
    } else {
      state.offset = 0;
      state.pendingSeek = position > 0.5 ? position : null;
      video.src = streamUrl(item.id, { quality: state.quality });
    }
    video.load();
    const playing = video.play();
    if (playing && playing.catch) playing.catch(() => { /* autoplay blocked: user presses play */ });
  }

  // Para que audio y video vayan a la par, el servidor puede empezar el stream
  // un poco ANTES del ?start pedido (el punto de corte previo del video copiado,
  // hasta varios segundos) e informa el instante real en X-RomeFlix-Start. Se
  // pregunta con un HEAD (no lanza ffmpeg) y se corrige el desplazamiento virtual
  // para que el reloj y el progreso guardado cuadren con lo que se ve.
  let realStartToken = 0;
  function syncRealStart(url) {
    const token = ++realStartToken;
    if (state.offset <= 0 || typeof fetch !== 'function') return;
    fetch(url, { method: 'HEAD' }).then((res) => {
      const real = parseFloat(res.headers.get('X-RomeFlix-Start'));
      if (token !== realStartToken || state.destroyed || !state.virtual) return;
      if (Number.isFinite(real) && real >= 0 && real <= state.offset) {
        state.offset = real;
        updateTimeline();
      }
    }).catch(() => { /* sin cabecera: se queda el desplazamiento pedido */ });
  }

  function seekTo(seconds) {
    const total = totalDuration();
    const target = Math.min(Math.max(0, seconds), total > 2 ? total - 1 : seconds);
    if (state.virtual) {
      saveNow();
      loadStream(target);
    } else {
      video.currentTime = target;
    }
    updateTimeline();
  }

  function skip(delta) {
    seekTo(currentPosition() + delta);
  }

  /* ------------------------------------------------------------ */
  /* Progress persistence                                           */
  /* ------------------------------------------------------------ */

  let saveTimer = null;

  function saveNow(positionOverride, useBeacon = false) {
    if (!profileId) return;
    const duration = Math.round(totalDuration());
    const position = Math.round(positionOverride != null ? positionOverride : currentPosition());
    if (!duration || position <= 0) return;
    if (useBeacon) {
      saveProgressBeacon(profileId, item.id, position, duration);
    } else {
      api.saveProgress(profileId, item.id, position, duration).catch(() => {});
    }
  }

  saveTimer = setInterval(() => {
    if (!video.paused && !video.ended) saveNow();
  }, SAVE_INTERVAL_MS);

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') saveNow(null, true);
  };
  document.addEventListener('visibilitychange', onVisibility);
  const onPageHide = () => saveNow(null, true);
  window.addEventListener('pagehide', onPageHide);

  /* ------------------------------------------------------------ */
  /* UI updates                                                     */
  /* ------------------------------------------------------------ */

  function updatePlayIcon() {
    playBtn.innerHTML = video.paused ? ICONS.play : ICONS.pause;
    const label = video.paused ? 'Reproducir' : 'Pausar';
    playBtn.setAttribute('aria-label', label);
    playBtn.title = label;
  }

  function updateMuteIcon() {
    const muted = video.muted || video.volume === 0;
    muteBtn.innerHTML = muted ? ICONS.muted : ICONS.volume;
    const label = muted ? 'Quitar silencio' : 'Silenciar';
    muteBtn.setAttribute('aria-label', label);
    muteBtn.title = label;
  }

  function updateFsIcon() {
    const active = !!document.fullscreenElement;
    fsBtn.innerHTML = active ? ICONS.exitFullscreen : ICONS.fullscreen;
    const label = active ? 'Salir de pantalla completa' : 'Pantalla completa';
    fsBtn.setAttribute('aria-label', label);
    fsBtn.title = label;
  }

  function updateTimeline() {
    const total = totalDuration();
    const pos = state.scrubbing ? state.scrubFraction * total : currentPosition();
    const fraction = total > 0 ? Math.min(1, pos / total) : 0;
    seekFill.style.width = `${(fraction * 100).toFixed(2)}%`;
    seekHandle.style.left = `${(fraction * 100).toFixed(2)}%`;
    timeLabel.innerHTML = '';
    timeLabel.append(el('b', { text: formatTime(pos) }), ` / ${formatTime(total)}`);
    seek.setAttribute('aria-valuemax', String(Math.round(total)));
    seek.setAttribute('aria-valuenow', String(Math.round(pos)));
    seek.setAttribute('aria-valuetext', `${formatTime(pos)} de ${formatTime(total)}`);

    if (!state.virtual && video.buffered && video.buffered.length && total > 0) {
      const end = video.buffered.end(video.buffered.length - 1);
      seekBuffered.style.width = `${Math.min(100, (end / total) * 100).toFixed(2)}%`;
    } else {
      seekBuffered.style.width = '0';
    }
  }

  function updateQualityUI() {
    // The quality selector only matters when the server is remuxing or
    // transcoding (virtual timeline); mesh streams the original file as-is.
    qualityWrap.hidden = isMesh || !state.virtual;
    const active = QUALITIES.find((q) => q.value === state.quality) || QUALITIES[0];
    qualityBtn.textContent = `Calidad: ${active.label}`;

    qualityMenu.innerHTML = '';
    const maxH = Number(item.height) || 0;
    for (const q of QUALITIES) {
      if (q.value !== 'auto' && maxH > 0 && Number(q.value) > maxH) continue; // no upscaling
      const option = el('button', {
        class: q.value === state.quality ? 'selected' : '',
        type: 'button',
        text: q.label,
      });
      option.addEventListener('click', () => {
        qualityMenu.hidden = true;
        qualityBtn.setAttribute('aria-expanded', 'false');
        if (q.value === state.quality) return;
        state.quality = q.value;
        const pos = currentPosition();
        loadStream(pos);
        updateQualityUI();
      });
      qualityMenu.append(option);
    }
  }

  /* ------------------------------------------------------------ */
  /* Video events                                                   */
  /* ------------------------------------------------------------ */

  video.addEventListener('loadedmetadata', () => {
    const finite = Number.isFinite(video.duration) && video.duration > 0;
    if (!finite && !state.virtual && !isMesh) {
      // video.duration === Infinity: the server is remuxing/transcoding
      // after all, so switch to the virtual timeline and redo any pending
      // seek server-side. A finite duration never downgrades a "virtual"
      // decision (fMP4 streams may report one without being seekable).
      // Mesh streams are never upgraded: their length is the catalog duration.
      state.virtual = true;
      if (state.pendingSeek != null && state.pendingSeek > 0.5) {
        const target = state.pendingSeek;
        state.pendingSeek = null;
        loadStream(target);
        return;
      }
      state.pendingSeek = null;
    } else if (!state.virtual && state.pendingSeek != null) {
      if (finite) video.currentTime = state.pendingSeek;
      state.pendingSeek = null;
    }
    updateQualityUI();
    updateTimeline();
  });

  video.addEventListener('timeupdate', () => { if (!state.scrubbing) updateTimeline(); });
  video.addEventListener('progress', () => { if (!state.scrubbing) updateTimeline(); });
  video.addEventListener('play', () => { updatePlayIcon(); wakeControls(); });
  video.addEventListener('pause', () => {
    updatePlayIcon();
    wakeControls();
    if (!video.ended) saveNow();
  });
  video.addEventListener('waiting', () => playerRoot.classList.add('buffering'));
  video.addEventListener('playing', () => playerRoot.classList.remove('buffering'));
  video.addEventListener('canplay', () => playerRoot.classList.remove('buffering'));
  video.addEventListener('volumechange', () => {
    updateMuteIcon();
    volumeSlider.value = String(video.muted ? 0 : video.volume);
    setVolumePrefs(video.volume, video.muted);
  });
  video.addEventListener('ended', () => {
    saveNow(totalDuration());
    showEndOverlay();
  });
  video.addEventListener('error', () => {
    if (state.destroyed || !video.src) return;
    playerRoot.classList.remove('buffering');
    showErrorOverlay();
  });

  /* ------------------------------------------------------------ */
  /* Overlays                                                       */
  /* ------------------------------------------------------------ */

  let overlay = null;

  function closeOverlay() {
    if (overlay) { overlay.remove(); overlay = null; }
  }

  function showEndOverlay() {
    closeOverlay();
    overlay = el('div', { class: 'player-overlay' });
    overlay.append(el('h2', { text: 'Reproducción finalizada' }));
    const actions = el('div', { class: 'actions' });
    if (state.next) {
      const nextEp = state.next;
      const goNext = el('button', { class: 'btn primary', type: 'button' });
      goNext.innerHTML = `${ICONS.play}<span></span>`;
      goNext.querySelector('span').textContent =
        ` Siguiente: T${nextEp.season ?? '?'} E${nextEp.episode ?? '?'} · ${nextEp.title || ''}`;
      goNext.addEventListener('click', () => { location.hash = `#/player/${nextEp.id}?t=0`; });
      actions.append(goNext);
    } else {
      const replay = el('button', { class: 'btn primary', type: 'button', text: 'Ver de nuevo' });
      replay.addEventListener('click', () => { closeOverlay(); state.virtual ? loadStream(0) : seekTo(0); video.play().catch(() => {}); });
      actions.append(replay);
    }
    const back = el('button', { class: 'btn ghost', type: 'button', text: 'Volver' });
    back.addEventListener('click', goBack);
    actions.append(back);
    overlay.append(actions);
    playerRoot.append(overlay);
    wakeControls();
  }

  function showErrorOverlay() {
    closeOverlay();
    overlay = el('div', { class: 'player-overlay' });
    overlay.append(
      el('h2', { text: 'No se pudo reproducir el video' }),
      el('p', { text: 'Puede que el servidor esté ocupado (demasiadas transcodificaciones) o que el archivo no esté disponible. Inténtalo de nuevo.' }));
    const retry = el('button', { class: 'btn primary', type: 'button', text: 'Reintentar' });
    retry.addEventListener('click', () => { closeOverlay(); loadStream(currentPosition()); });
    const back = el('button', { class: 'btn ghost', type: 'button', text: 'Volver' });
    back.addEventListener('click', goBack);
    overlay.append(el('div', { class: 'actions' }, retry, back));
    playerRoot.append(overlay);
    wakeControls();
  }

  function buildFatal(message, itemId) {
    const back = el('a', { class: 'btn primary', href: '#/home', text: 'Ir al inicio' });
    const retry = el('a', { class: 'btn ghost', href: `#/player/${itemId}`, text: 'Reintentar', onclick: () => location.reload() });
    return el('div', { class: 'player-root' },
      el('div', { class: 'player-overlay' },
        el('h2', { text: 'No se pudo cargar el video' }),
        el('p', { text: message }),
        el('div', { class: 'actions' }, back, retry)));
  }

  /* ------------------------------------------------------------ */
  /* Controls behaviour                                             */
  /* ------------------------------------------------------------ */

  function togglePlay() {
    closeOverlayIfEnded();
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  }

  function closeOverlayIfEnded() {
    if (overlay && video.ended) { closeOverlay(); }
  }

  function toggleMute() {
    video.muted = !video.muted;
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      (playerRoot.requestFullscreen ? playerRoot.requestFullscreen() : Promise.reject())
        .catch(() => {});
    }
  }

  function goBack() {
    // Mesh episodes have no local show page to return to, so fall back to the
    // remote item's detail screen.
    if (item.type === 'episode' && item.show && !isMesh) location.hash = `#/show/${slugify(item.show)}`;
    else location.hash = `#/item/${item.id}`;
  }

  playBtn.addEventListener('click', togglePlay);
  rewindBtn.addEventListener('click', () => skip(-SKIP_SECONDS));
  forwardBtn.addEventListener('click', () => skip(SKIP_SECONDS));
  muteBtn.addEventListener('click', toggleMute);
  fsBtn.addEventListener('click', toggleFullscreen);
  backBtn.addEventListener('click', goBack);

  volumeSlider.addEventListener('input', () => {
    const v = parseFloat(volumeSlider.value);
    video.volume = Number.isFinite(v) ? v : 1;
    video.muted = video.volume === 0;
  });

  qualityBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = qualityMenu.hidden;
    qualityMenu.hidden = !open;
    qualityBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  playerRoot.addEventListener('click', () => {
    if (!qualityMenu.hidden) {
      qualityMenu.hidden = true;
      qualityBtn.setAttribute('aria-expanded', 'false');
    }
  });

  // Click on the video toggles play; double click toggles fullscreen.
  let clickTimer = null;
  video.addEventListener('click', () => {
    if (clickTimer) return;
    clickTimer = setTimeout(() => { clickTimer = null; togglePlay(); }, 220);
  });
  video.addEventListener('dblclick', () => {
    if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
    toggleFullscreen();
  });

  document.addEventListener('fullscreenchange', updateFsIcon);

  /* --- seek bar scrubbing ------------------------------------- */

  function fractionFromEvent(e) {
    const rect = seekTrack.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  }

  function moveBubble(fraction) {
    const total = totalDuration();
    seekBubble.textContent = formatTime(fraction * total);
    seekBubble.style.left = `${(fraction * 100).toFixed(2)}%`;
  }

  seek.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    state.scrubbing = true;
    seek.classList.add('scrubbing');
    try { seek.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    state.scrubFraction = fractionFromEvent(e);
    moveBubble(state.scrubFraction);
    updateTimeline();
  });

  seek.addEventListener('pointermove', (e) => {
    const fraction = fractionFromEvent(e);
    moveBubble(fraction);
    if (state.scrubbing) {
      state.scrubFraction = fraction;
      updateTimeline();
    }
  });

  const endScrub = (e) => {
    if (!state.scrubbing) return;
    state.scrubbing = false;
    seek.classList.remove('scrubbing');
    state.scrubFraction = fractionFromEvent(e);
    closeOverlayIfEnded();
    seekTo(state.scrubFraction * totalDuration());
  };
  seek.addEventListener('pointerup', endScrub);
  seek.addEventListener('pointercancel', () => {
    state.scrubbing = false;
    seek.classList.remove('scrubbing');
  });

  /* --- auto-hide controls -------------------------------------- */

  let hideTimer = null;

  function wakeControls() {
    playerRoot.classList.remove('idle');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!video.paused && !state.scrubbing && qualityMenu.hidden && !overlay) {
        playerRoot.classList.add('idle');
      }
    }, HIDE_CONTROLS_MS);
  }

  playerRoot.addEventListener('pointermove', wakeControls);
  playerRoot.addEventListener('pointerdown', wakeControls);

  /* --- keyboard shortcuts --------------------------------------- */

  function onKeyDown(e) {
    if (state.destroyed) return;
    // Do not hijack typing into inputs (volume slider handles its own keys).
    if (e.target && e.target.tagName === 'INPUT') {
      wakeControls();
      return;
    }
    switch (e.key) {
      case ' ':
      case 'k':
      case 'K':
        e.preventDefault();
        togglePlay();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        skip(-SKIP_SECONDS);
        break;
      case 'ArrowRight':
        e.preventDefault();
        skip(SKIP_SECONDS);
        break;
      case 'f':
      case 'F':
        e.preventDefault();
        toggleFullscreen();
        break;
      case 'm':
      case 'M':
        e.preventDefault();
        toggleMute();
        break;
      case 'Escape':
        // With the Fullscreen API active, Escape exits fullscreen natively;
        // otherwise it leaves the player.
        if (!document.fullscreenElement) {
          if (!qualityMenu.hidden) {
            qualityMenu.hidden = true;
            qualityBtn.setAttribute('aria-expanded', 'false');
          } else {
            goBack();
          }
        }
        break;
      default:
        break;
    }
    wakeControls();
  }
  document.addEventListener('keydown', onKeyDown);

  /* ------------------------------------------------------------ */
  /* Next episode (series only)                                     */
  /* ------------------------------------------------------------ */

  // Next-episode chaining relies on the local show index, which does not know
  // about remote catalogs, so it is disabled for mesh items.
  if (item.type === 'episode' && item.show && !isMesh) {
    api.show(slugify(item.show)).then((show) => {
      if (state.destroyed) return;
      const flat = [];
      for (const season of show.seasons || []) {
        for (const ep of season.episodes || []) flat.push(ep);
      }
      flat.sort((a, b) => ((a.season || 0) - (b.season || 0)) || ((a.episode || 0) - (b.episode || 0)));
      const idx = flat.findIndex((ep) => ep.id === item.id);
      if (idx >= 0 && idx + 1 < flat.length) {
        state.next = flat[idx + 1];
        nextBtn.hidden = false;
        nextBtn.title = `Siguiente: ${state.next.title || ''}`;
      }
    }).catch(() => { /* no next-episode button */ });
  }

  nextBtn.addEventListener('click', () => {
    saveNow();
    location.hash = `#/player/${state.next.id}?t=0`;
  });

  /* ------------------------------------------------------------ */
  /* Start playback                                                 */
  /* ------------------------------------------------------------ */

  let startAt = 0;
  const tParam = query ? query.get('t') : null;
  if (tParam != null) {
    const t = parseFloat(tParam);
    if (Number.isFinite(t) && t > 0) startAt = t;
  } else {
    // No explicit start: auto-resume if the profile left this half-watched.
    const resume = Number(item.resumePosition);
    const dur = Number(item.duration);
    if (Number.isFinite(resume) && resume > 10 && dur > 0 && resume < dur * 0.92) {
      startAt = resume;
    }
  }

  updatePlayIcon();
  updateMuteIcon();
  updateFsIcon();
  updateQualityUI();
  updateTimeline();
  wakeControls();
  loadStream(startAt);

  /* ------------------------------------------------------------ */
  /* Cleanup                                                        */
  /* ------------------------------------------------------------ */

  return function cleanup() {
    state.destroyed = true;
    clearInterval(saveTimer);
    clearTimeout(hideTimer);
    if (clickTimer) clearTimeout(clickTimer);
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('fullscreenchange', updateFsIcon);
    window.removeEventListener('pagehide', onPageHide);
    if (!video.ended) saveNow();
    try {
      video.pause();
      // Dropping the source closes the connection so the server can kill
      // any ffmpeg process attached to it.
      video.removeAttribute('src');
      video.load();
    } catch { /* ignore */ }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
}
