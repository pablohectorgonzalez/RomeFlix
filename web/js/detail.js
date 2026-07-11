// detail.js — item detail page: artwork, metadata and play/resume actions.

import { api, thumbUrl, posterUrl, isMeshId } from './api.js';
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
  const view = el('div', { class: 'view full-bleed' });

  const backdrop = el('div', { class: 'detail-backdrop' });
  backdrop.style.backgroundImage = `url("${thumbUrl(item.id)}")`;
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
  info.append(el('h1', { class: 'detail-title', text: item.title || 'Sin título' }));

  const chips = el('div', { class: 'meta-chips' });
  if (item.type === 'episode' && Number.isFinite(item.season) && Number.isFinite(item.episode)) {
    chips.append(el('span', { class: 'chip accent', text: `T${item.season} · E${item.episode}` }));
  }
  if (item.year) chips.append(el('span', { class: 'chip', text: String(item.year) }));
  const dur = formatDuration(item.duration);
  if (dur) chips.append(el('span', { class: 'chip', text: dur }));
  const res = resolutionLabel(item);
  if (res) chips.append(el('span', { class: 'chip', text: res }));
  const cat = categoryLabel(item.category);
  if (cat) chips.append(el('span', { class: 'chip', text: cat }));
  if (item.vcodec) chips.append(el('span', { class: 'chip', text: String(item.vcodec).toUpperCase() }));
  info.append(chips);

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

  body.append(info);
  view.append(body);
  root.append(view);
}
