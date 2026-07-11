// profiles.js — "¿Quién está viendo?" profile picker with create/delete.

import { api } from './api.js';
import { getProfile, setProfile, clearProfile } from './state.js';
import { el, spinner, errorState } from './ui.js';

const AVATARS = ['😀', '😎', '🤠', '👻', '🤖', '🦊', '🐼', '🐸', '🦄', '🐙', '🍿', '🎬', '🚀', '🌵', '🐯', '👽'];
const MAX_PROFILES = 8;

export async function render(root) {
  root.append(spinner());

  let profiles;
  try {
    profiles = await api.profiles();
  } catch (err) {
    root.innerHTML = '';
    root.append(el('div', { class: 'view' }, errorState(err.message, () => {
      root.innerHTML = '';
      render(root);
    })));
    return;
  }

  root.innerHTML = '';
  const view = el('div', { class: 'profiles-view' });
  root.append(view);

  let managing = false;

  function selectProfile(profile) {
    setProfile(profile);
    location.hash = '#/home';
  }

  async function deleteProfile(profile) {
    const sure = window.confirm(`¿Seguro que quieres borrar el perfil «${profile.name}»? Se perderá su historial de reproducción.`);
    if (!sure) return;
    try {
      await api.deleteProfile(profile.id);
      const current = getProfile();
      if (current && current.id === profile.id) clearProfile();
      profiles = await api.profiles();
      draw();
    } catch (err) {
      window.alert(`No se pudo borrar el perfil: ${err.message}`);
    }
  }

  function profileCard(profile) {
    const card = el('button', {
      class: 'profile-card',
      type: 'button',
      'aria-label': managing ? `Borrar perfil ${profile.name}` : `Entrar como ${profile.name}`,
      onclick: () => (managing ? deleteProfile(profile) : selectProfile(profile)),
    },
    el('span', { class: 'profile-avatar', 'aria-hidden': 'true', text: profile.avatar || '🙂' }),
    el('span', { class: 'profile-name', text: profile.name || 'Perfil' }),
    el('span', { class: 'delete-badge', 'aria-hidden': 'true', text: '✕' }));
    return card;
  }

  function createForm() {
    const form = el('form', { class: 'profile-form' });
    form.append(el('h2', { text: 'Nuevo perfil' }));

    const errorLine = el('p', { class: 'form-error', hidden: '' });
    form.append(errorLine);

    form.append(el('label', { for: 'profile-name-input', text: 'Nombre' }));
    const nameInput = el('input', {
      id: 'profile-name-input',
      type: 'text',
      maxlength: '24',
      required: '',
      placeholder: 'Ej.: Mamá, Pablo, Peques…',
      autocomplete: 'off',
    });
    form.append(nameInput);

    form.append(el('label', { text: 'Avatar' }));
    let selectedAvatar = AVATARS[Math.floor(Math.random() * AVATARS.length)];
    const picker = el('div', { class: 'avatar-picker', role: 'radiogroup', 'aria-label': 'Elige un avatar' });
    for (const emoji of AVATARS) {
      const option = el('button', {
        class: `avatar-option${emoji === selectedAvatar ? ' selected' : ''}`,
        type: 'button',
        role: 'radio',
        'aria-checked': emoji === selectedAvatar ? 'true' : 'false',
        'aria-label': `Avatar ${emoji}`,
        text: emoji,
      });
      option.addEventListener('click', () => {
        selectedAvatar = emoji;
        for (const b of picker.children) {
          b.classList.toggle('selected', b === option);
          b.setAttribute('aria-checked', b === option ? 'true' : 'false');
        }
      });
      picker.append(option);
    }
    form.append(picker);

    const cancelBtn = el('button', { class: 'btn ghost', type: 'button', text: 'Cancelar', onclick: () => draw() });
    const submitBtn = el('button', { class: 'btn primary', type: 'submit', text: 'Crear perfil' });
    form.append(el('div', { class: 'form-actions' }, cancelBtn, submitBtn));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = nameInput.value.trim();
      if (!name) {
        errorLine.textContent = 'Escribe un nombre para el perfil.';
        errorLine.hidden = false;
        return;
      }
      submitBtn.disabled = true;
      try {
        const created = await api.createProfile(name, selectedAvatar);
        profiles = await api.profiles();
        // Prefer the server-provided record; fall back to a lookup by name.
        const record = (created && created.id)
          ? created
          : profiles.find((p) => p.name === name) || null;
        if (record) selectProfile(record);
        else draw();
      } catch (err) {
        errorLine.textContent = err.message;
        errorLine.hidden = false;
        submitBtn.disabled = false;
      }
    });

    return form;
  }

  function draw(showForm = false) {
    view.innerHTML = '';
    view.append(el('p', { class: 'profiles-logo', text: 'HOMEFLIX' }));
    view.append(el('h1', { class: 'profiles-title', text: '¿Quién está viendo?' }));

    const grid = el('div', { class: `profiles-grid${managing ? ' managing' : ''}` });
    for (const profile of profiles) grid.append(profileCard(profile));

    if (!managing && profiles.length < MAX_PROFILES) {
      grid.append(el('button', {
        class: 'profile-card add',
        type: 'button',
        'aria-label': 'Crear un perfil nuevo',
        onclick: () => draw(true),
      },
      el('span', { class: 'profile-avatar', 'aria-hidden': 'true', text: '＋' }),
      el('span', { class: 'profile-name', text: 'Nuevo perfil' })));
    }
    view.append(grid);

    if (!profiles.length && !showForm) {
      view.append(el('p', { style: 'color:var(--text-dim);margin-top:24px', text: 'Crea tu primer perfil para empezar a ver.' }));
    }

    if (showForm) {
      const form = createForm();
      view.append(form);
      form.querySelector('input').focus();
      return;
    }

    const footer = el('div', { class: 'profiles-footer' });
    if (profiles.length) {
      footer.append(el('button', {
        class: 'btn ghost',
        type: 'button',
        text: managing ? 'Listo' : 'Administrar perfiles',
        onclick: () => { managing = !managing; draw(); },
      }));
    }
    view.append(footer);
  }

  draw();
}
