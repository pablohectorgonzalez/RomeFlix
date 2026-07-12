// detail.js — item detail page: artwork, metadata and play/resume actions.

import { api, thumbUrl, posterUrl, backdropUrl, isMeshId } from './api.js';
import { getProfile } from './state.js';
import {
  el, icon, spinner, errorState,
  formatDuration, formatTime, formatBytes, resolutionLabel, categoryLabel, slugify,
} from './ui.js';

export async function render(root, params) {
  const id = params[0];
  const profile = getProfile();
  root.append(spinner());

  let item;
  try {
    item = await api.item(id, profile.id);
  } catch (err) {
    root.innerHTML = '';
    root.append(el('div', { class: 'view' }, errorState(err.message, () => {
      root.innerHTML = '';
      render(root, params);
    })));
    return;
  }

  root.innerHTML = '';
  document.title = `RomeFlix — ${item.title || 'Detalle'}`;

  const isMesh = isMeshId(item.id);
  // Enriched TMDB metadata, when present. Everything below tolerates its
  // absence and falls back to the raw scanned fields.
  const meta = item.meta && typeof item.meta === 'object' && item.meta.status === 'ok'
    ? item.meta : null;
  const view = el('div', { class: 'view full-bleed' });

  const backdrop = el('div', { class: 'detail-backdrop' });
  // Remote (mesh) items have no local backdrop endpoint; reuse their thumb.
  const backdropSrc = isMesh ? thumbUrl(item.id) : backdropUrl(item.id);
  backdrop.style.backgroundImage = `url("${backdropSrc}")`;
  view.append(backdrop);

  const backLink = el('a', { class: 'back-link', href: '#/home' });
  backLink.append(icon('back'), 'Volver');
  backLink.addEventListener('click', (e) => {
    if (history.length > 1) {
      e.preventDefault();
      history.back();
    }
  });
  view.append(backLink);

  const body = el('div', { class: 'detail-body' });

  const posterBox = el('div', { class: 'detail-poster' });
  const posterImg = el('img', { alt: '', src: posterUrl(item.id), loading: 'lazy', decoding: 'async' });
  posterImg.addEventListener('error', () => { posterBox.remove(); });
  posterBox.append(posterImg);
  body.append(posterBox);

  const info = el('div', { class: 'detail-info' });
  const displayTitle = (meta && meta.title) || item.title || 'Sin título';
  info.append(el('h1', { class: 'detail-title', text: displayTitle }));

  const chips = el('div', { class: 'meta-chips' });
  if (item.type === 'episode' && Number.isFinite(item.season) && Number.isFinite(item.episode)) {
    chips.append(el('span', { class: 'chip accent', text: `T${item.season} · E${item.episode}` }));
  }
  const displayYear = (meta && meta.year) || item.year;
  if (displayYear) chips.append(el('span', { class: 'chip', text: String(displayYear) }));
  const rating = meta && Number(meta.tmdbRating);
  if (Number.isFinite(rating) && rating > 0) {
    // Label the rating by its source: MyAnimeList (jikan) reports on a 0–10
    // scale just like TMDB, so tell the user which one they are looking at.
    const src = (item.meta && item.meta.source) || item.metaSource;
    const ratingLabel = src === 'mal' ? 'MAL' : src === 'anilist' ? 'AniList' : 'TMDB';
    chips.append(el('span', { class: 'chip rating', text: `${ratingLabel} ★ ${rating.toFixed(1)}` }));
  }
  const dur = formatDuration(item.duration);
  if (dur) chips.append(el('span', { class: 'chip', text: dur }));
  const res = resolutionLabel(item);
  if (res) chips.append(el('span', { class: 'chip', text: res }));
  const cat = categoryLabel(item.category);
  if (cat) chips.append(el('span', { class: 'chip', text: cat }));
  if (item.vcodec) chips.append(el('span', { class: 'chip', text: String(item.vcodec).toUpperCase() }));
  info.append(chips);

  // Genres row (chips) and synopsis paragraph — only when enriched.
  if (meta && Array.isArray(meta.genres) && meta.genres.length) {
    const genresRow = el('div', { class: 'meta-chips genres' });
    for (const g of meta.genres.filter(Boolean)) genresRow.append(el('span', { class: 'chip', text: g }));
    info.append(genresRow);
  }
  if (meta && meta.overview) {
    info.append(el('p', { class: 'detail-overview', text: meta.overview }));
  }

  // Resume information (server provides resumePosition when ?profile= is set).
  const resume = Number(item.resumePosition);
  const duration = Number(item.duration);
  const canResume = Number.isFinite(resume) && resume > 10
    && Number.isFinite(duration) && duration > 0 && resume < duration * 0.92;

  if (canResume) {
    const pct = Math.round((resume / duration) * 100);
    info.append(el('div', { class: 'detail-progress' },
      el('div', { class: 'bar' }, el('div', { style: `width:${pct}%` })),
      el('p', { text: `Llevas visto el ${pct} % (${formatTime(resume)} de ${formatTime(duration)})` })));
  }

  const actions = el('div', { class: 'detail-actions' });
  if (canResume) {
    const resumeBtn = el('a', { class: 'btn primary', href: `#/player/${item.id}?t=${Math.floor(resume)}` });
    resumeBtn.append(icon('play'), `Reanudar desde ${formatTime(resume)}`);
    const restartBtn = el('a', { class: 'btn', href: `#/player/${item.id}?t=0` });
    restartBtn.append(icon('refresh'), 'Desde el principio');
    actions.append(resumeBtn, restartBtn);
  } else {
    const playBtn = el('a', { class: 'btn primary', href: `#/player/${item.id}?t=0` });
    playBtn.append(icon('play'), 'Reproducir');
    actions.append(playBtn);
  }
  // The "whole series" link points at the local show index, which has no entry
  // for a remote (mesh) episode, so it is only offered for local items.
  if (item.type === 'episode' && item.show && !isMesh) {
    actions.append(el('a', { class: 'btn ghost', href: `#/show/${slugify(item.show)}`, text: `Ver la serie completa` }));
  }
  info.append(actions);

  if (isMesh) {
    info.append(el('p', { class: 'detail-file', text: `Compartido en la red por ${item.nodeName || 'otro nodo'}` }));
  }

  const fileBits = [];
  if (item.container) fileBits.push(item.container);
  if (item.width && item.height) fileBits.push(`${item.width}×${item.height}`);
  // Local items carry `size`; remote catalog entries carry `length`.
  const bytes = Number.isFinite(item.size) ? item.size : Number(item.length);
  if (Number.isFinite(bytes) && bytes > 0) fileBits.push(formatBytes(bytes));
  if (fileBits.length) {
    info.append(el('p', { class: 'detail-file', text: `Archivo: ${fileBits.join(' · ')}` }));
  }

  // Manual match correction — only for local películas/series, the sole
  // categories RomeFlix ever sends to TMDB (privacy).
  // Only when enrichment actually ran (item.meta present) — a default-OFF / no-key
  // install shows no new control and behaves exactly like before.
  if (!isMesh && item.meta && (item.category === 'movies' || item.category === 'shows')) {
    info.append(buildMatchControl(item, meta));
  }

  body.append(info);
  view.append(body);
  root.append(view);
}

/**
 * Collapsible "¿Coincidencia incorrecta?" control. Opening it searches TMDB
 * (api.matches) and lets the user pick a different title (api.setMetadata) or
 * remove the assigned metadata entirely. All failures surface inline; nothing
 * here runs unless the user opens the panel.
 */
function buildMatchControl(item, meta) {
  const wrap = el('div', { class: 'match-control' });
  const toggle = el('button', { class: 'match-toggle', type: 'button', 'aria-expanded': 'false' },
    '¿Coincidencia incorrecta?');
  const panel = el('div', { class: 'match-panel', hidden: '' });
  wrap.append(toggle, panel);

  let built = false;
  toggle.addEventListener('click', () => {
    const open = panel.hidden;
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && !built) {
      built = true;
      buildMatchPanel(item, meta, panel);
    }
  });
  return wrap;
}

function buildMatchPanel(item, meta, panel) {
  const form = el('form', { class: 'match-search' });
  const input = el('input', {
    type: 'text',
    value: item.show || item.title || '',
    placeholder: 'Buscar en TMDB…',
    'aria-label': 'Buscar título en TMDB',
  });
  const searchBtn = el('button', { class: 'btn small primary', type: 'submit' }, 'Buscar');
  form.append(input, searchBtn);

  const note = el('p', { class: 'match-note', role: 'status' });
  const results = el('div', { class: 'match-results' });
  panel.append(form, note, results);

  async function runSearch() {
    const q = input.value.trim();
    if (!q) return;
    results.innerHTML = '';
    note.textContent = 'Buscando…';
    searchBtn.disabled = true;
    let data;
    try {
      data = await api.matches(item.id, q);
    } catch (err) {
      note.textContent = err.message || 'No se pudo buscar.';
      searchBtn.disabled = false;
      return;
    }
    searchBtn.disabled = false;
    const candidates = data && Array.isArray(data.candidates) ? data.candidates : [];
    if (!candidates.length) {
      note.textContent = 'Sin resultados. Prueba con otro título.';
      return;
    }
    note.textContent = '';
    for (const c of candidates) results.append(candidateRow(item, c, note));
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch();
  });

  // Offer removal only when there is metadata to remove.
  if (item.meta && typeof item.meta === 'object' && item.meta.source) {
    const clearBtn = el('button', { class: 'btn small ghost', type: 'button', style: 'margin-top:12px' },
      'Quitar metadatos');
    clearBtn.addEventListener('click', async () => {
      clearBtn.disabled = true;
      note.textContent = 'Quitando metadatos…';
      try {
        await api.setMetadata(item.id, { clear: true });
        note.textContent = 'Metadatos quitados. Actualizando…';
        setTimeout(() => location.reload(), 700);
      } catch (err) {
        note.textContent = err.message || 'No se pudo quitar.';
        clearBtn.disabled = false;
      }
    });
    panel.append(clearBtn);
  }

  runSearch();
}

function candidateRow(item, candidate, note) {
  const row = el('button', { class: 'match-candidate', type: 'button' });

  const thumb = el('div', { class: 'match-cand-thumb' });
  if (candidate.posterUrl) {
    const img = el('img', { src: candidate.posterUrl, alt: '', loading: 'lazy', decoding: 'async' });
    img.addEventListener('error', () => img.remove());
    thumb.append(img);
  }

  const year = candidate.year ? ` (${candidate.year})` : '';
  const infoBox = el('div', { class: 'match-cand-info' },
    el('h4', { text: `${candidate.title || 'Sin título'}${year}` }),
    el('p', { text: candidate.overview || '' }));

  row.append(thumb, infoBox);
  row.addEventListener('click', async () => {
    note.textContent = 'Aplicando…';
    try {
      await api.setMetadata(item.id, { tmdbId: candidate.tmdbId, type: candidate.type });
      note.textContent = 'Aplicado. Actualizando…';
      setTimeout(() => location.reload(), 700);
    } catch (err) {
      note.textContent = err.message || 'No se pudo aplicar.';
    }
  });
  return row;
}
