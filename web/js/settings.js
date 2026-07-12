// settings.js — server status, disk usage, rescan action and profile switch.

import { api, mesh } from './api.js';
import { getProfile } from './state.js';
import { el, icon, spinner, errorState, formatBytes } from './ui.js';

const POLL_MS = 2000;

/** Human-friendly local date-time, or "—" for missing/invalid values. */
function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
}

export async function render(root) {
  root.append(spinner());

  let status;
  try {
    status = await api.status();
  } catch (err) {
    root.innerHTML = '';
    root.append(el('div', { class: 'view' }, errorState(err.message, () => {
      root.innerHTML = '';
      render(root);
    })));
    return;
  }

  root.innerHTML = '';
  const view = el('div', { class: 'view' });
  view.append(el('h1', { class: 'view-title', text: 'Ajustes' }));

  const grid = el('div', { class: 'settings-grid' });
  view.append(grid);
  root.append(view);

  let pollTimer = null;
  let scanMessage = ''; // survives panel redraws so the result stays visible

  /* ---------------- Server panel ---------------- */

  function serverPanel(s) {
    const panel = el('section', { class: 'panel' });
    const h = el('h2');
    h.append(icon('server'), 'Servidor');
    panel.append(h);

    const list = el('dl', { class: 'kv-list' });
    const kv = (label, valueNode) => {
      const dd = el('dd');
      if (valueNode instanceof Node) dd.append(valueNode);
      else dd.textContent = valueNode;
      list.append(el('div', { class: 'kv' }, el('dt', { text: label }), dd));
    };

    kv('Nombre', s.name || 'RomeFlix');
    kv('Versión', s.version || '—');
    kv('Estado', s.scanning
      ? el('span', { class: 'badge busy', text: 'Escaneando…' })
      : el('span', { class: 'badge ok', text: 'En línea' }));
    kv('Títulos en la biblioteca', String(s.itemCount ?? 0));
    panel.append(list);
    return panel;
  }

  /* ---------------- Drives panel ---------------- */

  function drivesPanel(s) {
    const panel = el('section', { class: 'panel' });
    const h = el('h2');
    h.append(icon('drive'), 'Discos');
    panel.append(h);

    const drives = Array.isArray(s.drives) ? s.drives : [];
    if (!drives.length) {
      panel.append(el('p', {
        style: 'color:var(--text-dim);margin:0',
        text: 'No hay discos conectados. Conecta un disco USB con tus videos para empezar.',
      }));
      return panel;
    }

    for (const drive of drives) {
      const total = Number(drive.totalBytes) || 0;
      const free = Number(drive.freeBytes) || 0;
      const used = Math.max(0, total - free);
      const pct = total > 0 ? Math.min(100, (used / total) * 100) : 0;

      panel.append(el('div', { class: 'drive' },
        el('div', { class: 'drive-head' },
          el('span', { class: 'label', text: drive.label || drive.path || 'Disco' }),
          el('span', { class: 'free', text: `${formatBytes(free)} libres de ${formatBytes(total)}` })),
        el('div', {
          class: 'drive-bar',
          role: 'progressbar',
          'aria-valuemin': '0',
          'aria-valuemax': '100',
          'aria-valuenow': String(Math.round(pct)),
          'aria-label': `Espacio usado en ${drive.label || 'disco'}`,
        }, el('div', { style: `width:${pct.toFixed(1)}%` })),
        el('p', { class: 'drive-path', text: drive.path || '' })));
    }
    return panel;
  }

  /* ---------------- Actions panel ---------------- */

  function actionsPanel() {
    const panel = el('section', { class: 'panel' });
    const h = el('h2');
    h.append(icon('refresh'), 'Biblioteca');
    panel.append(h);

    const actions = el('div', { class: 'actions' });
    const scanBtn = el('button', { class: 'btn primary', type: 'button' });
    scanBtn.append(icon('refresh'), 'Volver a escanear');
    const note = el('p', {
      class: 'scan-note',
      role: 'status',
      text: status.scanning ? 'Hay un escaneo en curso…' : scanMessage,
    });

    async function pollUntilDone() {
      clearInterval(pollTimer);
      pollTimer = setInterval(async () => {
        try {
          const s = await api.status();
          if (!s.scanning) {
            clearInterval(pollTimer);
            pollTimer = null;
            scanMessage = `Escaneo completado: ${s.itemCount ?? 0} títulos en la biblioteca.`;
            draw(s);
          }
        } catch {
          /* transient network error — keep polling */
        }
      }, POLL_MS);
    }

    scanBtn.addEventListener('click', async () => {
      scanBtn.disabled = true;
      scanMessage = '';
      note.textContent = 'Escaneando la biblioteca…';
      try {
        const res = await api.scan();
        if (res && res.started === false) note.textContent = 'Ya hay un escaneo en curso…';
        pollUntilDone();
      } catch (err) {
        note.textContent = `No se pudo iniciar el escaneo: ${err.message}`;
        scanBtn.disabled = false;
      }
    });

    if (status.scanning) {
      scanBtn.disabled = true;
      pollUntilDone();
    }

    actions.append(scanBtn, note);
    panel.append(actions);
    return panel;
  }

  /* ---------------- Metadata / IMDb panel ---------------- */

  function metadataPanel(s) {
    const panel = el('section', { class: 'panel' });
    const h = el('h2');
    h.append(icon('info'), 'Metadatos / IMDb');
    panel.append(h);

    const md = s && s.metadata ? s.metadata : null;
    if (!md) {
      // The server predates the metadata feature (or it is unavailable): keep the
      // panel informative and inert rather than showing broken controls.
      panel.append(el('p', {
        style: 'color:var(--text-dim);margin:0',
        text: 'La organización automática de metadatos no está disponible en este servidor.',
      }));
      return panel;
    }

    panel.append(el('p', {
      style: 'color:var(--text-dim);margin:0 0 16px;font-size:14.5px',
      text: 'Descarga carátulas, sinopsis, géneros y valoraciones desde TMDB para tus películas y series. Los videos familiares nunca se envían a internet.',
    }));

    const provider = (md.provider || 'tmdb').toUpperCase();
    const hasKey = !!md.hasKey;
    const state = md.state && typeof md.state === 'object' ? md.state : {};
    // Reflect the user's intent (session override) when set, else the effective
    // enabled flag reported by the server.
    const enabled = state.enabledOverride != null ? !!state.enabledOverride : !!md.enabled;

    const toggleRow = el('div', { class: 'meta-toggle-row' });
    const label = el('div', { class: 'meta-toggle-label' },
      el('strong', { text: 'Activar metadatos' }),
      el('span', { class: 'meta-toggle-sub', text: hasKey ? `Proveedor: ${provider}` : 'Falta la clave de API' }));
    const toggle = el('button', {
      class: 'switch',
      type: 'button',
      role: 'switch',
      'aria-checked': enabled ? 'true' : 'false',
      'aria-label': 'Activar metadatos',
    });
    toggleRow.append(label, toggle);
    panel.append(toggleRow);

    const note = el('p', { class: 'scan-note', role: 'status', style: 'min-height:18px' });
    panel.append(note);

    toggle.addEventListener('click', async () => {
      const next = toggle.getAttribute('aria-checked') !== 'true';
      toggle.disabled = true;
      note.textContent = next ? 'Activando…' : 'Desactivando…';
      try {
        await api.setMetaEnabled(next);
        toggle.setAttribute('aria-checked', next ? 'true' : 'false');
        note.textContent = next
          ? (hasKey
            ? 'Metadatos activados. La búsqueda se ejecuta en segundo plano.'
            : 'Activado, pero falta la clave de API en config.json.')
          : 'Metadatos desactivados.';
      } catch (err) {
        note.textContent = err.message || 'No se pudo cambiar el ajuste.';
      } finally {
        toggle.disabled = false;
      }
    });

    if (!hasKey) {
      panel.append(el('p', {
        style: 'color:var(--text-dim);font-size:13px;margin:4px 0 0',
        text: 'Añade tu clave de API de TMDB en config.json (metadata.tmdbApiKey) para descargar carátulas y datos.',
      }));
    }

    const list = el('dl', { class: 'kv-list', style: 'margin-top:16px' });
    list.append(el('div', { class: 'kv' },
      el('dt', { text: 'Última actualización' }),
      el('dd', { text: formatDateTime(state.lastRun) })));
    panel.append(list);

    const refreshBtn = el('button', { class: 'btn', type: 'button', style: 'margin-top:16px' });
    refreshBtn.append(icon('refresh'), 'Actualizar metadatos');
    refreshBtn.addEventListener('click', async () => {
      refreshBtn.disabled = true;
      note.textContent = 'Solicitando actualización…';
      try {
        await api.refreshMetadata({ force: false });
        note.textContent = 'Actualización solicitada. Se ejecuta en segundo plano.';
      } catch (err) {
        note.textContent = err.message || 'No se pudo iniciar la actualización.';
      } finally {
        refreshBtn.disabled = false;
      }
    });
    panel.append(refreshBtn);

    panel.append(el('p', {
      style: 'color:var(--text-faint);font-size:12.5px;margin:14px 0 0',
      text: 'La clave de API se configura en config.json, no desde la web.',
    }));

    return panel;
  }

  /* ---------------- Mesh panel ---------------- */

  function meshPanel() {
    const panel = el('section', { class: 'panel' });
    const h = el('h2');
    h.append(icon('mesh'), 'Red / Malla');
    panel.append(h);

    panel.append(el('p', {
      style: 'color:var(--text-dim);margin:0 0 14px;font-size:14.5px',
      text: 'Comparte tu biblioteca con nodos de confianza y reproduce la de ellos, sin servidor central.',
    }));

    const statusLine = el('p', { class: 'scan-note', role: 'status', style: 'margin:0 0 14px', hidden: '' });
    panel.append(statusLine);

    const openBtn = el('a', { class: 'btn primary', href: '#/mesh' });
    openBtn.append(icon('mesh'), 'Abrir Red / Malla');
    panel.append(openBtn);

    // Best-effort live summary; if the mesh is disabled or offline the panel
    // stays a plain link and never shows an error here.
    mesh.status().then((s) => {
      if (!panel.isConnected) return;
      const sharing = Number(s.sharingCount) || 0;
      const peers = Number(s.peerCount) || 0;
      statusLine.hidden = false;
      statusLine.textContent = `Compartes ${sharing} título${sharing === 1 ? '' : 's'} · sigues a ${peers} nodo${peers === 1 ? '' : 's'}.`;
    }).catch(() => { /* mesh unavailable: leave the panel as a plain link */ });

    return panel;
  }

  /* ---------------- Profile panel ---------------- */

  function profilePanel() {
    const profile = getProfile();
    const panel = el('section', { class: 'panel' });
    const h = el('h2');
    h.append(icon('user'), 'Perfil');
    panel.append(h);

    if (profile) {
      panel.append(el('p', { style: 'margin:0 0 14px;font-size:15px' },
        'Estás viendo como ',
        el('strong', { text: `${profile.avatar || ''} ${profile.name || ''}`.trim() })));
    }
    panel.append(el('a', { class: 'btn ghost', href: '#/profiles', text: 'Cambiar de perfil' }));
    return panel;
  }

  function draw(s) {
    status = s;
    grid.innerHTML = '';
    grid.append(serverPanel(s), drivesPanel(s), actionsPanel(), metadataPanel(s), meshPanel(), profilePanel());
  }

  draw(status);

  return () => {
    if (pollTimer) clearInterval(pollTimer);
  };
}
