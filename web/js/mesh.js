// mesh.js — "Red / Malla" screen: your node, sharing controls and the nodes
// you follow. Everything talks to the Share companion through the same-origin
// /api/mesh/* gateway that the RomeFlix server proxies, so no cross-origin or
// remote resources are involved.

import { api, mesh } from './api.js';
import { getProfile } from './state.js';
import {
  el, icon, spinner, errorState, emptyState, ICONS,
  formatDuration, categoryLabel, slugify,
} from './ui.js';

const SHARE_POLL_MS = 8000;   // refresh seeding/peer counts of shared items
const PEERS_POLL_MS = 15000;  // refresh the followed-nodes list

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function panel(titleText, iconName) {
  const section = el('section', { class: 'panel' });
  const h = el('h2');
  h.append(icon(iconName), titleText);
  section.append(h);
  return section;
}

/** A compact loading spinner sized for inside a panel. */
function miniSpinner() {
  const s = spinner();
  s.classList.add('mini');
  return s;
}

function normTitle(t) {
  return String(t || '').trim().toLowerCase();
}

/** Human "last sync" in Spanish from an ISO timestamp. */
function formatSync(iso) {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return 'nunca';
  const diff = Date.now() - t;
  if (diff < 45000) return 'hace un momento';
  const min = Math.floor(diff / 60000);
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return `hace ${d} día${d === 1 ? '' : 's'}`;
}

/** Copy text to the clipboard, with a legacy fallback. Resolves to a boolean. */
async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to the legacy path */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function makeSwitch(label) {
  return el('button', {
    class: 'switch', type: 'button', role: 'switch',
    'aria-checked': 'false', 'aria-label': label,
  });
}

function showFeedback(node, message, isError) {
  node.hidden = false;
  node.textContent = message;
  node.classList.toggle('err', !!isError);
}

/** Briefly swap a button's label, then restore its original content. */
function flashButton(btn, tempLabel) {
  const prev = btn.innerHTML;
  btn.textContent = tempLabel;
  setTimeout(() => { if (btn.isConnected) btn.innerHTML = prev; }, 1600);
}

/* ------------------------------------------------------------------ */
/* Library shaping (for the share section)                             */
/* ------------------------------------------------------------------ */

/**
 * Flatten /api/library into de-duplicated individual items and show cards,
 * dropping the "Compartido en la red" row itself (you cannot re-share remote
 * items) and collapsing the continue/recent overlaps. Individual episodes are
 * skipped on purpose: they surface in the continue/recent rows with
 * category 'shows', which would otherwise render a redundant flat "Series"
 * category group and a duplicated "Series" heading next to the real
 * collapsible per-series section built from the `shows` cards. Each episode is
 * already reachable by expanding its series there.
 */
function flattenLibrary(data) {
  const rows = data && Array.isArray(data.rows) ? data.rows : [];
  const seenItems = new Set();
  const seenShows = new Set();
  const items = [];
  const shows = [];
  for (const row of rows) {
    if (!row || row.key === 'mesh') continue;
    for (const it of (row.items || [])) {
      if (!it || !it.id) continue;
      if (it.type === 'show') {
        if (seenShows.has(it.id)) continue;
        seenShows.add(it.id);
        shows.push(it);
      } else if (it.type !== 'episode') {
        if (seenItems.has(it.id)) continue;
        seenItems.add(it.id);
        items.push(it);
      }
    }
  }
  return { items, shows };
}

function groupByCategory(items) {
  const map = new Map();
  for (const it of items) {
    const cat = it.category || 'otros';
    if (!map.has(cat)) map.set(cat, []);
    map.get(cat).push(it);
  }
  return map;
}

function shareRowTitle(item) {
  if (item.type === 'episode' && item.show) {
    const se = (Number.isFinite(item.season) && Number.isFinite(item.episode))
      ? `T${item.season}E${item.episode} · ` : '';
    return `${item.show} — ${se}${item.title || ''}`;
  }
  return item.title || 'Sin título';
}

function shareRowMeta(item) {
  const bits = [];
  if (item.year) bits.push(String(item.year));
  const d = formatDuration(item.duration);
  if (d) bits.push(d);
  return bits.join(' · ');
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

export function render(root) {
  const profile = getProfile();
  const ctx = {
    destroyed: false,
    timers: [],
    profileId: profile ? profile.id : '',
    addTimer(fn, ms) {
      if (ctx.destroyed) return;
      ctx.timers.push(setInterval(fn, ms));
    },
  };

  function clearTimers() {
    for (const id of ctx.timers) clearInterval(id);
    ctx.timers = [];
  }

  async function mount() {
    clearTimers();
    if (ctx.destroyed) return;
    root.innerHTML = '';
    root.append(spinner());

    // Identity doubles as an availability probe: if the mesh service is off or
    // unreachable, this fails and we show a friendly, actionable empty state.
    let identity;
    try {
      identity = await mesh.identity();
    } catch (err) {
      if (ctx.destroyed) return;
      root.innerHTML = '';
      root.append(buildUnavailable(err.message, mount));
      return;
    }
    if (ctx.destroyed) return;

    root.innerHTML = '';
    const view = el('div', { class: 'view mesh-view' });

    const back = el('a', { class: 'btn ghost', href: '#/settings', style: 'margin-bottom:18px' });
    back.append(icon('back'), 'Ajustes');
    view.append(back);

    view.append(el('h1', { class: 'view-title', text: 'Red / Malla' }));
    view.append(el('p', {
      class: 'mesh-hint',
      text: 'Comparte tu propia biblioteca con nodos de confianza y reproduce la de ellos. Es una red entre vosotros: no hay búsqueda pública ni índice de terceros.',
    }));

    const sections = el('div', { class: 'mesh-sections' });
    sections.append(
      buildNodeSection(ctx, identity),
      buildShareSection(ctx),
      buildPeersSection(ctx),
    );
    view.append(sections);
    root.append(view);
  }

  mount();

  return () => {
    ctx.destroyed = true;
    clearTimers();
  };
}

function buildUnavailable(message, retry) {
  const back = el('a', { class: 'btn ghost', href: '#/settings', text: 'Volver a Ajustes' });
  const again = el('button', { class: 'btn primary', type: 'button', text: 'Reintentar' });
  again.addEventListener('click', () => retry());
  return el('div', { class: 'view' },
    emptyState('🕸️', 'La red no está disponible',
      `No se pudo contactar con el servicio de malla. Puede estar desactivado en este servidor. ${message || ''}`.trim(),
      again, back));
}

/* ------------------------------------------------------------------ */
/* Section 1 — your node                                               */
/* ------------------------------------------------------------------ */

function buildNodeSection(ctx, identity) {
  const section = panel('Tu nodo', 'user');

  const notice = el('div', { class: 'mesh-notice' });
  notice.append(icon('info'));
  notice.append(el('span', {
    html: '<strong>Comparte solo contenido tuyo.</strong> Vídeos caseros, familiares o material del que tengas derechos. Cada nodo solo ve lo que tú le compartes.',
  }));
  section.append(notice);

  if (identity.node8) {
    section.append(el('p', { class: 'mesh-hint', html: `Identificador de tu nodo: <code>${identity.node8}</code>` }));
  }

  const feedback = el('p', { class: 'mesh-feedback', role: 'status', hidden: '' });

  // --- editable name
  const nameInput = el('input', {
    id: 'mesh-node-name', type: 'text', maxlength: '48',
    value: identity.name || '', autocomplete: 'off',
  });
  const saveBtn = el('button', { class: 'btn primary small', type: 'button', text: 'Guardar' });

  // --- invite code (read-only, copyable)
  const codeInput = el('input', {
    id: 'mesh-invite-code', class: 'code', type: 'text', readonly: '',
    value: identity.inviteCode || '', 'aria-label': 'Código de invitación',
  });
  codeInput.addEventListener('focus', () => codeInput.select());
  const copyCodeBtn = el('button', { class: 'btn ghost small', type: 'button' });
  copyCodeBtn.append(icon('copy'), 'Copiar');

  // --- shareable link
  const linkInput = el('input', {
    id: 'mesh-invite-link', class: 'code', type: 'text', readonly: '',
    value: identity.link || '', 'aria-label': 'Enlace de invitación',
  });
  linkInput.addEventListener('focus', () => linkInput.select());
  const copyLinkBtn = el('button', { class: 'btn ghost small', type: 'button' });
  copyLinkBtn.append(icon('link'), 'Copiar enlace');

  saveBtn.addEventListener('click', async () => {
    const name = nameInput.value.trim();
    if (!name) { showFeedback(feedback, 'Escribe un nombre para tu nodo.', true); return; }
    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando…';
    try {
      await mesh.setName(name);
      showFeedback(feedback, 'Nombre actualizado. Se ha vuelto a firmar tu catálogo.', false);
      // Renaming re-signs the catalog, which changes the invite code and link.
      try {
        const fresh = await mesh.identity();
        nameInput.value = fresh.name || name;
        codeInput.value = fresh.inviteCode || codeInput.value;
        linkInput.value = fresh.link || linkInput.value;
      } catch { /* keep the current fields on a refresh hiccup */ }
    } catch (err) {
      showFeedback(feedback, err.message, true);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Guardar';
    }
  });

  copyCodeBtn.addEventListener('click', async () => {
    const ok = await copyToClipboard(codeInput.value);
    flashButton(copyCodeBtn, ok ? '¡Copiado!' : 'Error');
    showFeedback(feedback,
      ok ? 'Código copiado al portapapeles.' : 'No se pudo copiar. Selecciónalo y cópialo a mano.',
      !ok);
  });

  copyLinkBtn.addEventListener('click', async () => {
    const ok = await copyToClipboard(linkInput.value);
    flashButton(copyLinkBtn, ok ? '¡Copiado!' : 'Error');
    showFeedback(feedback,
      ok ? 'Enlace copiado al portapapeles.' : 'No se pudo copiar. Selecciónalo y cópialo a mano.',
      !ok);
  });

  // --- prominent short code: the 8 characters others type to add this node
  const shortCodeValue = el('div', { class: 'mesh-shortcode', text: identity.code || '········' });
  const copyShortBtn = el('button', { class: 'btn primary small', type: 'button' });
  copyShortBtn.append(icon('copy'), 'Copiar código');
  copyShortBtn.addEventListener('click', async () => {
    const ok = await copyToClipboard(identity.code || '');
    flashButton(copyShortBtn, ok ? '¡Copiado!' : 'Error');
    showFeedback(feedback,
      ok ? 'Código copiado al portapapeles.' : 'No se pudo copiar. Escríbelo a mano.',
      !ok);
  });

  const details = el('details', { class: 'mesh-advanced' });
  details.append(el('summary', { text: 'Código largo y enlace (respaldo)' }));
  details.append(
    el('div', { class: 'mesh-field' },
      el('label', { for: 'mesh-invite-code', text: 'Código de invitación' }),
      el('div', { class: 'mesh-field-row' }, codeInput, copyCodeBtn)),
    el('div', { class: 'mesh-field' },
      el('label', { for: 'mesh-invite-link', text: 'Enlace' }),
      el('div', { class: 'mesh-field-row' }, linkInput, copyLinkBtn)),
  );

  section.append(
    el('div', { class: 'mesh-field' },
      el('label', { text: 'Tu código RomeFlix' }),
      el('div', { class: 'mesh-code-row' }, shortCodeValue, copyShortBtn),
      el('p', { class: 'mesh-hint', text: 'Comparte estos 8 caracteres para que te añadan desde otro dispositivo (celular o TV).' })),
    el('div', { class: 'mesh-field' },
      el('label', { for: 'mesh-node-name', text: 'Nombre del nodo' }),
      el('div', { class: 'mesh-field-row' }, nameInput, saveBtn)),
    details,
    feedback,
  );

  return section;
}

/* ------------------------------------------------------------------ */
/* Section 2 — sharing your library                                    */
/* ------------------------------------------------------------------ */

function buildShareSection(ctx) {
  const section = panel('Compartir', 'share');
  const summary = el('p', { class: 'mesh-hint' });
  const body = el('div', { class: 'share-body' });
  const feedback = el('p', { class: 'mesh-feedback', role: 'status', hidden: '' });
  section.append(summary, body, feedback);

  let shares = [];
  let byItemId = new Map();
  let byTitle = new Map();
  const controllers = []; // per-row apply() callbacks

  function rebuildMaps() {
    byItemId = new Map();
    byTitle = new Map();
    for (const s of shares) {
      if (!s) continue;
      // Share may echo the source library id; if so we join on it exactly.
      if (s.itemId) byItemId.set(s.itemId, s);
      const k = normTitle(s.title);
      if (k && !byTitle.has(k)) byTitle.set(k, s);
    }
  }

  function findShare(item) {
    return byItemId.get(item.id) || byTitle.get(normTitle(item.title)) || null;
  }

  function updateSummary() {
    const count = shares.length;
    const peers = shares.reduce((n, s) => n + (Number(s && s.peers) || 0), 0);
    summary.textContent = count
      ? `Compartiendo ${count} título${count === 1 ? '' : 's'} · ${peers} par${peers === 1 ? '' : 'es'} conectado${peers === 1 ? '' : 's'}.`
      : 'Aún no compartes nada. Activa los interruptores para poner tus títulos a disposición de tus nodos.';
  }

  async function reloadShares() {
    if (ctx.destroyed) return;
    let list;
    try { list = await mesh.shares(); } catch { return; }
    if (ctx.destroyed) return;
    shares = Array.isArray(list) ? list : [];
    rebuildMaps();
    for (const apply of controllers) apply();
    updateSummary();
  }

  function makeShareRow(item) {
    const info = el('div', { class: 'share-item-info' },
      el('h4', { text: shareRowTitle(item) }),
      el('p', { text: shareRowMeta(item) }));
    const seed = el('span', { class: 'seed-badge', hidden: '' });
    const sw = makeSwitch(`Compartir ${item.title || 'este título'}`);
    const row = el('div', { class: 'share-item' }, info, seed, sw);

    function apply() {
      const share = findShare(item);
      const on = !!share;
      sw.setAttribute('aria-checked', on ? 'true' : 'false');
      if (on) {
        const peers = Number(share.peers) || 0;
        const seeding = share.seeding !== false;
        seed.hidden = false;
        seed.textContent = seeding
          ? (peers > 0 ? `Sembrando · ${peers} par${peers === 1 ? '' : 'es'}` : 'Sembrando')
          : 'En pausa';
        seed.classList.remove('err');
      } else {
        seed.hidden = true;
      }
    }

    sw.addEventListener('click', async () => {
      const share = findShare(item);
      sw.disabled = true;
      try {
        if (share) {
          await mesh.unshare(share.shareId);
          showFeedback(feedback, `Dejaste de compartir «${item.title || ''}».`, false);
        } else {
          await mesh.shareItem(item.id);
          showFeedback(feedback, `Compartiendo «${item.title || ''}». La siembra puede tardar unos segundos.`, false);
        }
        await reloadShares();
      } catch (err) {
        showFeedback(feedback, err.message, true);
      } finally {
        sw.disabled = false;
      }
    });

    controllers.push(apply);
    apply();
    return row;
  }

  async function bulkShare(category, btn, confirmMsg) {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    const prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Compartiendo…';
    try {
      await mesh.shareCategory(category);
      showFeedback(feedback, 'Compartiendo la categoría. La siembra puede tardar unos segundos.', false);
      setTimeout(() => { if (!ctx.destroyed) reloadShares(); }, 1500);
    } catch (err) {
      showFeedback(feedback, err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  }

  function categoryHeader(catKey, label) {
    const bulkBtn = el('button', { class: 'btn ghost small', type: 'button', text: 'Compartir todo' });
    bulkBtn.addEventListener('click', () => bulkShare(catKey, bulkBtn));
    return el('div', { class: 'share-group-head' }, el('h3', { text: label }), bulkBtn);
  }

  function seriesCountLabel(show) {
    const n = Number(show.itemCount);
    return Number.isFinite(n) && n > 0 ? `${n} episodio${n === 1 ? '' : 's'}` : 'Serie';
  }

  function makeSeriesRow(show) {
    const caret = el('span', { class: 'series-caret', 'aria-hidden': 'true' });
    caret.innerHTML = ICONS.chevronRight;
    const head = el('button', { class: 'series-head', type: 'button', 'aria-expanded': 'false' },
      caret,
      el('span', { class: 'series-name', text: show.title || 'Serie' }),
      el('span', { class: 'series-count', text: seriesCountLabel(show) }));
    const bodyBox = el('div', { class: 'series-body', hidden: '' });
    let loaded = false;

    head.addEventListener('click', async () => {
      const willOpen = bodyBox.hidden;
      bodyBox.hidden = !willOpen;
      head.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      if (!willOpen || loaded) return;
      loaded = true;
      bodyBox.append(miniSpinner());
      const slug = show.id && show.id.startsWith('show:') ? show.id.slice(5) : slugify(show.title);
      let data;
      try {
        data = await api.show(slug);
      } catch (err) {
        bodyBox.innerHTML = '';
        bodyBox.append(el('p', { class: 'mesh-feedback err', text: `No se pudieron cargar los episodios: ${err.message}` }));
        loaded = false;
        return;
      }
      if (ctx.destroyed) return;
      bodyBox.innerHTML = '';
      const eps = [];
      for (const s of (data.seasons || [])) for (const ep of (s.episodes || [])) eps.push(ep);
      if (!eps.length) {
        bodyBox.append(el('p', { class: 'mesh-hint', text: 'Esta serie no tiene episodios disponibles.' }));
        return;
      }
      for (const ep of eps) bodyBox.append(makeShareRow(ep));
    });

    return el('div', { class: 'series' }, head, bodyBox);
  }

  async function loadLibrary() {
    body.innerHTML = '';
    body.append(miniSpinner());

    let lib;
    try {
      lib = await api.library(ctx.profileId);
    } catch (err) {
      body.innerHTML = '';
      body.append(errorState(err.message, () => loadLibrary()));
      return;
    }
    let list;
    try { list = await mesh.shares(); } catch { list = []; }
    if (ctx.destroyed) return;

    shares = Array.isArray(list) ? list : [];
    rebuildMaps();
    controllers.length = 0;

    const { items, shows } = flattenLibrary(lib);
    body.innerHTML = '';

    if (!items.length && !shows.length) {
      body.append(emptyState('📀', 'Tu biblioteca está vacía',
        'Conecta un disco USB con tus vídeos para poder compartirlos con tus nodos.'));
      updateSummary();
      return;
    }

    const allBtn = el('button', { class: 'btn ghost small', type: 'button', text: 'Compartir toda la biblioteca' });
    allBtn.addEventListener('click', () => bulkShare('all', allBtn,
      '¿Compartir TODA tu biblioteca con los nodos de confianza que hayas añadido?'));
    body.append(el('div', { class: 'share-toolbar' }, allBtn));

    for (const [cat, list2] of groupByCategory(items)) {
      body.append(categoryHeader(cat, categoryLabel(cat)));
      const box = el('div', { class: 'share-group' });
      for (const it of list2) box.append(makeShareRow(it));
      body.append(box);
    }

    if (shows.length) {
      body.append(categoryHeader('shows', 'Series'));
      const box = el('div', { class: 'share-group' });
      for (const show of shows) box.append(makeSeriesRow(show));
      body.append(box);
    }

    updateSummary();
    ctx.addTimer(reloadShares, SHARE_POLL_MS);
  }

  loadLibrary();
  return section;
}

/* ------------------------------------------------------------------ */
/* Section 3 — nodes you follow                                        */
/* ------------------------------------------------------------------ */

function buildPeersSection(ctx) {
  const section = panel('Nodos', 'mesh');
  section.append(el('p', {
    class: 'mesh-hint',
    text: 'Añade el código de invitación de otro nodo para ver y reproducir su biblioteca compartida.',
  }));

  const feedback = el('p', { class: 'mesh-feedback', role: 'status', hidden: '' });
  const input = el('input', {
    type: 'text',
    placeholder: 'Pega un código RFX1-… o un enlace romeflix-mesh://',
    'aria-label': 'Código de invitación de otro nodo',
    autocomplete: 'off', spellcheck: 'false',
  });
  const addBtn = el('button', { class: 'btn primary small', type: 'submit' });
  addBtn.append(icon('plus'), 'Añadir');
  const form = el('form', { class: 'mesh-add' }, input, addBtn);
  const listBox = el('div', { class: 'peers-list' });
  section.append(form, feedback, listBox);

  async function reload() {
    if (ctx.destroyed) return;
    let peers;
    try {
      peers = await mesh.peers();
    } catch (err) {
      listBox.innerHTML = '';
      listBox.append(errorState(err.message, () => reload()));
      return;
    }
    if (ctx.destroyed) return;
    listBox.innerHTML = '';
    if (!peers.length) {
      listBox.append(emptyState('👋', 'Aún no sigues a ningún nodo',
        'Añade el código de un familiar o amigo para ver aquí su biblioteca compartida.'));
      return;
    }
    for (const p of peers) listBox.append(peerRow(p));
  }

  async function addPeer() {
    let code = input.value.trim();
    if (!code) { showFeedback(feedback, 'Pega un código de invitación.', true); return; }
    code = code.replace(/^romeflix-mesh:\/\//i, '').trim();
    addBtn.disabled = true;
    input.disabled = true;
    try {
      await mesh.addPeer(code);
      input.value = '';
      showFeedback(feedback, 'Nodo añadido. Sincronizando su catálogo…', false);
      await reload();
    } catch (err) {
      showFeedback(feedback, err.message, true);
    } finally {
      addBtn.disabled = false;
      input.disabled = false;
    }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); addPeer(); });

  function peerRow(peer) {
    const node8 = String(peer.node8 || peer.id || '').slice(0, 8);
    const count = Number(peer.itemCount) || 0;
    const online = !!peer.online;

    const dot = el('span', {
      class: `status-dot ${online ? 'online' : 'offline'}`,
      title: online ? 'En línea' : 'Sin conexión', 'aria-hidden': 'true',
    });
    const main = el('div', { class: 'peer-main' },
      el('h4', { text: peer.name || 'Nodo' }),
      el('p', {
        text: `${count} título${count === 1 ? '' : 's'} · ${online ? 'En línea' : 'Sin conexión'} · Sincronizado ${formatSync(peer.lastSyncAt)}`,
      }));
    const chip = el('span', { class: 'node-chip', title: 'Identificador del nodo', text: node8 || '—' });

    const refreshBtn = el('button', {
      class: 'icon-btn', type: 'button',
      'aria-label': `Refrescar el catálogo de ${peer.name || 'este nodo'}`, title: 'Refrescar catálogo',
    });
    refreshBtn.innerHTML = ICONS.refresh;
    refreshBtn.addEventListener('click', async () => {
      refreshBtn.disabled = true;
      refreshBtn.classList.add('spinning');
      try {
        await mesh.refreshPeer(node8);
        showFeedback(feedback, `Catálogo de «${peer.name || 'nodo'}» actualizado.`, false);
        await reload();
      } catch (err) {
        showFeedback(feedback, err.message, true);
        refreshBtn.disabled = false;
        refreshBtn.classList.remove('spinning');
      }
    });

    const removeBtn = el('button', {
      class: 'icon-btn danger', type: 'button',
      'aria-label': `Eliminar el nodo ${peer.name || node8}`, title: 'Eliminar nodo',
    });
    removeBtn.innerHTML = ICONS.trash;
    removeBtn.addEventListener('click', async () => {
      if (!window.confirm(`¿Eliminar el nodo «${peer.name || node8}»? Dejarás de ver su biblioteca.`)) return;
      removeBtn.disabled = true;
      try {
        await mesh.removePeer(node8);
        showFeedback(feedback, 'Nodo eliminado.', false);
        await reload();
      } catch (err) {
        showFeedback(feedback, err.message, true);
        removeBtn.disabled = false;
      }
    });

    const actions = el('div', { class: 'peer-actions' }, refreshBtn, removeBtn);
    return el('div', { class: 'peer' }, dot, main, chip, actions);
  }

  listBox.append(miniSpinner());
  reload();
  ctx.addTimer(reload, PEERS_POLL_MS);
  return section;
}
