// settings.js — server status, disk usage, media folder, rescan action and profile switch.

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

  /* ---------------- Media source panel ---------------- */

  // De qué carpeta toma RomeFlix los videos (solo en el equipo de escritorio; en la
  // Raspberry Pi el servidor responde editable:false y el panel no aparece).
  const MODE_LABEL = { organize: 'Ordenar por nombre', direct: 'Respetar mis carpetas' };

  function sourcePanel() {
    const panel = el('section', { class: 'panel source-panel' });
    const h = el('h2');
    h.append(icon('folder'), 'Carpeta de videos');
    const body = el('div');
    body.append(el('p', { class: 'source-intro', text: 'Cargando…' }));
    panel.append(h, body);

    api.mediaSource().then((info) => {
      if (!panel.isConnected) return;
      if (!info || !info.editable) { panel.remove(); return; }
      showSummary(info);
    }).catch(() => panel.remove());

    function showSummary(info) {
      body.innerHTML = '';
      body.append(el('p', {
        class: 'source-intro',
        text: 'De aquí toma RomeFlix tus películas y series. Puede ser una carpeta de este equipo o un disco duro externo.',
      }));

      const list = el('dl', { class: 'kv-list' });
      const kv = (label, value) => {
        const dd = el('dd');
        dd.append(value instanceof Node ? value : document.createTextNode(value));
        list.append(el('div', { class: 'kv' }, el('dt', { text: label }), dd));
      };
      kv('Carpeta', el('span', { class: 'source-path', text: info.current.path }));
      kv('Forma de leerla', MODE_LABEL[info.current.mode] || info.current.mode);
      kv('Estado', info.current.available
        ? el('span', { class: 'badge ok', text: 'Conectada' })
        : el('span', { class: 'badge off', text: 'No disponible' }));
      body.append(list);
      if (!info.current.available) {
        body.append(el('p', {
          class: 'folder-facts',
          style: 'margin-top:12px',
          text: 'No se encuentra la carpeta. Si es un disco externo, conéctalo: sus títulos vuelven solos en menos de un minuto, con lo que llevabas visto.',
        }));
      }

      const note = el('p', { class: 'scan-note', role: 'status' });
      const actions = el('div', { class: 'actions' });
      const change = el('button', { class: 'btn primary', type: 'button' });
      change.append(icon('folder'), 'Cambiar carpeta');
      change.addEventListener('click', () => openPicker(info));
      actions.append(change);
      if (!info.isDefault) {
        const reset = el('button', { class: 'btn ghost', type: 'button', text: 'Usar la predeterminada' });
        reset.title = info.default.path;
        reset.addEventListener('click', async () => {
          reset.disabled = true;
          change.disabled = true;
          note.textContent = 'Restableciendo…';
          try {
            await api.resetMediaSource();
            waitForScan(note, 'Carpeta predeterminada restablecida. Buscando tus videos…');
          } catch (err) {
            note.textContent = err.message;
            reset.disabled = false;
            change.disabled = false;
          }
        });
        actions.append(reset);
      }
      actions.append(note);
      body.append(actions);
    }

    function openPicker(info) {
      body.innerHTML = '';
      const picker = el('div', { class: 'source-picker' });

      // Accesos rápidos: discos conectados y carpetas habituales.
      const placesLabel = el('p', { class: 'picker-label', text: 'Lugares' });
      const places = el('div', { class: 'place-list' });
      function drawPlaces(list) {
        places.innerHTML = '';
        for (const pl of list || []) {
          const b = el('button', { class: 'place', type: 'button', title: pl.path });
          b.append(icon(pl.kind === 'drive' ? 'drive' : 'folder'), el('span', { text: pl.name }));
          if (pl.kind === 'drive' && pl.totalBytes) {
            b.append(el('span', { class: 'place-size', text: formatBytes(pl.totalBytes) }));
          }
          b.addEventListener('click', () => browse(pl.path));
          places.append(b);
        }
        if (!(list || []).some((pl) => pl.kind === 'drive')) {
          places.append(el('span', { class: 'folder-facts', text: 'No se detecta ningún disco externo.' }));
        }
        const rescan = el('button', { class: 'place', type: 'button', title: 'Volver a buscar discos conectados' });
        rescan.append(icon('refresh'), el('span', { text: 'Buscar discos' }));
        rescan.addEventListener('click', async () => {
          try { drawPlaces((await api.mediaSource()).places); } catch { /* se queda la lista anterior */ }
        });
        places.append(rescan);
      }
      drawPlaces(info.places);

      // Carpeta que se está viendo y sus subcarpetas.
      const head = el('div', { class: 'folder-head' });
      const folders = el('div', { class: 'folder-list', role: 'group', 'aria-label': 'Subcarpetas' });
      const facts = el('p', { class: 'folder-facts' });

      // Cómo leer la carpeta (se sugiere según lo que contiene).
      const modes = el('fieldset', { class: 'mode-options' });
      modes.append(el('legend', { text: 'Cómo leer esta carpeta' }));
      const radios = {};
      const option = (value, title, text) => {
        const input = el('input', { type: 'radio', name: 'source-mode', value });
        radios[value] = input;
        modes.append(el('label', { class: 'mode-option' }, input,
          el('div', {}, el('strong', { text: title }), el('span', { text }))));
      };
      option('direct', 'Respetar mis carpetas',
        'Usa el orden que ya tiene: carpetas Películas, Series, temporadas… Ideal para un disco ya organizado.');
      option('organize', 'Ordenar por nombre',
        'RomeFlix separa películas y series por el nombre del archivo (S01E01). Ideal para descargas sueltas.');

      const pickNote = el('p', { class: 'scan-note', role: 'status' });
      const useBtn = el('button', { class: 'btn primary', type: 'button', text: 'Usar esta carpeta' });
      const cancel = el('button', { class: 'btn ghost', type: 'button', text: 'Cancelar' });
      cancel.addEventListener('click', () => showSummary(info));

      let currentDir = null;
      async function browse(path) {
        folders.innerHTML = '';
        folders.append(el('p', { class: 'folder-empty', text: 'Abriendo…' }));
        pickNote.textContent = '';
        try {
          drawDir(await api.browseFolder(path));
        } catch (err) {
          folders.innerHTML = '';
          folders.append(el('p', { class: 'folder-empty', text: err.message }));
        }
      }

      function drawDir(d) {
        currentDir = d;
        head.innerHTML = '';
        if (d.parent) {
          const up = el('button', { class: 'btn ghost', type: 'button', title: d.parent });
          up.append(icon('chevronLeft'), 'Subir');
          up.addEventListener('click', () => browse(d.parent));
          head.append(up);
        }
        head.append(icon('folder'), el('span', { class: 'folder-path', text: d.path }));

        folders.innerHTML = '';
        for (const sub of d.dirs) {
          const row = el('button', { class: 'folder-item', type: 'button' });
          row.append(icon('folder'), el('span', { text: sub.name }), icon('chevronRight'));
          row.addEventListener('click', () => browse(sub.path));
          folders.append(row);
        }
        if (!d.dirs.length) folders.append(el('p', { class: 'folder-empty', text: 'No hay subcarpetas.' }));

        const bits = [`${d.videoFiles} video${d.videoFiles === 1 ? '' : 's'} sueltos aquí`];
        if (d.categoryFolders.length) bits.push(`carpetas ordenadas: ${d.categoryFolders.slice(0, 4).join(', ')}`);
        facts.textContent = bits.join(' · ');

        (radios[d.suggestedMode] || radios.organize).checked = true;
        useBtn.disabled = !d.selectable;
        pickNote.textContent = d.selectable ? '' : 'Esta carpeta es demasiado general: entra en una carpeta o un disco concretos.';
      }

      useBtn.addEventListener('click', async () => {
        if (!currentDir) return;
        const mode = radios.direct.checked ? 'direct' : 'organize';
        useBtn.disabled = true;
        cancel.disabled = true;
        pickNote.textContent = 'Guardando…';
        try {
          await api.setMediaSource(currentDir.path, mode);
          waitForScan(pickNote, 'Carpeta cambiada. Buscando tus videos…');
        } catch (err) {
          pickNote.textContent = err.message;
          useBtn.disabled = false;
          cancel.disabled = false;
        }
      });

      picker.append(placesLabel, places, head, folders, facts, modes,
        el('div', { class: 'picker-actions' }, useBtn, cancel, pickNote));
      body.append(picker);
      browse(info.current.available ? info.current.path : undefined);
    }

    return panel;
  }

  /** Tras cambiar la carpeta: esperar al escaneo y redibujar Ajustes con el resultado. */
  function waitForScan(noteEl, message) {
    noteEl.textContent = message;
    clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      try {
        const s = await api.status();
        if (!s.scanning) {
          clearInterval(pollTimer);
          pollTimer = null;
          scanMessage = `Listo: ${s.itemCount ?? 0} títulos en la biblioteca.`;
          draw(s);
        }
      } catch {
        /* error de red pasajero: seguir esperando */
      }
    }, 1000);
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
    grid.append(serverPanel(s), drivesPanel(s), sourcePanel(), actionsPanel(), metadataPanel(s), meshPanel(), profilePanel());
  }

  draw(status);

  return () => {
    if (pollTimer) clearInterval(pollTimer);
  };
}
