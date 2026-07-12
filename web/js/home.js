// home.js — landing screen: featured hero plus horizontal library rows.

import { api, thumbUrl } from './api.js';
import { getProfile } from './state.js';
import {
  el, icon, spinner, errorState, emptyState, createRow,
  formatDuration, categoryLabel,
} from './ui.js';

function buildHero(item) {
  const hero = el('section', { class: 'hero', 'aria-label': 'Destacado' });
  hero.style.backgroundImage = `url("${thumbUrl(item.id)}")`;

  const kicker = item.type === 'episode' && item.show
    ? 'Serie destacada'
    : `${categoryLabel(item.category) || 'Destacado'}`;

  const titleText = item.type === 'episode' && item.show
    ? item.show
    : (item.metaTitle || item.title || '');
  const metaParts = [];
  if (item.type === 'episode' && Number.isFinite(item.season) && Number.isFinite(item.episode)) {
    metaParts.push(`T${item.season} E${item.episode} · ${item.metaTitle || item.title || ''}`);
  }
  const year = item.metaYear || item.year;
  if (year) metaParts.push(String(year));
  const dur = formatDuration(item.duration);
  if (dur) metaParts.push(dur);
  // Genres arrive either as a summary field (first two) or nested under meta.
  const genres = (item.meta && Array.isArray(item.meta.genres) && item.meta.genres)
    || (Array.isArray(item.genres) ? item.genres : null);
  if (genres && genres.length) metaParts.push(genres.slice(0, 2).filter(Boolean).join(' · '));

  const playBtn = el('a', { class: 'btn primary', href: `#/player/${item.id}` });
  playBtn.append(icon('play'), 'Reproducir');
  const infoBtn = el('a', { class: 'btn', href: `#/item/${item.id}` });
  infoBtn.append(icon('info'), 'Más información');

  hero.append(el('div', { class: 'hero-content' },
    el('p', { class: 'hero-kicker', text: kicker }),
    el('h1', { class: 'hero-title', text: titleText }),
    el('p', { class: 'hero-meta', text: metaParts.join(' · ') }),
    el('div', { class: 'hero-actions' }, playBtn, infoBtn)));
  return hero;
}

export async function render(root) {
  const profile = getProfile();
  root.append(spinner());

  let data;
  try {
    data = await api.library(profile.id);
  } catch (err) {
    root.innerHTML = '';
    root.append(el('div', { class: 'view' }, errorState(err.message, () => {
      root.innerHTML = '';
      render(root);
    })));
    return;
  }

  root.innerHTML = '';
  const rows = (data && Array.isArray(data.rows) ? data.rows : [])
    .filter((row) => Array.isArray(row.items) && row.items.length > 0);

  if (!rows.length) {
    const scanBtn = el('button', { class: 'btn primary', type: 'button' }, 'Buscar contenido ahora');
    scanBtn.addEventListener('click', async () => {
      scanBtn.disabled = true;
      scanBtn.textContent = 'Escaneando…';
      try { await api.scan(); } catch { /* the settings screen shows details */ }
      setTimeout(() => {
        root.innerHTML = '';
        render(root);
      }, 4000);
    });
    root.append(el('div', { class: 'view' },
      emptyState('📀', 'Tu biblioteca está vacía',
        'Conecta un disco USB con tus videos para empezar. RomeFlix lo detectará y catalogará automáticamente.',
        scanBtn,
        el('a', { class: 'btn ghost', href: '#/settings', text: 'Ir a Ajustes' }))));
    return;
  }

  const container = el('div', { class: 'view full-bleed' });

  // Hero: a random playable item from "recent" (fallback: first usable row).
  const heroRow = rows.find((r) => r.key === 'recent') || rows[0];
  const heroPool = heroRow.items.filter((i) => i.type !== 'show');
  if (heroPool.length) {
    const heroItem = heroPool[Math.floor(Math.random() * heroPool.length)];
    container.append(buildHero(heroItem));
  } else {
    container.append(el('div', { style: `height:var(--header-h)` }));
  }

  const rowsBox = el('div', { class: 'rows' });
  for (const row of rows) rowsBox.append(createRow(row));
  container.append(rowsBox);

  root.append(container);
}
