// ui.js — DOM helpers, formatting utilities and shared components (cards, rows).

import { thumbUrl, posterUrl } from './api.js';

/* ------------------------------------------------------------------ */
/* DOM helpers                                                         */
/* ------------------------------------------------------------------ */

/**
 * Create an element. Attribute keys starting with "on" and holding a
 * function become event listeners; "class"/"text"/"html" are shortcuts.
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2), value);
    } else node.setAttribute(key, String(value));
  }
  for (const child of children) {
    if (child == null) continue;
    node.append(child);
  }
  return node;
}

/** Inline SVG icons (24x24 viewBox, currentColor). */
export const ICONS = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  chevronLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 19l-7-7 7-7"/></svg>',
  chevronRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  rewind10: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6"/><text x="8.6" y="16.4" font-size="7.5" font-weight="bold" fill="currentColor" stroke="none" font-family="system-ui,sans-serif">10</text></svg>',
  forward10: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5V2l5 4-5 4V7a6 6 0 1 0 6 6"/><text x="8.6" y="16.4" font-size="7.5" font-weight="bold" fill="currentColor" stroke="none" font-family="system-ui,sans-serif">10</text></svg>',
  volume: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16.5 12a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"/><path d="M14 3.8v2.1a6.5 6.5 0 0 1 0 12.2v2.1a8.5 8.5 0 0 0 0-16.4z"/></svg>',
  muted: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16 9l5 5m0-5l-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>',
  fullscreen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  exitFullscreen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5v14l9-7zM17 5h2v14h-2z"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5"/></svg>',
  drive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M5 13l2.2-7.1A2 2 0 0 1 9.1 4.5h5.8a2 2 0 0 1 1.9 1.4L19 13"/><path d="M16.5 16.5h.01M13 16.5h.01"/></svg>',
  server: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5"/></svg>',
  mesh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="6" r="2.4"/><circle cx="19" cy="6" r="2.4"/><circle cx="12" cy="18" r="2.4"/><path d="M6.9 7.4l4 8.4M17.1 7.4l-4 8.4M7.3 6h9.4"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.7l7.4-4.4M8.3 13.3l7.4 4.4"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7 0l2.5-2.5a5 5 0 0 0-7-7L11 5"/><path d="M14 11a5 5 0 0 0-7 0L4.5 13.5a5 5 0 0 0 7 7L13 19"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
};

export function icon(name, className = 'icon') {
  const span = el('span', { class: className, 'aria-hidden': 'true' });
  span.innerHTML = ICONS[name] || '';
  return span;
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

/** "1 h 52 min" | "52 min" | "45 s" */
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  if (m > 0) return `${m} min`;
  return `${total} s`;
}

/** Clock-style time: "1:04:22" or "04:22". */
export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = value >= 100 || unit === 0 ? 0 : 1;
  return `${value.toLocaleString('es-ES', { maximumFractionDigits: digits })} ${units[unit]}`;
}

export function resolutionLabel(item) {
  const h = item && item.height;
  if (!Number.isFinite(h) || h <= 0) return '';
  if (h >= 2000) return '4K';
  if (h >= 1030) return `${h}p`;
  return `${h}p`;
}

const CATEGORY_LABELS = {
  movies: 'Películas',
  shows: 'Series',
  home: 'Videos familiares',
};

export function categoryLabel(category) {
  if (!category) return '';
  if (CATEGORY_LABELS[category]) return CATEGORY_LABELS[category];
  return category.charAt(0).toUpperCase() + category.slice(1);
}

/** URL-safe slug matching the server's ^[a-z0-9-]+$ show slugs. */
export function slugify(text) {
  const slug = String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  // Match the server scanner's fallback so client-built show links stay valid.
  return slug || 'sin-titulo';
}

/**
 * Watched fraction (0..1) for an item, tolerant to different shapes:
 * a bare number (fraction or seconds), or { position, duration }.
 */
export function progressFraction(progress, itemDuration) {
  if (progress == null) return 0;
  let fraction = 0;
  if (typeof progress === 'number') {
    fraction = progress <= 1 ? progress : (itemDuration ? progress / itemDuration : 0);
  } else if (typeof progress === 'object') {
    const pos = Number(progress.position);
    const dur = Number(progress.duration) || Number(itemDuration);
    if (Number.isFinite(pos) && dur > 0) fraction = pos / dur;
  }
  if (!Number.isFinite(fraction)) return 0;
  return Math.min(1, Math.max(0, fraction));
}

/* ------------------------------------------------------------------ */
/* Shared components                                                   */
/* ------------------------------------------------------------------ */

export function spinner() {
  return el('div', { class: 'spinner', role: 'status', 'aria-label': 'Cargando…' });
}

export function emptyState(emoji, title, text, ...actions) {
  const box = el('div', { class: 'empty-state' },
    el('div', { class: 'emoji', 'aria-hidden': 'true', text: emoji }),
    el('h2', { text: title }),
    el('p', { text: text }));
  if (actions.length) box.append(el('div', { class: 'actions' }, ...actions));
  return box;
}

export function errorState(message, onRetry) {
  const retry = el('button', { class: 'btn primary', type: 'button', onclick: onRetry }, 'Reintentar');
  return emptyState('📡', 'Algo salió mal', message || 'No se pudo conectar con el servidor.', retry);
}

function cardPlaceholder(item, emoji) {
  return el('div', { class: 'card-placeholder' },
    el('span', { 'aria-hidden': 'true', text: emoji }),
    el('span', { class: 'ph-title', text: item.title || '' }));
}

/**
 * Media card used in rows and grids.
 * Show cards (type "show", id "show:<slug>") link to the show page and use
 * a placeholder poster (shows have no thumbnail endpoint of their own).
 */
export function createCard(item) {
  const isShow = item.type === 'show';
  const href = isShow
    ? `#/show/${item.id.startsWith('show:') ? item.id.slice(5) : slugify(item.title)}`
    : `#/item/${item.id}`;

  // Prefer the TMDB title when the item carries enriched metadata (metaTitle);
  // everything degrades to the raw filename-derived title when meta is absent.
  let titleText = item.metaTitle || item.title || 'Sin título';
  let metaText;
  if (isShow) {
    const n = Number(item.itemCount);
    metaText = Number.isFinite(n) && n > 0 ? `${n} episodio${n === 1 ? '' : 's'}` : 'Serie';
  } else if (item.type === 'episode' && item.show) {
    titleText = item.show;
    const se = Number.isFinite(item.season) && Number.isFinite(item.episode)
      ? `T${item.season} E${item.episode} · ` : '';
    metaText = `${se}${item.metaTitle || item.title || ''}`;
  } else {
    metaText = [item.metaYear || item.year, formatDuration(item.duration)].filter(Boolean).join(' · ');
  }

  const isMesh = typeof item.id === 'string' && item.id.startsWith('mesh:');

  const card = el('a', { class: 'card', href, 'aria-label': titleText });
  const thumbWrap = el('div', { class: 'card-thumb' });

  if (isShow) {
    // Show cards have no thumbnail endpoint of their own. When the series meta
    // carries a representative episode (posterItemId) resolve its AniList/TMDB
    // poster; otherwise fall back to the placeholder. thumbUrl(item.id) would be
    // wrong here — item.id is "show:<slug>", not a streamable item id.
    if (item.meta && item.meta.posterItemId) {
      const img = el('img', {
        loading: 'lazy',
        decoding: 'async',
        alt: '',
        draggable: 'false',
        src: posterUrl(item.meta.posterItemId),
      });
      img.addEventListener('error', () => {
        img.remove();
        thumbWrap.prepend(cardPlaceholder(item, '📺'));
      });
      thumbWrap.append(img);
    } else {
      thumbWrap.append(cardPlaceholder(item, '📺'));
    }
  } else if (item.hasThumb === false) {
    // Mesh entries advertise whether they carry a catalog thumbnail; skip the
    // request (and its 404) when we already know there is none.
    thumbWrap.append(cardPlaceholder(item, '🎬'));
  } else {
    const img = el('img', {
      loading: 'lazy',
      decoding: 'async',
      alt: '',
      draggable: 'false',
      src: thumbUrl(item.id),
    });
    img.addEventListener('error', () => {
      img.remove();
      thumbWrap.prepend(cardPlaceholder(item, '🎬'));
    });
    thumbWrap.append(img);
  }

  // Mesh cards carry a badge naming the origin node (item.nodeName).
  if (isMesh) {
    const badge = el('div', { class: 'card-node-badge', title: `Compartido por ${item.nodeName || 'otro nodo'}` });
    badge.innerHTML = ICONS.mesh;
    badge.append(el('span', { class: 'txt', text: item.nodeName || 'En la red' }));
    thumbWrap.append(badge);
  }

  // Rating badge (top-right of the thumbnail), only when enriched. Labelled by
  // source — MAL (MyAnimeList) or TMDB — both on the same 0–10 scale.
  // Show cards carry their rating on the series meta; episodes/movies on the
  // item itself. Source label logic below is shared (MAL / AniList / TMDB).
  const rating = Number(isShow && item.meta ? item.meta.tmdbRating : item.tmdbRating);
  if (Number.isFinite(rating) && rating > 0) {
    const src = (item.meta && item.meta.source) || item.metaSource;
    const ratingLabel = src === 'mal' ? 'MAL' : src === 'anilist' ? 'AniList' : 'TMDB';
    thumbWrap.append(el('div', { class: 'rating-badge', 'aria-label': `Valoración ${ratingLabel} ${rating.toFixed(1)}` },
      `${ratingLabel} ★ ${rating.toFixed(1)}`));
  }

  const fraction = progressFraction(item.progress, item.duration);
  if (fraction > 0.01) {
    thumbWrap.append(
      el('div', { class: 'progress-track', 'aria-hidden': 'true' },
        el('div', { class: 'progress-fill', style: `width:${(fraction * 100).toFixed(1)}%` })));
  }

  card.append(
    thumbWrap,
    el('h3', { class: 'card-title', text: titleText }),
    el('p', { class: 'card-meta', text: metaText || '' }));
  return card;
}

/** Horizontal row with arrow buttons and mouse drag-to-scroll. */
export function createRow(row) {
  const section = el('section', { class: 'row' });
  section.append(el('h2', { class: 'row-title', text: row.title || '' }));

  const track = el('div', { class: 'row-track' });
  for (const item of row.items) track.append(createCard(item));

  const left = el('button', { class: 'row-arrow left', type: 'button', 'aria-label': 'Desplazar a la izquierda' });
  left.innerHTML = ICONS.chevronLeft;
  const right = el('button', { class: 'row-arrow right', type: 'button', 'aria-label': 'Desplazar a la derecha' });
  right.innerHTML = ICONS.chevronRight;

  const wrap = el('div', { class: 'row-wrap' }, left, track, right);
  section.append(wrap);

  const page = () => Math.max(200, track.clientWidth * 0.9);
  left.addEventListener('click', () => track.scrollBy({ left: -page(), behavior: 'smooth' }));
  right.addEventListener('click', () => track.scrollBy({ left: page(), behavior: 'smooth' }));

  const updateArrows = () => {
    const max = track.scrollWidth - track.clientWidth;
    left.classList.toggle('hidden', track.scrollLeft <= 4);
    right.classList.toggle('hidden', track.scrollLeft >= max - 4);
  };
  track.addEventListener('scroll', updateArrows, { passive: true });
  // Initial state once the row is laid out.
  requestAnimationFrame(updateArrows);

  enableDragScroll(track);
  return section;
}

/** Mouse drag-to-scroll; suppresses the click that ends a drag. */
function enableDragScroll(track) {
  let pointerId = null;
  let startX = 0;
  let startScroll = 0;
  let dragged = false;

  track.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    pointerId = e.pointerId;
    startX = e.clientX;
    startScroll = track.scrollLeft;
    dragged = false;
  });

  track.addEventListener('pointermove', (e) => {
    if (pointerId === null || e.pointerId !== pointerId) return;
    const dx = e.clientX - startX;
    if (!dragged && Math.abs(dx) > 6) {
      dragged = true;
      track.classList.add('dragging');
      try { track.setPointerCapture(pointerId); } catch { /* ignore */ }
    }
    if (dragged) track.scrollLeft = startScroll - dx;
  });

  const finish = (e) => {
    if (pointerId === null || (e && e.pointerId !== pointerId)) return;
    pointerId = null;
    track.classList.remove('dragging');
  };
  track.addEventListener('pointerup', finish);
  track.addEventListener('pointercancel', finish);

  // Swallow the click generated at the end of a drag gesture.
  track.addEventListener('click', (e) => {
    if (dragged) {
      e.preventDefault();
      e.stopPropagation();
      dragged = false;
    }
  }, true);
}
