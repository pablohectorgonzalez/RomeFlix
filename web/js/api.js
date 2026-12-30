// api.js — thin wrapper around the same-origin RomeFlix REST API.

const JSON_HEADERS = { 'Content-Type': 'application/json' };

/**
 * Perform a fetch and parse the JSON body. Server errors follow the
 * contract shape { "error": "mensaje" }, which we surface as Error.message.
 */
async function request(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new Error('No se pudo conectar con el servidor');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* body may be empty (e.g. DELETE) — that is fine */
  }
  if (!res.ok) {
    const message = data && data.error ? data.error : `Error del servidor (${res.status})`;
    throw new Error(message);
  }
  return data;
}

export const api = {
  status() {
    return request('/api/status');
  },

  scan() {
    return request('/api/scan', { method: 'POST' });
  },

  library(profileId) {
    const qs = profileId ? `?profile=${encodeURIComponent(profileId)}` : '';
    return request(`/api/library${qs}`);
  },

  item(id, profileId) {
    const qs = profileId ? `?profile=${encodeURIComponent(profileId)}` : '';
    return request(`/api/items/${encodeURIComponent(id)}${qs}`);
  },

  show(slug) {
    return request(`/api/shows/${encodeURIComponent(slug)}`);
  },

  search(query) {
    return request(`/api/search?q=${encodeURIComponent(query)}`);
  },

  async profiles() {
    const data = await request('/api/profiles');
    // Be liberal in what we accept: bare array or { profiles: [...] }.
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.profiles)) return data.profiles;
    return [];
  },

  createProfile(name, avatar) {
    return request('/api/profiles', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ name, avatar }),
    });
  },

  deleteProfile(id) {
    return request(`/api/profiles/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async progressMap(profileId) {
    const data = await request(`/api/progress?profile=${encodeURIComponent(profileId)}`);
    return data && typeof data === 'object' ? data : {};
  },

  saveProgress(profileId, itemId, position, duration) {
    return request('/api/progress', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ profile: profileId, item: itemId, position, duration }),
    });
  },

  /* ---------------- metadata / TMDB ---------------- */

  // Candidate matches for the "wrong match?" picker. Returns { candidates: [...] }.
  matches(id, query) {
    return request(`/api/items/${encodeURIComponent(id)}/matches?q=${encodeURIComponent(query || '')}`);
  },

  // Assign, lock or clear an item's metadata. body: { tmdbId, type, clear, lock }.
  setMetadata(id, body) {
    return request(`/api/items/${encodeURIComponent(id)}/metadata`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(body || {}),
    });
  },

  // Kick off a background enrichment pass. body: { id?, force? }.
  refreshMetadata(body) {
    return request('/api/metadata/refresh', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(body || {}),
    });
  },

  // Turn the metadata feature on/off for this server (session override).
  setMetaEnabled(enabled) {
    return request('/api/metadata/enabled', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ enabled: !!enabled }),
    });
  },

  /* ---------------- carpeta de videos (Ajustes) ---------------- */

  // { editable, current:{path,mode,available}, default, isDefault, places[] };
  // editable:false en la Raspberry Pi (allí mandan los discos USB).
  mediaSource() {
    return request('/api/media-source');
  },

  // Subcarpetas de una carpeta para el selector (sin path: la carpeta personal).
  browseFolder(path) {
    const qs = path ? `?path=${encodeURIComponent(path)}` : '';
    return request(`/api/media-source/browse${qs}`);
  },

  // mode: 'organize' (ordenar por nombre) | 'direct' (respetar mis carpetas).
  setMediaSource(path, mode) {
    return request('/api/media-source', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ path, mode }),
    });
  },

  resetMediaSource() {
    return request('/api/media-source', { method: 'DELETE' });
  },
};

/**
 * RomeFlix Mesh management client. Every call is same-origin: the RomeFlix
 * server reverse-proxies `/api/mesh/<x>` to the Share companion's `/api/<x>`
 * (a strict allowlist). If the mesh is disabled or Share is unreachable these
 * requests fail with a clear message, which the mesh screen surfaces friendly.
 */
export const mesh = {
  status() {
    return request('/api/mesh/status');
  },

  identity() {
    return request('/api/mesh/identity');
  },

  setName(name) {
    return request('/api/mesh/identity', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ name }),
    });
  },

  async shares() {
    const data = await request('/api/mesh/shares');
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.shares)) return data.shares;
    return [];
  },

  shareItem(itemId) {
    return request('/api/mesh/shares', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ itemId }),
    });
  },

  shareCategory(category) {
    return request('/api/mesh/shares/bulk', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ category }),
    });
  },

  unshare(shareId) {
    return request(`/api/mesh/shares/${encodeURIComponent(shareId)}`, { method: 'DELETE' });
  },

  async peers() {
    const data = await request('/api/mesh/peers');
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.peers)) return data.peers;
    return [];
  },

  addPeer(code) {
    return request('/api/mesh/peers', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ code }),
    });
  },

  removePeer(node8) {
    return request(`/api/mesh/peers/${encodeURIComponent(node8)}`, { method: 'DELETE' });
  },

  refreshPeer(node8) {
    return request(`/api/mesh/peers/${encodeURIComponent(node8)}/refresh`, { method: 'POST' });
  },
};

/** True for identifiers of remote (mesh) catalog items: mesh:<node8>:<shareId>. */
export function isMeshId(id) {
  return typeof id === 'string' && /^mesh:[a-f0-9]{8}:[a-f0-9]{40}$/.test(id);
}

/** Best-effort progress save that survives page unload. */
export function saveProgressBeacon(profileId, itemId, position, duration) {
  const payload = JSON.stringify({ profile: profileId, item: itemId, position, duration });
  if (navigator.sendBeacon) {
    const blob = new Blob([payload], { type: 'application/json' });
    if (navigator.sendBeacon('/api/progress', blob)) return;
  }
  fetch('/api/progress', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: payload,
    keepalive: true,
  }).catch(() => {});
}

export function thumbUrl(id) {
  return `/api/thumb/${encodeURIComponent(id)}.jpg`;
}

export function posterUrl(id) {
  return `/api/poster/${encodeURIComponent(id)}.jpg`;
}

export function backdropUrl(id) {
  return `/api/backdrop/${encodeURIComponent(id)}.jpg`;
}

export function streamUrl(id, { start = 0, quality = 'auto' } = {}) {
  const params = new URLSearchParams();
  if (start > 0) params.set('start', String(Math.floor(start)));
  if (quality && quality !== 'auto') params.set('quality', quality);
  const qs = params.toString();
  return `/api/stream/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`;
}
