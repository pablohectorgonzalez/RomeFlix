// search.js — debounced search (300 ms) with a responsive result grid.

import { api } from './api.js';
import { el, ICONS, createCard, emptyState } from './ui.js';

const DEBOUNCE_MS = 300;

export function render(root) {
  const view = el('div', { class: 'view' });
  view.append(el('h1', { class: 'view-title', text: 'Buscar' }));

  const box = el('div', { class: 'search-box' });
  const iconSpan = el('span', { 'aria-hidden': 'true' });
  iconSpan.innerHTML = ICONS.search;
  box.append(iconSpan);

  const input = el('input', {
    type: 'search',
    placeholder: 'Busca películas, series y videos…',
    'aria-label': 'Buscar en la biblioteca',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  box.append(input);
  view.append(box);

  const status = el('p', { class: 'search-status', role: 'status' });
  const results = el('div', { class: 'grid' });
  view.append(status, results);

  let timer = null;
  let requestToken = 0;

  function showHint() {
    status.textContent = '';
    results.innerHTML = '';
    results.append(emptyState('🔎', 'Encuentra algo que ver',
      'Escribe el título de una película, una serie o un video familiar.'));
  }

  async function runSearch(query) {
    const token = ++requestToken;
    status.textContent = 'Buscando…';
    let data;
    try {
      data = await api.search(query);
    } catch (err) {
      if (token !== requestToken) return;
      status.textContent = '';
      results.innerHTML = '';
      results.append(emptyState('📡', 'Algo salió mal', err.message));
      return;
    }
    if (token !== requestToken) return; // a newer query superseded this one

    const items = data && Array.isArray(data.items) ? data.items : [];
    results.innerHTML = '';
    if (!items.length) {
      status.textContent = '';
      results.append(emptyState('🕳️', `Sin resultados para «${query}»`,
        'Prueba con otras palabras o revisa la ortografía.'));
      return;
    }
    status.textContent = `${items.length} resultado${items.length === 1 ? '' : 's'} para «${query}»`;
    for (const item of items) results.append(createCard(item));
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const query = input.value.trim();
    if (!query) {
      requestToken += 1; // invalidate in-flight searches
      showHint();
      return;
    }
    timer = setTimeout(() => runSearch(query), DEBOUNCE_MS);
  });

  showHint();
  root.append(view);
  input.focus();

  return () => clearTimeout(timer);
}
