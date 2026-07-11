// state.js — client-side persistent state (active profile, player prefs).

const PROFILE_KEY = 'romeflix.profile';
const VOLUME_KEY = 'romeflix.volume';
const MUTED_KEY = 'romeflix.muted';

/** @returns {{id:string,name:string,avatar:string}|null} */
export function getProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.id === 'string' && parsed.id) return parsed;
  } catch {
    /* corrupted storage — fall through */
  }
  return null;
}

export function setProfile(profile) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({
      id: profile.id,
      name: profile.name || '',
      avatar: profile.avatar || '🙂',
    }));
  } catch {
    /* private mode: profile just will not be remembered */
  }
}

export function clearProfile() {
  try {
    localStorage.removeItem(PROFILE_KEY);
  } catch { /* ignore */ }
}

export function getVolumePrefs() {
  let volume = 1;
  let muted = false;
  try {
    const v = parseFloat(localStorage.getItem(VOLUME_KEY));
    if (Number.isFinite(v) && v >= 0 && v <= 1) volume = v;
    muted = localStorage.getItem(MUTED_KEY) === '1';
  } catch { /* ignore */ }
  return { volume, muted };
}

export function setVolumePrefs(volume, muted) {
  try {
    localStorage.setItem(VOLUME_KEY, String(volume));
    localStorage.setItem(MUTED_KEY, muted ? '1' : '0');
  } catch { /* ignore */ }
}
