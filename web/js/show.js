// show.js — series page: seasons tabs and episode list with progress.

import { api, thumbUrl, posterUrl } from './api.js';
import { getProfile } from './state.js';
import {
  el, icon, spinner, errorState,
  formatDuration, progressFraction, ICONS,
} from './ui.js';

export async function render(root, params) {
  const slug = params[0];
  const profile = getProfile();
  root.append(spinner());

  let show;
  let progressMap = {};
  try {
    [show, progressMap] = await Promise.all([
      api.show(slug),
      api.progressMap(profile.id).catch(() => ({})),
    ]);
  } catch (err) {
    root.innerHTML = '';
    root.append(el('div', { class: 'view' }, errorState(err.message, () => {
      root.innerHTML = '';
      render(root, params);
    })));
    return;
  }

  root.innerHTML = '';
  document.title = `RomeFlix — ${show.title || 'Serie'}`;

  const seasons = (Array.isArray(show.seasons) ? show.seasons : [])
    .filter((s) => Array.isArray(s.episodes) && s.episodes.length)
    .sort((a, b) => (a.season || 0) - (b.season || 0));

  const view = el('div', { class: 'view' });

  const backLink = el('a', { class: 'btn ghost', href: '#/home', style: 'margin-bottom:18px' });
  backLink.append(icon('back'), 'Volver');
  backLink.addEventListener('click', (e) => {
    if (history.length > 1) {
      e.preventDefault();
      history.back();
    }
  });
  view.append(backLink);

  view.append(el('h1', { class: 'view-title', text: show.title || 'Serie' }));

  const totalEpisodes = seasons.reduce((sum, s) => sum + s.episodes.length, 0);
  view.append(el('p', {
    style: 'color:var(--text-dim);margin:-14px 0 8px',
    text: `${seasons.length} temporada${seasons.length === 1 ? '' : 's'} · ${totalEpisodes} episodio${totalEpisodes === 1 ? '' : 's'}`,
  }));

  if (!seasons.length) {
    view.append(el('div', { class: 'empty-state' },
      el('div', { class: 'emoji', 'aria-hidden': 'true', text: '📺' }),
      el('h2', { text: 'Sin episodios' }),
      el('p', { text: 'No encontramos episodios de esta serie. Puede que el disco esté desconectado.' })));
    root.append(view);
    return;
  }

  // "Continue" shortcut: first episode that is unfinished (< 92 % watched).
  const flat = [];
  for (const s of seasons) {
    const eps = [...s.episodes].sort((a, b) => (a.episode || 0) - (b.episode || 0));
    for (const ep of eps) flat.push(ep);
  }
  const nextUp = flat.find((ep) => progressFraction(progressMap[ep.id], ep.duration) < 0.92) || flat[0];
  if (nextUp) {
    const started = progressFraction(progressMap[nextUp.id], nextUp.duration) > 0.01;
    const cta = el('a', { class: 'btn primary', href: `#/player/${nextUp.id}`, style: 'margin-top:8px' });
    cta.append(icon('play'),
      `${started ? 'Continuar' : 'Reproducir'} · T${nextUp.season ?? 1} E${nextUp.episode ?? 1}`);
    view.append(cta);
  }

  // Series-level TMDB metadata: poster, genres and overview. Every field is
  // optional — when the show carries no meta the header simply isn't rendered.
  const meta = show.meta && typeof show.meta === 'object' ? show.meta : null;
  const genres = meta && Array.isArray(meta.genres) ? meta.genres.filter(Boolean) : [];
  const overview = meta && meta.overview ? String(meta.overview) : '';
  const artEp = flat.find((ep) => ep.meta && ep.meta.poster);
  if (overview || genres.length || artEp) {
    const header = el('div', { class: 'show-meta' });
    if (artEp) {
      const posterBox = el('div', { class: 'show-poster' });
      const img = el('img', { src: posterUrl(artEp.id), alt: '', loading: 'lazy', decoding: 'async' });
      img.addEventListener('error', () => posterBox.remove());
      posterBox.append(img);
      header.append(posterBox);
    }
    const textBox = el('div', { class: 'show-meta-info' });
    if (genres.length) {
      const row = el('div', { class: 'meta-chips genres' });
      for (const g of genres) row.append(el('span', { class: 'chip', text: g }));
      textBox.append(row);
    }
    if (overview) textBox.append(el('p', { class: 'show-overview', text: overview }));
    header.append(textBox);
    view.append(header);
  }

  const tabs = el('div', { class: 'season-tabs', role: 'tablist', 'aria-label': 'Temporadas' });
  const listBox = el('div', { class: 'episode-list' });
  view.append(tabs, listBox);

  let activeSeason = nextUp && Number.isFinite(nextUp.season)
    ? seasons.findIndex((s) => s.season === nextUp.season)
    : 0;
  if (activeSeason < 0) activeSeason = 0;

  function episodeRow(ep) {
    const fraction = progressFraction(progressMap[ep.id], ep.duration);
    const watched = fraction >= 0.92;

    const row = el('a', {
      class: 'episode',
      href: `#/player/${ep.id}`,
      'aria-label': `Reproducir episodio ${ep.episode ?? ''}: ${ep.title || ''}`,
    });

    row.append(el('div', { class: 'episode-num', 'aria-hidden': 'true', text: String(ep.episode ?? '·') }));

    const thumb = el('div', { class: 'episode-thumb' });
    const img = el('img', { loading: 'lazy', decoding: 'async', alt: '', draggable: 'false', src: thumbUrl(ep.id) });
    img.addEventListener('error', () => img.remove());
    thumb.append(img);
    const badge = el('div', { class: 'play-badge', 'aria-hidden': 'true' });
    badge.innerHTML = ICONS.play;
    thumb.append(badge);
    if (fraction > 0.01 && !watched) {
      thumb.append(el('div', { class: 'progress-track', 'aria-hidden': 'true' },
        el('div', { class: 'progress-fill', style: `width:${(fraction * 100).toFixed(1)}%` })));
    }
    row.append(thumb);

    const metaBits = [formatDuration(ep.duration)];
    if (ep.year) metaBits.push(String(ep.year));
    const epTitle = (ep.meta && ep.meta.episodeTitle) || ep.title || `Episodio ${ep.episode ?? ''}`;
    row.append(el('div', { class: 'episode-info' },
      el('h3', { text: epTitle }),
      el('p', { text: metaBits.filter(Boolean).join(' · ') })));

    if (watched) row.append(el('span', { class: 'watched-badge', text: '✓ Visto' }));
    return row;
  }

  function drawSeason() {
    listBox.innerHTML = '';
    const season = seasons[activeSeason];
    const eps = [...season.episodes].sort((a, b) => (a.episode || 0) - (b.episode || 0));
    for (const ep of eps) listBox.append(episodeRow(ep));
  }

  function drawTabs() {
    tabs.innerHTML = '';
    seasons.forEach((s, idx) => {
      const tab = el('button', {
        class: `season-tab${idx === activeSeason ? ' active' : ''}`,
        type: 'button',
        role: 'tab',
        'aria-selected': idx === activeSeason ? 'true' : 'false',
        text: s.seasonName || `Temporada ${s.season ?? idx + 1}`,
      });
      tab.addEventListener('click', () => {
        activeSeason = idx;
        drawTabs();
        drawSeason();
      });
      tabs.append(tab);
    });
    // A single season needs no tab bar.
    tabs.hidden = seasons.length <= 1;
  }

  drawTabs();
  drawSeason();
  root.append(view);
}
