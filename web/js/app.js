// app.js — hash router, header/navigation shell and app bootstrap.

import { api } from './api.js';
import { getProfile, clearProfile } from './state.js';
import { el } from './ui.js';
import * as profilesView from './profiles.js';
import * as homeView from './home.js';
import * as detailView from './detail.js';
import * as showView from './show.js';
import * as searchView from './search.js';
import * as settingsView from './settings.js';
import * as meshView from './mesh.js';
import * as playerView from './player.js';

const header = document.getElementById('app-header');
const main = document.getElementById('app-main');

// Item/player ids are either a 12-hex local id or a mesh id
// (mesh:<node8>:<shareId>) pointing at a remote catalog entry.
const ID_PATTERN = '[a-f0-9]{12}|mesh:[a-f0-9]{8}:[a-f0-9]{40}';

const ROUTES = [
  { name: 'profiles', pattern: /^\/profiles$/, view: profilesView, title: 'Perfiles' },
  { name: 'home', pattern: /^\/home$/, view: homeView, title: 'Inicio' },
  { name: 'item', pattern: new RegExp(`^/item/(${ID_PATTERN})$`), view: detailView, title: 'Detalle' },
  { name: 'show', pattern: /^\/show\/([a-z0-9-]+)$/, view: showView, title: 'Serie' },
  { name: 'player', pattern: new RegExp(`^/player/(${ID_PATTERN})$`), view: playerView, title: 'Reproduciendo' },
  { name: 'search', pattern: /^\/search$/, view: searchView, title: 'Buscar' },
  { name: 'settings', pattern: /^\/settings$/, view: settingsView, title: 'Ajustes' },
  { name: 'mesh', pattern: /^\/mesh$/, view: meshView, title: 'Red / Malla' },
];

const NAV_LINKS = [
  { href: '#/home', label: 'Inicio', name: 'home' },
  { href: '#/search', label: 'Buscar', name: 'search' },
  { href: '#/settings', label: 'Ajustes', name: 'settings' },
];

let activeCleanup = null;
let navToken = 0;

function parseHash() {
  const raw = location.hash || '#/home';
  const noHash = raw.startsWith('#') ? raw.slice(1) : raw;
  const qIndex = noHash.indexOf('?');
  const path = qIndex === -1 ? noHash : noHash.slice(0, qIndex);
  const query = new URLSearchParams(qIndex === -1 ? '' : noHash.slice(qIndex + 1));
  return { path, query };
}

function renderHeader(activeName) {
  header.innerHTML = '';
  header.append(el('a', { class: 'logo', href: '#/home', 'aria-label': 'HomeFlix — Inicio', text: 'HOMEFLIX' }));

  const nav = el('nav', { class: 'main-nav', 'aria-label': 'Navegación principal' });
  for (const link of NAV_LINKS) {
    const a = el('a', { href: link.href, text: link.label });
    if (link.name === activeName) a.setAttribute('aria-current', 'page');
    nav.append(a);
  }
  header.append(nav);

  const profile = getProfile();
  if (profile) {
    header.append(el('a', {
      class: 'profile-chip',
      href: '#/profiles',
      title: 'Cambiar de perfil',
      'aria-label': `Perfil actual: ${profile.name}. Cambiar de perfil`,
    },
    el('span', { class: 'avatar', 'aria-hidden': 'true', text: profile.avatar || '🙂' }),
    el('span', { class: 'name', text: profile.name || '' })));
  }
}

async function navigate() {
  const token = ++navToken;
  const { path, query } = parseHash();

  let route = null;
  let match = null;
  for (const candidate of ROUTES) {
    match = path.match(candidate.pattern);
    if (match) { route = candidate; break; }
  }

  // Profile gate: everything except the selector requires an active profile.
  if (route && route.name !== 'profiles' && !getProfile()) {
    location.hash = '#/profiles';
    return;
  }

  if (activeCleanup) {
    try { activeCleanup(); } catch { /* view cleanup must never break navigation */ }
    activeCleanup = null;
  }

  const chromeless = route && (route.name === 'player' || route.name === 'profiles');
  header.hidden = !!chromeless || !route;
  document.body.classList.toggle('player-open', !!route && route.name === 'player');
  renderHeader(route ? route.name : '');
  document.title = route ? `HomeFlix — ${route.title}` : 'HomeFlix';

  main.innerHTML = '';
  window.scrollTo(0, 0);

  if (!route) {
    const back = el('a', { class: 'btn primary', href: '#/home', text: 'Ir al inicio' });
    main.append(el('div', { class: 'view' },
      el('div', { class: 'empty-state' },
        el('div', { class: 'emoji', 'aria-hidden': 'true', text: '🧭' }),
        el('h2', { text: 'Página no encontrada' }),
        el('p', { text: 'La dirección que intentas abrir no existe.' }),
        el('div', { class: 'actions' }, back))));
    return;
  }

  // Each view renders inside its own root; if navigation happens while an
  // async render is in flight, the stale root is already detached.
  const viewRoot = el('div', { class: `view-root view-${route.name}` });
  main.append(viewRoot);

  let cleanup = null;
  try {
    cleanup = await route.view.render(viewRoot, match.slice(1), query);
  } catch {
    if (token === navToken) {
      viewRoot.innerHTML = '';
      viewRoot.append(el('div', { class: 'view' },
        el('div', { class: 'empty-state' },
          el('div', { class: 'emoji', 'aria-hidden': 'true', text: '📡' }),
          el('h2', { text: 'Algo salió mal' }),
          el('p', { text: 'No se pudo cargar esta pantalla. Comprueba la conexión con el servidor.' }),
          el('div', { class: 'actions' },
            el('button', { class: 'btn primary', type: 'button', onclick: () => navigate() }, 'Reintentar')))));
    }
    return;
  }

  if (typeof cleanup === 'function') {
    if (token === navToken) activeCleanup = cleanup;
    else { try { cleanup(); } catch { /* ignore */ } }
  }
}

async function boot() {
  // Validate the remembered profile against the server (it may have been
  // deleted from another device). Failures are tolerated: views handle their
  // own connection errors.
  const stored = getProfile();
  if (stored) {
    try {
      const profiles = await api.profiles();
      if (!profiles.some((p) => p.id === stored.id)) clearProfile();
    } catch { /* offline for now — keep the stored profile */ }
  }

  if (!location.hash) {
    location.hash = getProfile() ? '#/home' : '#/profiles';
  }
  navigate();
}

window.addEventListener('hashchange', navigate);
boot();
