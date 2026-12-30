/* RomeFlix legacy bundle - GENERADO por web/build-legacy.sh, no editar. */
/*
 * Polyfills mínimos para los navegadores de televisores.
 *
 * esbuild transpila la SINTAXIS al construir el bundle legacy, pero no añade
 * APIs que falten en el motor. Estas son las únicas que usa RomeFlix y que no
 * existen en navegadores anteriores a ~Chrome 57 (habituales en Smart TVs).
 * Cada una se instala solo si falta, así que en un navegador moderno no hace
 * absolutamente nada.
 */
(function () {
  'use strict';

  // Chrome 54+
  if (!Object.entries) {
    Object.entries = function (obj) {
      var out = [];
      for (var key in Object(obj)) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) out.push([key, obj[key]]);
      }
      return out;
    };
  }

  // Chrome 57+
  if (!String.prototype.padStart) {
    String.prototype.padStart = function (target, pad) {
      var str = String(this);
      pad = pad === undefined ? ' ' : String(pad);
      if (str.length >= target || !pad) return str;
      var fill = '';
      while (fill.length < target - str.length) fill += pad;
      return fill.slice(0, target - str.length) + str;
    };
  }

  // Chrome 47+
  if (!Array.prototype.includes) {
    Array.prototype.includes = function (item) {
      return this.indexOf(item) !== -1;
    };
  }
  if (!String.prototype.includes) {
    String.prototype.includes = function (item, from) {
      return this.indexOf(item, from || 0) !== -1;
    };
  }

  // Chrome 49+. Solo se usa para construir/leer pares clave-valor, así que el
  // shim cubre append/get/has/toString y ser iterable con for..of.
  if (typeof window.URLSearchParams !== 'function') {
    var SearchParams = function (init) {
      this._pairs = [];
      if (typeof init === 'string' && init) {
        var parts = init.replace(/^\?/, '').split('&');
        for (var i = 0; i < parts.length; i++) {
          if (!parts[i]) continue;
          var eq = parts[i].indexOf('=');
          var k = eq === -1 ? parts[i] : parts[i].slice(0, eq);
          var v = eq === -1 ? '' : parts[i].slice(eq + 1);
          this._pairs.push([decode(k), decode(v)]);
        }
      } else if (init && typeof init === 'object') {
        for (var key in init) {
          if (Object.prototype.hasOwnProperty.call(init, key)) {
            this._pairs.push([String(key), String(init[key])]);
          }
        }
      }
    };
    function decode(value) {
      try { return decodeURIComponent(String(value).replace(/\+/g, ' ')); } catch (e) { return value; }
    }
    function encode(value) {
      return encodeURIComponent(String(value)).replace(/%20/g, '+');
    }
    SearchParams.prototype.append = function (k, v) { this._pairs.push([String(k), String(v)]); };
    SearchParams.prototype.set = function (k, v) {
      this.delete(k);
      this.append(k, v);
    };
    SearchParams.prototype.get = function (k) {
      for (var i = 0; i < this._pairs.length; i++) if (this._pairs[i][0] === String(k)) return this._pairs[i][1];
      return null;
    };
    SearchParams.prototype.has = function (k) { return this.get(k) !== null; };
    SearchParams.prototype.delete = function (k) {
      this._pairs = this._pairs.filter(function (p) { return p[0] !== String(k); });
    };
    SearchParams.prototype.forEach = function (fn, thisArg) {
      for (var i = 0; i < this._pairs.length; i++) fn.call(thisArg, this._pairs[i][1], this._pairs[i][0], this);
    };
    SearchParams.prototype.toString = function () {
      return this._pairs.map(function (p) { return encode(p[0]) + '=' + encode(p[1]); }).join('&');
    };
    if (typeof Symbol === 'function' && Symbol.iterator) {
      SearchParams.prototype[Symbol.iterator] = function () {
        var i = 0, pairs = this._pairs;
        return { next: function () { return i < pairs.length ? { value: pairs[i++], done: false } : { value: undefined, done: true }; } };
      };
    }
    window.URLSearchParams = SearchParams;
  }
})();
(() => {
  var __defProp = Object.defineProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __async = (__this, __arguments, generator) => {
    return new Promise((resolve, reject) => {
      var fulfilled = (value) => {
        try {
          step(generator.next(value));
        } catch (e) {
          reject(e);
        }
      };
      var rejected = (value) => {
        try {
          step(generator.throw(value));
        } catch (e) {
          reject(e);
        }
      };
      var step = (x) => x.done ? resolve(x.value) : Promise.resolve(x.value).then(fulfilled, rejected);
      step((generator = generator.apply(__this, __arguments)).next());
    });
  };

  // web/js/api.js
  var JSON_HEADERS = { "Content-Type": "application/json" };
  function request(url, options) {
    return __async(this, null, function* () {
      let res;
      try {
        res = yield fetch(url, options);
      } catch (e) {
        throw new Error("No se pudo conectar con el servidor");
      }
      let data = null;
      try {
        data = yield res.json();
      } catch (e) {
      }
      if (!res.ok) {
        const message = data && data.error ? data.error : `Error del servidor (${res.status})`;
        throw new Error(message);
      }
      return data;
    });
  }
  var api = {
    status() {
      return request("/api/status");
    },
    scan() {
      return request("/api/scan", { method: "POST" });
    },
    library(profileId) {
      const qs = profileId ? `?profile=${encodeURIComponent(profileId)}` : "";
      return request(`/api/library${qs}`);
    },
    item(id, profileId) {
      const qs = profileId ? `?profile=${encodeURIComponent(profileId)}` : "";
      return request(`/api/items/${encodeURIComponent(id)}${qs}`);
    },
    show(slug) {
      return request(`/api/shows/${encodeURIComponent(slug)}`);
    },
    search(query) {
      return request(`/api/search?q=${encodeURIComponent(query)}`);
    },
    profiles() {
      return __async(this, null, function* () {
        const data = yield request("/api/profiles");
        if (Array.isArray(data)) return data;
        if (data && Array.isArray(data.profiles)) return data.profiles;
        return [];
      });
    },
    createProfile(name, avatar) {
      return request("/api/profiles", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ name, avatar })
      });
    },
    deleteProfile(id) {
      return request(`/api/profiles/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    progressMap(profileId) {
      return __async(this, null, function* () {
        const data = yield request(`/api/progress?profile=${encodeURIComponent(profileId)}`);
        return data && typeof data === "object" ? data : {};
      });
    },
    saveProgress(profileId, itemId, position, duration) {
      return request("/api/progress", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ profile: profileId, item: itemId, position, duration })
      });
    },
    /* ---------------- metadata / TMDB ---------------- */
    // Candidate matches for the "wrong match?" picker. Returns { candidates: [...] }.
    matches(id, query) {
      return request(`/api/items/${encodeURIComponent(id)}/matches?q=${encodeURIComponent(query || "")}`);
    },
    // Assign, lock or clear an item's metadata. body: { tmdbId, type, clear, lock }.
    setMetadata(id, body) {
      return request(`/api/items/${encodeURIComponent(id)}/metadata`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify(body || {})
      });
    },
    // Kick off a background enrichment pass. body: { id?, force? }.
    refreshMetadata(body) {
      return request("/api/metadata/refresh", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify(body || {})
      });
    },
    // Turn the metadata feature on/off for this server (session override).
    setMetaEnabled(enabled) {
      return request("/api/metadata/enabled", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ enabled: !!enabled })
      });
    },
    /* ---------------- carpeta de videos (Ajustes) ---------------- */
    // { editable, current:{path,mode,available}, default, isDefault, places[] };
    // editable:false en la Raspberry Pi (allí mandan los discos USB).
    mediaSource() {
      return request("/api/media-source");
    },
    // Subcarpetas de una carpeta para el selector (sin path: la carpeta personal).
    browseFolder(path) {
      const qs = path ? `?path=${encodeURIComponent(path)}` : "";
      return request(`/api/media-source/browse${qs}`);
    },
    // mode: 'organize' (ordenar por nombre) | 'direct' (respetar mis carpetas).
    setMediaSource(path, mode) {
      return request("/api/media-source", {
        method: "PUT",
        headers: JSON_HEADERS,
        body: JSON.stringify({ path, mode })
      });
    },
    resetMediaSource() {
      return request("/api/media-source", { method: "DELETE" });
    }
  };
  var mesh = {
    status() {
      return request("/api/mesh/status");
    },
    identity() {
      return request("/api/mesh/identity");
    },
    setName(name) {
      return request("/api/mesh/identity", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ name })
      });
    },
    shares() {
      return __async(this, null, function* () {
        const data = yield request("/api/mesh/shares");
        if (Array.isArray(data)) return data;
        if (data && Array.isArray(data.shares)) return data.shares;
        return [];
      });
    },
    shareItem(itemId) {
      return request("/api/mesh/shares", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ itemId })
      });
    },
    shareCategory(category) {
      return request("/api/mesh/shares/bulk", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ category })
      });
    },
    unshare(shareId) {
      return request(`/api/mesh/shares/${encodeURIComponent(shareId)}`, { method: "DELETE" });
    },
    peers() {
      return __async(this, null, function* () {
        const data = yield request("/api/mesh/peers");
        if (Array.isArray(data)) return data;
        if (data && Array.isArray(data.peers)) return data.peers;
        return [];
      });
    },
    addPeer(code) {
      return request("/api/mesh/peers", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ code })
      });
    },
    removePeer(node8) {
      return request(`/api/mesh/peers/${encodeURIComponent(node8)}`, { method: "DELETE" });
    },
    refreshPeer(node8) {
      return request(`/api/mesh/peers/${encodeURIComponent(node8)}/refresh`, { method: "POST" });
    }
  };
  function isMeshId(id) {
    return typeof id === "string" && /^mesh:[a-f0-9]{8}:[a-f0-9]{40}$/.test(id);
  }
  function saveProgressBeacon(profileId, itemId, position, duration) {
    const payload = JSON.stringify({ profile: profileId, item: itemId, position, duration });
    if (navigator.sendBeacon) {
      const blob = new Blob([payload], { type: "application/json" });
      if (navigator.sendBeacon("/api/progress", blob)) return;
    }
    fetch("/api/progress", {
      method: "POST",
      headers: JSON_HEADERS,
      body: payload,
      keepalive: true
    }).catch(() => {
    });
  }
  function thumbUrl(id) {
    return `/api/thumb/${encodeURIComponent(id)}.jpg`;
  }
  function posterUrl(id) {
    return `/api/poster/${encodeURIComponent(id)}.jpg`;
  }
  function backdropUrl(id) {
    return `/api/backdrop/${encodeURIComponent(id)}.jpg`;
  }
  function streamUrl(id, { start = 0, quality = "auto" } = {}) {
    const params = new URLSearchParams();
    if (start > 0) params.set("start", String(Math.floor(start)));
    if (quality && quality !== "auto") params.set("quality", quality);
    const qs = params.toString();
    return `/api/stream/${encodeURIComponent(id)}${qs ? `?${qs}` : ""}`;
  }

  // web/js/state.js
  var PROFILE_KEY = "romeflix.profile";
  var VOLUME_KEY = "romeflix.volume";
  var MUTED_KEY = "romeflix.muted";
  function getProfile() {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.id === "string" && parsed.id) return parsed;
    } catch (e) {
    }
    return null;
  }
  function setProfile(profile) {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify({
        id: profile.id,
        name: profile.name || "",
        avatar: profile.avatar || "\u{1F642}"
      }));
    } catch (e) {
    }
  }
  function clearProfile() {
    try {
      localStorage.removeItem(PROFILE_KEY);
    } catch (e) {
    }
  }
  function getVolumePrefs() {
    let volume = 1;
    let muted = false;
    try {
      const v = parseFloat(localStorage.getItem(VOLUME_KEY));
      if (Number.isFinite(v) && v >= 0 && v <= 1) volume = v;
      muted = localStorage.getItem(MUTED_KEY) === "1";
    } catch (e) {
    }
    return { volume, muted };
  }
  function setVolumePrefs(volume, muted) {
    try {
      localStorage.setItem(VOLUME_KEY, String(volume));
      localStorage.setItem(MUTED_KEY, muted ? "1" : "0");
    } catch (e) {
    }
  }

  // web/js/ui.js
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key === "html") node.innerHTML = value;
      else if (key.startsWith("on") && typeof value === "function") {
        node.addEventListener(key.slice(2), value);
      } else node.setAttribute(key, String(value));
    }
    for (const child of children) {
      if (child == null) continue;
      node.append(child);
    }
    return node;
  }
  var ICONS = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
    chevronLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 19l-7-7 7-7"/></svg>',
    chevronRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
    rewind10: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6"/><text x="8.6" y="16.4" font-size="7.5" font-weight="bold" fill="currentColor" stroke="none" font-family="system-ui,sans-serif">10</text></svg>',
    forward10: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5V2l5 4-5 4V7a6 6 0 1 0 6 6"/><text x="8.6" y="16.4" font-size="7.5" font-weight="bold" fill="currentColor" stroke="none" font-family="system-ui,sans-serif">10</text></svg>',
    volume: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16.5 12a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"/><path d="M14 3.8v2.1a6.5 6.5 0 0 1 0 12.2v2.1a8.5 8.5 0 0 0 0-16.4z"/></svg>',
    muted: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16 9l5 5m0-5l-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>',
    fullscreen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    exitFullscreen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5v14l9-7zM17 5h2v14h-2z"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5"/></svg>',
    drive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M5 13l2.2-7.1A2 2 0 0 1 9.1 4.5h5.8a2 2 0 0 1 1.9 1.4L19 13"/><path d="M16.5 16.5h.01M13 16.5h.01"/></svg>',
    server: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5"/></svg>',
    mesh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="6" r="2.4"/><circle cx="19" cy="6" r="2.4"/><circle cx="12" cy="18" r="2.4"/><path d="M6.9 7.4l4 8.4M17.1 7.4l-4 8.4M7.3 6h9.4"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.7l7.4-4.4M8.3 13.3l7.4 4.4"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7 0l2.5-2.5a5 5 0 0 0-7-7L11 5"/><path d="M14 11a5 5 0 0 0-7 0L4.5 13.5a5 5 0 0 0 7 7L13 19"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>'
  };
  function icon(name, className = "icon") {
    const span = el("span", { class: className, "aria-hidden": "true" });
    span.innerHTML = ICONS[name] || "";
    return span;
  }
  function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return "";
    const total = Math.round(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor(total % 3600 / 60);
    if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
    if (m > 0) return `${m} min`;
    return `${total} s`;
  }
  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
    const total = Math.floor(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor(total % 3600 / 60);
    const s = total % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }
  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return "\u2014";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    const digits = value >= 100 || unit === 0 ? 0 : 1;
    return `${value.toLocaleString("es-ES", { maximumFractionDigits: digits })} ${units[unit]}`;
  }
  function resolutionLabel(item) {
    const h = item && item.height;
    if (!Number.isFinite(h) || h <= 0) return "";
    if (h >= 2e3) return "4K";
    if (h >= 1030) return `${h}p`;
    return `${h}p`;
  }
  var CATEGORY_LABELS = {
    movies: "Pel\xEDculas",
    shows: "Series",
    home: "Videos familiares"
  };
  function categoryLabel(category) {
    if (!category) return "";
    if (CATEGORY_LABELS[category]) return CATEGORY_LABELS[category];
    return category.charAt(0).toUpperCase() + category.slice(1);
  }
  function slugify(text) {
    const slug = String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return slug || "sin-titulo";
  }
  function progressFraction(progress, itemDuration) {
    if (progress == null) return 0;
    let fraction = 0;
    if (typeof progress === "number") {
      fraction = progress <= 1 ? progress : itemDuration ? progress / itemDuration : 0;
    } else if (typeof progress === "object") {
      const pos = Number(progress.position);
      const dur = Number(progress.duration) || Number(itemDuration);
      if (Number.isFinite(pos) && dur > 0) fraction = pos / dur;
    }
    if (!Number.isFinite(fraction)) return 0;
    return Math.min(1, Math.max(0, fraction));
  }
  function spinner() {
    return el("div", { class: "spinner", role: "status", "aria-label": "Cargando\u2026" });
  }
  function emptyState(emoji, title, text, ...actions) {
    const box = el(
      "div",
      { class: "empty-state" },
      el("div", { class: "emoji", "aria-hidden": "true", text: emoji }),
      el("h2", { text: title }),
      el("p", { text })
    );
    if (actions.length) box.append(el("div", { class: "actions" }, ...actions));
    return box;
  }
  function errorState(message, onRetry) {
    const retry = el("button", { class: "btn primary", type: "button", onclick: onRetry }, "Reintentar");
    return emptyState("\u{1F4E1}", "Algo sali\xF3 mal", message || "No se pudo conectar con el servidor.", retry);
  }
  function cardPlaceholder(item, emoji) {
    return el(
      "div",
      { class: "card-placeholder" },
      el("span", { "aria-hidden": "true", text: emoji }),
      el("span", { class: "ph-title", text: item.title || "" })
    );
  }
  function createCard(item) {
    const isShow = item.type === "show";
    const href = isShow ? `#/show/${item.id.startsWith("show:") ? item.id.slice(5) : slugify(item.title)}` : `#/item/${item.id}`;
    let titleText = item.metaTitle || item.title || "Sin t\xEDtulo";
    let metaText;
    if (isShow) {
      const n = Number(item.itemCount);
      metaText = Number.isFinite(n) && n > 0 ? `${n} episodio${n === 1 ? "" : "s"}` : "Serie";
    } else if (item.type === "episode" && item.show) {
      titleText = item.show;
      const se = Number.isFinite(item.season) && Number.isFinite(item.episode) ? `T${item.season} E${item.episode} \xB7 ` : "";
      metaText = `${se}${item.metaTitle || item.title || ""}`;
    } else {
      metaText = [item.metaYear || item.year, formatDuration(item.duration)].filter(Boolean).join(" \xB7 ");
    }
    const isMesh = typeof item.id === "string" && item.id.startsWith("mesh:");
    const card = el("a", { class: "card", href, "aria-label": titleText });
    const thumbWrap = el("div", { class: "card-thumb" });
    if (isShow) {
      if (item.meta && item.meta.posterItemId) {
        const img = el("img", {
          loading: "lazy",
          decoding: "async",
          alt: "",
          draggable: "false",
          src: posterUrl(item.meta.posterItemId)
        });
        img.addEventListener("error", () => {
          img.remove();
          thumbWrap.prepend(cardPlaceholder(item, "\u{1F4FA}"));
        });
        thumbWrap.append(img);
      } else {
        thumbWrap.append(cardPlaceholder(item, "\u{1F4FA}"));
      }
    } else if (item.hasThumb === false) {
      thumbWrap.append(cardPlaceholder(item, "\u{1F3AC}"));
    } else {
      const img = el("img", {
        loading: "lazy",
        decoding: "async",
        alt: "",
        draggable: "false",
        src: thumbUrl(item.id)
      });
      img.addEventListener("error", () => {
        img.remove();
        thumbWrap.prepend(cardPlaceholder(item, "\u{1F3AC}"));
      });
      thumbWrap.append(img);
    }
    if (isMesh) {
      const badge = el("div", { class: "card-node-badge", title: `Compartido por ${item.nodeName || "otro nodo"}` });
      badge.innerHTML = ICONS.mesh;
      badge.append(el("span", { class: "txt", text: item.nodeName || "En la red" }));
      thumbWrap.append(badge);
    }
    const rating = Number(isShow && item.meta ? item.meta.tmdbRating : item.tmdbRating);
    if (Number.isFinite(rating) && rating > 0) {
      const src = item.meta && item.meta.source || item.metaSource;
      const ratingLabel = src === "mal" ? "MAL" : src === "anilist" ? "AniList" : "TMDB";
      thumbWrap.append(el(
        "div",
        { class: "rating-badge", "aria-label": `Valoraci\xF3n ${ratingLabel} ${rating.toFixed(1)}` },
        `${ratingLabel} \u2605 ${rating.toFixed(1)}`
      ));
    }
    const fraction = progressFraction(item.progress, item.duration);
    if (fraction > 0.01) {
      thumbWrap.append(
        el(
          "div",
          { class: "progress-track", "aria-hidden": "true" },
          el("div", { class: "progress-fill", style: `width:${(fraction * 100).toFixed(1)}%` })
        )
      );
    }
    card.append(
      thumbWrap,
      el("h3", { class: "card-title", text: titleText }),
      el("p", { class: "card-meta", text: metaText || "" })
    );
    return card;
  }
  function createRow(row) {
    const section = el("section", { class: "row" });
    section.append(el("h2", { class: "row-title", text: row.title || "" }));
    const track = el("div", { class: "row-track" });
    for (const item of row.items) track.append(createCard(item));
    const left = el("button", { class: "row-arrow left", type: "button", "aria-label": "Desplazar a la izquierda" });
    left.innerHTML = ICONS.chevronLeft;
    const right = el("button", { class: "row-arrow right", type: "button", "aria-label": "Desplazar a la derecha" });
    right.innerHTML = ICONS.chevronRight;
    const wrap = el("div", { class: "row-wrap" }, left, track, right);
    section.append(wrap);
    const page = () => Math.max(200, track.clientWidth * 0.9);
    left.addEventListener("click", () => track.scrollBy({ left: -page(), behavior: "smooth" }));
    right.addEventListener("click", () => track.scrollBy({ left: page(), behavior: "smooth" }));
    const updateArrows = () => {
      const max = track.scrollWidth - track.clientWidth;
      left.classList.toggle("hidden", track.scrollLeft <= 4);
      right.classList.toggle("hidden", track.scrollLeft >= max - 4);
    };
    track.addEventListener("scroll", updateArrows, { passive: true });
    requestAnimationFrame(updateArrows);
    enableDragScroll(track);
    return section;
  }
  function enableDragScroll(track) {
    let pointerId = null;
    let startX = 0;
    let startScroll = 0;
    let dragged = false;
    track.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      pointerId = e.pointerId;
      startX = e.clientX;
      startScroll = track.scrollLeft;
      dragged = false;
    });
    track.addEventListener("pointermove", (e) => {
      if (pointerId === null || e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      if (!dragged && Math.abs(dx) > 6) {
        dragged = true;
        track.classList.add("dragging");
        try {
          track.setPointerCapture(pointerId);
        } catch (e2) {
        }
      }
      if (dragged) track.scrollLeft = startScroll - dx;
    });
    const finish = (e) => {
      if (pointerId === null || e && e.pointerId !== pointerId) return;
      pointerId = null;
      track.classList.remove("dragging");
    };
    track.addEventListener("pointerup", finish);
    track.addEventListener("pointercancel", finish);
    track.addEventListener("click", (e) => {
      if (dragged) {
        e.preventDefault();
        e.stopPropagation();
        dragged = false;
      }
    }, true);
  }

  // web/js/profiles.js
  var profiles_exports = {};
  __export(profiles_exports, {
    render: () => render
  });
  var AVATARS = ["\u{1F600}", "\u{1F60E}", "\u{1F920}", "\u{1F47B}", "\u{1F916}", "\u{1F98A}", "\u{1F43C}", "\u{1F438}", "\u{1F984}", "\u{1F419}", "\u{1F37F}", "\u{1F3AC}", "\u{1F680}", "\u{1F335}", "\u{1F42F}", "\u{1F47D}"];
  var MAX_PROFILES = 8;
  function render(root) {
    return __async(this, null, function* () {
      root.append(spinner());
      let profiles;
      try {
        profiles = yield api.profiles();
      } catch (err) {
        root.innerHTML = "";
        root.append(el("div", { class: "view" }, errorState(err.message, () => {
          root.innerHTML = "";
          render(root);
        })));
        return;
      }
      root.innerHTML = "";
      const view = el("div", { class: "profiles-view" });
      root.append(view);
      let managing = false;
      function selectProfile(profile) {
        setProfile(profile);
        location.hash = "#/home";
      }
      function deleteProfile(profile) {
        return __async(this, null, function* () {
          const sure = window.confirm(`\xBFSeguro que quieres borrar el perfil \xAB${profile.name}\xBB? Se perder\xE1 su historial de reproducci\xF3n.`);
          if (!sure) return;
          try {
            yield api.deleteProfile(profile.id);
            const current = getProfile();
            if (current && current.id === profile.id) clearProfile();
            profiles = yield api.profiles();
            draw();
          } catch (err) {
            window.alert(`No se pudo borrar el perfil: ${err.message}`);
          }
        });
      }
      function profileCard(profile) {
        const card = el(
          "button",
          {
            class: "profile-card",
            type: "button",
            "aria-label": managing ? `Borrar perfil ${profile.name}` : `Entrar como ${profile.name}`,
            onclick: () => managing ? deleteProfile(profile) : selectProfile(profile)
          },
          el("span", { class: "profile-avatar", "aria-hidden": "true", text: profile.avatar || "\u{1F642}" }),
          el("span", { class: "profile-name", text: profile.name || "Perfil" }),
          el("span", { class: "delete-badge", "aria-hidden": "true", text: "\u2715" })
        );
        return card;
      }
      function createForm() {
        const form = el("form", { class: "profile-form" });
        form.append(el("h2", { text: "Nuevo perfil" }));
        const errorLine = el("p", { class: "form-error", hidden: "" });
        form.append(errorLine);
        form.append(el("label", { for: "profile-name-input", text: "Nombre" }));
        const nameInput = el("input", {
          id: "profile-name-input",
          type: "text",
          maxlength: "24",
          required: "",
          placeholder: "Ej.: Mam\xE1, Pablo, Peques\u2026",
          autocomplete: "off"
        });
        form.append(nameInput);
        form.append(el("label", { text: "Avatar" }));
        let selectedAvatar = AVATARS[Math.floor(Math.random() * AVATARS.length)];
        const picker = el("div", { class: "avatar-picker", role: "radiogroup", "aria-label": "Elige un avatar" });
        for (const emoji of AVATARS) {
          const option = el("button", {
            class: `avatar-option${emoji === selectedAvatar ? " selected" : ""}`,
            type: "button",
            role: "radio",
            "aria-checked": emoji === selectedAvatar ? "true" : "false",
            "aria-label": `Avatar ${emoji}`,
            text: emoji
          });
          option.addEventListener("click", () => {
            selectedAvatar = emoji;
            for (const b of picker.children) {
              b.classList.toggle("selected", b === option);
              b.setAttribute("aria-checked", b === option ? "true" : "false");
            }
          });
          picker.append(option);
        }
        form.append(picker);
        const cancelBtn = el("button", { class: "btn ghost", type: "button", text: "Cancelar", onclick: () => draw() });
        const submitBtn = el("button", { class: "btn primary", type: "submit", text: "Crear perfil" });
        form.append(el("div", { class: "form-actions" }, cancelBtn, submitBtn));
        form.addEventListener("submit", (e) => __async(null, null, function* () {
          e.preventDefault();
          const name = nameInput.value.trim();
          if (!name) {
            errorLine.textContent = "Escribe un nombre para el perfil.";
            errorLine.hidden = false;
            return;
          }
          submitBtn.disabled = true;
          try {
            const created = yield api.createProfile(name, selectedAvatar);
            profiles = yield api.profiles();
            const record = created && created.id ? created : profiles.find((p) => p.name === name) || null;
            if (record) selectProfile(record);
            else draw();
          } catch (err) {
            errorLine.textContent = err.message;
            errorLine.hidden = false;
            submitBtn.disabled = false;
          }
        }));
        return form;
      }
      function draw(showForm = false) {
        view.innerHTML = "";
        view.append(el("p", { class: "profiles-logo", text: "ROMEFLIX" }));
        view.append(el("h1", { class: "profiles-title", text: "\xBFQui\xE9n est\xE1 viendo?" }));
        const grid = el("div", { class: `profiles-grid${managing ? " managing" : ""}` });
        for (const profile of profiles) grid.append(profileCard(profile));
        if (!managing && profiles.length < MAX_PROFILES) {
          grid.append(el(
            "button",
            {
              class: "profile-card add",
              type: "button",
              "aria-label": "Crear un perfil nuevo",
              onclick: () => draw(true)
            },
            el("span", { class: "profile-avatar", "aria-hidden": "true", text: "\uFF0B" }),
            el("span", { class: "profile-name", text: "Nuevo perfil" })
          ));
        }
        view.append(grid);
        if (!profiles.length && !showForm) {
          view.append(el("p", { style: "color:var(--text-dim);margin-top:24px", text: "Crea tu primer perfil para empezar a ver." }));
        }
        if (showForm) {
          const form = createForm();
          view.append(form);
          form.querySelector("input").focus();
          return;
        }
        const footer = el("div", { class: "profiles-footer" });
        if (profiles.length) {
          footer.append(el("button", {
            class: "btn ghost",
            type: "button",
            text: managing ? "Listo" : "Administrar perfiles",
            onclick: () => {
              managing = !managing;
              draw();
            }
          }));
        }
        view.append(footer);
      }
      draw();
    });
  }

  // web/js/home.js
  var home_exports = {};
  __export(home_exports, {
    render: () => render2
  });
  function buildHero(item) {
    const hero = el("section", { class: "hero", "aria-label": "Destacado" });
    hero.style.backgroundImage = `url("${thumbUrl(item.id)}")`;
    const kicker = item.type === "episode" && item.show ? "Serie destacada" : `${categoryLabel(item.category) || "Destacado"}`;
    const titleText = item.type === "episode" && item.show ? item.show : item.metaTitle || item.title || "";
    const metaParts = [];
    if (item.type === "episode" && Number.isFinite(item.season) && Number.isFinite(item.episode)) {
      metaParts.push(`T${item.season} E${item.episode} \xB7 ${item.metaTitle || item.title || ""}`);
    }
    const year = item.metaYear || item.year;
    if (year) metaParts.push(String(year));
    const dur = formatDuration(item.duration);
    if (dur) metaParts.push(dur);
    const genres = item.meta && Array.isArray(item.meta.genres) && item.meta.genres || (Array.isArray(item.genres) ? item.genres : null);
    if (genres && genres.length) metaParts.push(genres.slice(0, 2).filter(Boolean).join(" \xB7 "));
    const playBtn = el("a", { class: "btn primary", href: `#/player/${item.id}` });
    playBtn.append(icon("play"), "Reproducir");
    const infoBtn = el("a", { class: "btn", href: `#/item/${item.id}` });
    infoBtn.append(icon("info"), "M\xE1s informaci\xF3n");
    hero.append(el(
      "div",
      { class: "hero-content" },
      el("p", { class: "hero-kicker", text: kicker }),
      el("h1", { class: "hero-title", text: titleText }),
      el("p", { class: "hero-meta", text: metaParts.join(" \xB7 ") }),
      el("div", { class: "hero-actions" }, playBtn, infoBtn)
    ));
    return hero;
  }
  function render2(root) {
    return __async(this, null, function* () {
      const profile = getProfile();
      root.append(spinner());
      let data;
      try {
        data = yield api.library(profile.id);
      } catch (err) {
        root.innerHTML = "";
        root.append(el("div", { class: "view" }, errorState(err.message, () => {
          root.innerHTML = "";
          render2(root);
        })));
        return;
      }
      root.innerHTML = "";
      const rows = (data && Array.isArray(data.rows) ? data.rows : []).filter((row) => Array.isArray(row.items) && row.items.length > 0);
      if (!rows.length) {
        const scanBtn = el("button", { class: "btn primary", type: "button" }, "Buscar contenido ahora");
        scanBtn.addEventListener("click", () => __async(null, null, function* () {
          scanBtn.disabled = true;
          scanBtn.textContent = "Escaneando\u2026";
          try {
            yield api.scan();
          } catch (e) {
          }
          setTimeout(() => {
            root.innerHTML = "";
            render2(root);
          }, 4e3);
        }));
        root.append(el(
          "div",
          { class: "view" },
          emptyState(
            "\u{1F4C0}",
            "Tu biblioteca est\xE1 vac\xEDa",
            "Conecta un disco USB con tus videos para empezar. RomeFlix lo detectar\xE1 y catalogar\xE1 autom\xE1ticamente.",
            scanBtn,
            el("a", { class: "btn ghost", href: "#/settings", text: "Ir a Ajustes" })
          )
        ));
        return;
      }
      const container = el("div", { class: "view full-bleed" });
      const heroRow = rows.find((r) => r.key === "recent") || rows[0];
      const heroPool = heroRow.items.filter((i) => i.type !== "show");
      if (heroPool.length) {
        const heroItem = heroPool[Math.floor(Math.random() * heroPool.length)];
        container.append(buildHero(heroItem));
      } else {
        container.append(el("div", { style: `height:var(--header-h)` }));
      }
      const rowsBox = el("div", { class: "rows" });
      for (const row of rows) rowsBox.append(createRow(row));
      container.append(rowsBox);
      root.append(container);
    });
  }

  // web/js/detail.js
  var detail_exports = {};
  __export(detail_exports, {
    render: () => render3
  });
  function render3(root, params) {
    return __async(this, null, function* () {
      const id = params[0];
      const profile = getProfile();
      root.append(spinner());
      let item;
      try {
        item = yield api.item(id, profile.id);
      } catch (err) {
        root.innerHTML = "";
        root.append(el("div", { class: "view" }, errorState(err.message, () => {
          root.innerHTML = "";
          render3(root, params);
        })));
        return;
      }
      root.innerHTML = "";
      document.title = `RomeFlix \u2014 ${item.title || "Detalle"}`;
      const isMesh = isMeshId(item.id);
      const meta = item.meta && typeof item.meta === "object" && item.meta.status === "ok" ? item.meta : null;
      const view = el("div", { class: "view full-bleed" });
      const backdrop = el("div", { class: "detail-backdrop" });
      const backdropSrc = isMesh ? thumbUrl(item.id) : backdropUrl(item.id);
      backdrop.style.backgroundImage = `url("${backdropSrc}")`;
      view.append(backdrop);
      const backLink = el("a", { class: "back-link", href: "#/home" });
      backLink.append(icon("back"), "Volver");
      backLink.addEventListener("click", (e) => {
        if (history.length > 1) {
          e.preventDefault();
          history.back();
        }
      });
      view.append(backLink);
      const body = el("div", { class: "detail-body" });
      const posterBox = el("div", { class: "detail-poster" });
      const posterImg = el("img", { alt: "", src: posterUrl(item.id), loading: "lazy", decoding: "async" });
      posterImg.addEventListener("error", () => {
        posterBox.remove();
      });
      posterBox.append(posterImg);
      body.append(posterBox);
      const info = el("div", { class: "detail-info" });
      const displayTitle = meta && meta.title || item.title || "Sin t\xEDtulo";
      info.append(el("h1", { class: "detail-title", text: displayTitle }));
      const chips = el("div", { class: "meta-chips" });
      if (item.type === "episode" && Number.isFinite(item.season) && Number.isFinite(item.episode)) {
        chips.append(el("span", { class: "chip accent", text: `T${item.season} \xB7 E${item.episode}` }));
      }
      const displayYear = meta && meta.year || item.year;
      if (displayYear) chips.append(el("span", { class: "chip", text: String(displayYear) }));
      const rating = meta && Number(meta.tmdbRating);
      if (Number.isFinite(rating) && rating > 0) {
        const src = item.meta && item.meta.source || item.metaSource;
        const ratingLabel = src === "mal" ? "MAL" : src === "anilist" ? "AniList" : "TMDB";
        chips.append(el("span", { class: "chip rating", text: `${ratingLabel} \u2605 ${rating.toFixed(1)}` }));
      }
      const dur = formatDuration(item.duration);
      if (dur) chips.append(el("span", { class: "chip", text: dur }));
      const res = resolutionLabel(item);
      if (res) chips.append(el("span", { class: "chip", text: res }));
      const cat = categoryLabel(item.category);
      if (cat) chips.append(el("span", { class: "chip", text: cat }));
      if (item.vcodec) chips.append(el("span", { class: "chip", text: String(item.vcodec).toUpperCase() }));
      info.append(chips);
      if (meta && Array.isArray(meta.genres) && meta.genres.length) {
        const genresRow = el("div", { class: "meta-chips genres" });
        for (const g of meta.genres.filter(Boolean)) genresRow.append(el("span", { class: "chip", text: g }));
        info.append(genresRow);
      }
      if (meta && meta.overview) {
        info.append(el("p", { class: "detail-overview", text: meta.overview }));
      }
      const resume = Number(item.resumePosition);
      const duration = Number(item.duration);
      const canResume = Number.isFinite(resume) && resume > 10 && Number.isFinite(duration) && duration > 0 && resume < duration * 0.92;
      if (canResume) {
        const pct = Math.round(resume / duration * 100);
        info.append(el(
          "div",
          { class: "detail-progress" },
          el("div", { class: "bar" }, el("div", { style: `width:${pct}%` })),
          el("p", { text: `Llevas visto el ${pct} % (${formatTime(resume)} de ${formatTime(duration)})` })
        ));
      }
      const actions = el("div", { class: "detail-actions" });
      if (canResume) {
        const resumeBtn = el("a", { class: "btn primary", href: `#/player/${item.id}?t=${Math.floor(resume)}` });
        resumeBtn.append(icon("play"), `Reanudar desde ${formatTime(resume)}`);
        const restartBtn = el("a", { class: "btn", href: `#/player/${item.id}?t=0` });
        restartBtn.append(icon("refresh"), "Desde el principio");
        actions.append(resumeBtn, restartBtn);
      } else {
        const playBtn = el("a", { class: "btn primary", href: `#/player/${item.id}?t=0` });
        playBtn.append(icon("play"), "Reproducir");
        actions.append(playBtn);
      }
      if (item.type === "episode" && item.show && !isMesh) {
        actions.append(el("a", { class: "btn ghost", href: `#/show/${slugify(item.show)}`, text: `Ver la serie completa` }));
      }
      info.append(actions);
      if (isMesh) {
        info.append(el("p", { class: "detail-file", text: `Compartido en la red por ${item.nodeName || "otro nodo"}` }));
      }
      const fileBits = [];
      if (item.container) fileBits.push(item.container);
      if (item.width && item.height) fileBits.push(`${item.width}\xD7${item.height}`);
      const bytes = Number.isFinite(item.size) ? item.size : Number(item.length);
      if (Number.isFinite(bytes) && bytes > 0) fileBits.push(formatBytes(bytes));
      if (fileBits.length) {
        info.append(el("p", { class: "detail-file", text: `Archivo: ${fileBits.join(" \xB7 ")}` }));
      }
      if (!isMesh && item.meta && (item.category === "movies" || item.category === "shows")) {
        info.append(buildMatchControl(item, meta));
      }
      body.append(info);
      view.append(body);
      root.append(view);
    });
  }
  function buildMatchControl(item, meta) {
    const wrap = el("div", { class: "match-control" });
    const toggle = el(
      "button",
      { class: "match-toggle", type: "button", "aria-expanded": "false" },
      "\xBFCoincidencia incorrecta?"
    );
    const panel2 = el("div", { class: "match-panel", hidden: "" });
    wrap.append(toggle, panel2);
    let built = false;
    toggle.addEventListener("click", () => {
      const open = panel2.hidden;
      panel2.hidden = !open;
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      if (open && !built) {
        built = true;
        buildMatchPanel(item, meta, panel2);
      }
    });
    return wrap;
  }
  function buildMatchPanel(item, meta, panel2) {
    const form = el("form", { class: "match-search" });
    const input = el("input", {
      type: "text",
      value: item.show || item.title || "",
      placeholder: "Buscar en TMDB\u2026",
      "aria-label": "Buscar t\xEDtulo en TMDB"
    });
    const searchBtn = el("button", { class: "btn small primary", type: "submit" }, "Buscar");
    form.append(input, searchBtn);
    const note = el("p", { class: "match-note", role: "status" });
    const results = el("div", { class: "match-results" });
    panel2.append(form, note, results);
    function runSearch() {
      return __async(this, null, function* () {
        const q = input.value.trim();
        if (!q) return;
        results.innerHTML = "";
        note.textContent = "Buscando\u2026";
        searchBtn.disabled = true;
        let data;
        try {
          data = yield api.matches(item.id, q);
        } catch (err) {
          note.textContent = err.message || "No se pudo buscar.";
          searchBtn.disabled = false;
          return;
        }
        searchBtn.disabled = false;
        const candidates = data && Array.isArray(data.candidates) ? data.candidates : [];
        if (!candidates.length) {
          note.textContent = "Sin resultados. Prueba con otro t\xEDtulo.";
          return;
        }
        note.textContent = "";
        for (const c of candidates) results.append(candidateRow(item, c, note));
      });
    }
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      runSearch();
    });
    if (item.meta && typeof item.meta === "object" && item.meta.source) {
      const clearBtn = el(
        "button",
        { class: "btn small ghost", type: "button", style: "margin-top:12px" },
        "Quitar metadatos"
      );
      clearBtn.addEventListener("click", () => __async(null, null, function* () {
        clearBtn.disabled = true;
        note.textContent = "Quitando metadatos\u2026";
        try {
          yield api.setMetadata(item.id, { clear: true });
          note.textContent = "Metadatos quitados. Actualizando\u2026";
          setTimeout(() => location.reload(), 700);
        } catch (err) {
          note.textContent = err.message || "No se pudo quitar.";
          clearBtn.disabled = false;
        }
      }));
      panel2.append(clearBtn);
    }
    runSearch();
  }
  function candidateRow(item, candidate, note) {
    const row = el("button", { class: "match-candidate", type: "button" });
    const thumb = el("div", { class: "match-cand-thumb" });
    if (candidate.posterUrl) {
      const img = el("img", { src: candidate.posterUrl, alt: "", loading: "lazy", decoding: "async" });
      img.addEventListener("error", () => img.remove());
      thumb.append(img);
    }
    const year = candidate.year ? ` (${candidate.year})` : "";
    const infoBox = el(
      "div",
      { class: "match-cand-info" },
      el("h4", { text: `${candidate.title || "Sin t\xEDtulo"}${year}` }),
      el("p", { text: candidate.overview || "" })
    );
    row.append(thumb, infoBox);
    row.addEventListener("click", () => __async(null, null, function* () {
      note.textContent = "Aplicando\u2026";
      try {
        yield api.setMetadata(item.id, { tmdbId: candidate.tmdbId, type: candidate.type });
        note.textContent = "Aplicado. Actualizando\u2026";
        setTimeout(() => location.reload(), 700);
      } catch (err) {
        note.textContent = err.message || "No se pudo aplicar.";
      }
    }));
    return row;
  }

  // web/js/show.js
  var show_exports = {};
  __export(show_exports, {
    render: () => render4
  });
  function render4(root, params) {
    return __async(this, null, function* () {
      var _a, _b;
      const slug = params[0];
      const profile = getProfile();
      root.append(spinner());
      let show;
      let progressMap = {};
      try {
        [show, progressMap] = yield Promise.all([
          api.show(slug),
          api.progressMap(profile.id).catch(() => ({}))
        ]);
      } catch (err) {
        root.innerHTML = "";
        root.append(el("div", { class: "view" }, errorState(err.message, () => {
          root.innerHTML = "";
          render4(root, params);
        })));
        return;
      }
      root.innerHTML = "";
      document.title = `RomeFlix \u2014 ${show.title || "Serie"}`;
      const seasons = (Array.isArray(show.seasons) ? show.seasons : []).filter((s) => Array.isArray(s.episodes) && s.episodes.length).sort((a, b) => (a.season || 0) - (b.season || 0));
      const view = el("div", { class: "view" });
      const backLink = el("a", { class: "btn ghost", href: "#/home", style: "margin-bottom:18px" });
      backLink.append(icon("back"), "Volver");
      backLink.addEventListener("click", (e) => {
        if (history.length > 1) {
          e.preventDefault();
          history.back();
        }
      });
      view.append(backLink);
      view.append(el("h1", { class: "view-title", text: show.title || "Serie" }));
      const totalEpisodes = seasons.reduce((sum, s) => sum + s.episodes.length, 0);
      view.append(el("p", {
        style: "color:var(--text-dim);margin:-14px 0 8px",
        text: `${seasons.length} temporada${seasons.length === 1 ? "" : "s"} \xB7 ${totalEpisodes} episodio${totalEpisodes === 1 ? "" : "s"}`
      }));
      if (!seasons.length) {
        view.append(el(
          "div",
          { class: "empty-state" },
          el("div", { class: "emoji", "aria-hidden": "true", text: "\u{1F4FA}" }),
          el("h2", { text: "Sin episodios" }),
          el("p", { text: "No encontramos episodios de esta serie. Puede que el disco est\xE9 desconectado." })
        ));
        root.append(view);
        return;
      }
      const flat = [];
      for (const s of seasons) {
        const eps = [...s.episodes].sort((a, b) => (a.episode || 0) - (b.episode || 0));
        for (const ep of eps) flat.push(ep);
      }
      const nextUp = flat.find((ep) => progressFraction(progressMap[ep.id], ep.duration) < 0.92) || flat[0];
      if (nextUp) {
        const started = progressFraction(progressMap[nextUp.id], nextUp.duration) > 0.01;
        const cta = el("a", { class: "btn primary", href: `#/player/${nextUp.id}`, style: "margin-top:8px" });
        cta.append(
          icon("play"),
          `${started ? "Continuar" : "Reproducir"} \xB7 T${(_a = nextUp.season) != null ? _a : 1} E${(_b = nextUp.episode) != null ? _b : 1}`
        );
        view.append(cta);
      }
      const meta = show.meta && typeof show.meta === "object" ? show.meta : null;
      const genres = meta && Array.isArray(meta.genres) ? meta.genres.filter(Boolean) : [];
      const overview = meta && meta.overview ? String(meta.overview) : "";
      const artEp = flat.find((ep) => ep.meta && ep.meta.poster);
      if (overview || genres.length || artEp) {
        const header2 = el("div", { class: "show-meta" });
        if (artEp) {
          const posterBox = el("div", { class: "show-poster" });
          const img = el("img", { src: posterUrl(artEp.id), alt: "", loading: "lazy", decoding: "async" });
          img.addEventListener("error", () => posterBox.remove());
          posterBox.append(img);
          header2.append(posterBox);
        }
        const textBox = el("div", { class: "show-meta-info" });
        if (genres.length) {
          const row = el("div", { class: "meta-chips genres" });
          for (const g of genres) row.append(el("span", { class: "chip", text: g }));
          textBox.append(row);
        }
        if (overview) textBox.append(el("p", { class: "show-overview", text: overview }));
        header2.append(textBox);
        view.append(header2);
      }
      const tabs = el("div", { class: "season-tabs", role: "tablist", "aria-label": "Temporadas" });
      const listBox = el("div", { class: "episode-list" });
      view.append(tabs, listBox);
      let activeSeason = nextUp && Number.isFinite(nextUp.season) ? seasons.findIndex((s) => s.season === nextUp.season) : 0;
      if (activeSeason < 0) activeSeason = 0;
      function episodeRow(ep) {
        var _a2, _b2, _c;
        const fraction = progressFraction(progressMap[ep.id], ep.duration);
        const watched = fraction >= 0.92;
        const row = el("a", {
          class: "episode",
          href: `#/player/${ep.id}`,
          "aria-label": `Reproducir episodio ${(_a2 = ep.episode) != null ? _a2 : ""}: ${ep.title || ""}`
        });
        row.append(el("div", { class: "episode-num", "aria-hidden": "true", text: String((_b2 = ep.episode) != null ? _b2 : "\xB7") }));
        const thumb = el("div", { class: "episode-thumb" });
        const img = el("img", { loading: "lazy", decoding: "async", alt: "", draggable: "false", src: thumbUrl(ep.id) });
        img.addEventListener("error", () => img.remove());
        thumb.append(img);
        const badge = el("div", { class: "play-badge", "aria-hidden": "true" });
        badge.innerHTML = ICONS.play;
        thumb.append(badge);
        if (fraction > 0.01 && !watched) {
          thumb.append(el(
            "div",
            { class: "progress-track", "aria-hidden": "true" },
            el("div", { class: "progress-fill", style: `width:${(fraction * 100).toFixed(1)}%` })
          ));
        }
        row.append(thumb);
        const metaBits = [formatDuration(ep.duration)];
        if (ep.year) metaBits.push(String(ep.year));
        const epTitle = ep.meta && ep.meta.episodeTitle || ep.title || `Episodio ${(_c = ep.episode) != null ? _c : ""}`;
        row.append(el(
          "div",
          { class: "episode-info" },
          el("h3", { text: epTitle }),
          el("p", { text: metaBits.filter(Boolean).join(" \xB7 ") })
        ));
        if (watched) row.append(el("span", { class: "watched-badge", text: "\u2713 Visto" }));
        return row;
      }
      function drawSeason() {
        listBox.innerHTML = "";
        const season = seasons[activeSeason];
        const eps = [...season.episodes].sort((a, b) => (a.episode || 0) - (b.episode || 0));
        for (const ep of eps) listBox.append(episodeRow(ep));
      }
      function drawTabs() {
        tabs.innerHTML = "";
        seasons.forEach((s, idx) => {
          var _a2;
          const tab = el("button", {
            class: `season-tab${idx === activeSeason ? " active" : ""}`,
            type: "button",
            role: "tab",
            "aria-selected": idx === activeSeason ? "true" : "false",
            text: s.seasonName || `Temporada ${(_a2 = s.season) != null ? _a2 : idx + 1}`
          });
          tab.addEventListener("click", () => {
            activeSeason = idx;
            drawTabs();
            drawSeason();
          });
          tabs.append(tab);
        });
        tabs.hidden = seasons.length <= 1;
      }
      drawTabs();
      drawSeason();
      root.append(view);
    });
  }

  // web/js/search.js
  var search_exports = {};
  __export(search_exports, {
    render: () => render5
  });
  var DEBOUNCE_MS = 300;
  function render5(root) {
    const view = el("div", { class: "view" });
    view.append(el("h1", { class: "view-title", text: "Buscar" }));
    const box = el("div", { class: "search-box" });
    const iconSpan = el("span", { "aria-hidden": "true" });
    iconSpan.innerHTML = ICONS.search;
    box.append(iconSpan);
    const input = el("input", {
      type: "search",
      placeholder: "Busca pel\xEDculas, series y videos\u2026",
      "aria-label": "Buscar en la biblioteca",
      autocomplete: "off",
      spellcheck: "false"
    });
    box.append(input);
    view.append(box);
    const status = el("p", { class: "search-status", role: "status" });
    const results = el("div", { class: "grid" });
    view.append(status, results);
    let timer = null;
    let requestToken = 0;
    function showHint() {
      status.textContent = "";
      results.innerHTML = "";
      results.append(emptyState(
        "\u{1F50E}",
        "Encuentra algo que ver",
        "Escribe el t\xEDtulo de una pel\xEDcula, una serie o un video familiar."
      ));
    }
    function runSearch(query) {
      return __async(this, null, function* () {
        const token = ++requestToken;
        status.textContent = "Buscando\u2026";
        let data;
        try {
          data = yield api.search(query);
        } catch (err) {
          if (token !== requestToken) return;
          status.textContent = "";
          results.innerHTML = "";
          results.append(emptyState("\u{1F4E1}", "Algo sali\xF3 mal", err.message));
          return;
        }
        if (token !== requestToken) return;
        const items = data && Array.isArray(data.items) ? data.items : [];
        results.innerHTML = "";
        if (!items.length) {
          status.textContent = "";
          results.append(emptyState(
            "\u{1F573}\uFE0F",
            `Sin resultados para \xAB${query}\xBB`,
            "Prueba con otras palabras o revisa la ortograf\xEDa."
          ));
          return;
        }
        status.textContent = `${items.length} resultado${items.length === 1 ? "" : "s"} para \xAB${query}\xBB`;
        for (const item of items) results.append(createCard(item));
      });
    }
    input.addEventListener("input", () => {
      clearTimeout(timer);
      const query = input.value.trim();
      if (!query) {
        requestToken += 1;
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

  // web/js/settings.js
  var settings_exports = {};
  __export(settings_exports, {
    render: () => render6
  });
  var POLL_MS = 2e3;
  function formatDateTime(iso) {
    if (!iso) return "\u2014";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "\u2014";
    return d.toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });
  }
  function render6(root) {
    return __async(this, null, function* () {
      root.append(spinner());
      let status;
      try {
        status = yield api.status();
      } catch (err) {
        root.innerHTML = "";
        root.append(el("div", { class: "view" }, errorState(err.message, () => {
          root.innerHTML = "";
          render6(root);
        })));
        return;
      }
      root.innerHTML = "";
      const view = el("div", { class: "view" });
      view.append(el("h1", { class: "view-title", text: "Ajustes" }));
      const grid = el("div", { class: "settings-grid" });
      view.append(grid);
      root.append(view);
      let pollTimer = null;
      let scanMessage = "";
      function serverPanel(s) {
        var _a;
        const panel2 = el("section", { class: "panel" });
        const h = el("h2");
        h.append(icon("server"), "Servidor");
        panel2.append(h);
        const list = el("dl", { class: "kv-list" });
        const kv = (label, valueNode) => {
          const dd = el("dd");
          if (valueNode instanceof Node) dd.append(valueNode);
          else dd.textContent = valueNode;
          list.append(el("div", { class: "kv" }, el("dt", { text: label }), dd));
        };
        kv("Nombre", s.name || "RomeFlix");
        kv("Versi\xF3n", s.version || "\u2014");
        kv("Estado", s.scanning ? el("span", { class: "badge busy", text: "Escaneando\u2026" }) : el("span", { class: "badge ok", text: "En l\xEDnea" }));
        kv("T\xEDtulos en la biblioteca", String((_a = s.itemCount) != null ? _a : 0));
        panel2.append(list);
        return panel2;
      }
      function drivesPanel(s) {
        const panel2 = el("section", { class: "panel" });
        const h = el("h2");
        h.append(icon("drive"), "Discos");
        panel2.append(h);
        const drives = Array.isArray(s.drives) ? s.drives : [];
        if (!drives.length) {
          panel2.append(el("p", {
            style: "color:var(--text-dim);margin:0",
            text: "No hay discos conectados. Conecta un disco USB con tus videos para empezar."
          }));
          return panel2;
        }
        for (const drive of drives) {
          const total = Number(drive.totalBytes) || 0;
          const free = Number(drive.freeBytes) || 0;
          const used = Math.max(0, total - free);
          const pct = total > 0 ? Math.min(100, used / total * 100) : 0;
          panel2.append(el(
            "div",
            { class: "drive" },
            el(
              "div",
              { class: "drive-head" },
              el("span", { class: "label", text: drive.label || drive.path || "Disco" }),
              el("span", { class: "free", text: `${formatBytes(free)} libres de ${formatBytes(total)}` })
            ),
            el("div", {
              class: "drive-bar",
              role: "progressbar",
              "aria-valuemin": "0",
              "aria-valuemax": "100",
              "aria-valuenow": String(Math.round(pct)),
              "aria-label": `Espacio usado en ${drive.label || "disco"}`
            }, el("div", { style: `width:${pct.toFixed(1)}%` })),
            el("p", { class: "drive-path", text: drive.path || "" })
          ));
        }
        return panel2;
      }
      const MODE_LABEL = { organize: "Ordenar por nombre", direct: "Respetar mis carpetas" };
      function sourcePanel() {
        const panel2 = el("section", { class: "panel source-panel" });
        const h = el("h2");
        h.append(icon("folder"), "Carpeta de videos");
        const body = el("div");
        body.append(el("p", { class: "source-intro", text: "Cargando\u2026" }));
        panel2.append(h, body);
        api.mediaSource().then((info) => {
          if (!panel2.isConnected) return;
          if (!info || !info.editable) {
            panel2.remove();
            return;
          }
          showSummary(info);
        }).catch(() => panel2.remove());
        function showSummary(info) {
          body.innerHTML = "";
          body.append(el("p", {
            class: "source-intro",
            text: "De aqu\xED toma RomeFlix tus pel\xEDculas y series. Puede ser una carpeta de este equipo o un disco duro externo."
          }));
          const list = el("dl", { class: "kv-list" });
          const kv = (label, value) => {
            const dd = el("dd");
            dd.append(value instanceof Node ? value : document.createTextNode(value));
            list.append(el("div", { class: "kv" }, el("dt", { text: label }), dd));
          };
          kv("Carpeta", el("span", { class: "source-path", text: info.current.path }));
          kv("Forma de leerla", MODE_LABEL[info.current.mode] || info.current.mode);
          kv("Estado", info.current.available ? el("span", { class: "badge ok", text: "Conectada" }) : el("span", { class: "badge off", text: "No disponible" }));
          body.append(list);
          if (!info.current.available) {
            body.append(el("p", {
              class: "folder-facts",
              style: "margin-top:12px",
              text: "No se encuentra la carpeta. Si es un disco externo, con\xE9ctalo: sus t\xEDtulos vuelven solos en menos de un minuto, con lo que llevabas visto."
            }));
          }
          const note = el("p", { class: "scan-note", role: "status" });
          const actions = el("div", { class: "actions" });
          const change = el("button", { class: "btn primary", type: "button" });
          change.append(icon("folder"), "Cambiar carpeta");
          change.addEventListener("click", () => openPicker(info));
          actions.append(change);
          if (!info.isDefault) {
            const reset = el("button", { class: "btn ghost", type: "button", text: "Usar la predeterminada" });
            reset.title = info.default.path;
            reset.addEventListener("click", () => __async(null, null, function* () {
              reset.disabled = true;
              change.disabled = true;
              note.textContent = "Restableciendo\u2026";
              try {
                yield api.resetMediaSource();
                waitForScan(note, "Carpeta predeterminada restablecida. Buscando tus videos\u2026");
              } catch (err) {
                note.textContent = err.message;
                reset.disabled = false;
                change.disabled = false;
              }
            }));
            actions.append(reset);
          }
          actions.append(note);
          body.append(actions);
        }
        function openPicker(info) {
          body.innerHTML = "";
          const picker = el("div", { class: "source-picker" });
          const placesLabel = el("p", { class: "picker-label", text: "Lugares" });
          const places = el("div", { class: "place-list" });
          function drawPlaces(list) {
            places.innerHTML = "";
            for (const pl of list || []) {
              const b = el("button", { class: "place", type: "button", title: pl.path });
              b.append(icon(pl.kind === "drive" ? "drive" : "folder"), el("span", { text: pl.name }));
              if (pl.kind === "drive" && pl.totalBytes) {
                b.append(el("span", { class: "place-size", text: formatBytes(pl.totalBytes) }));
              }
              b.addEventListener("click", () => browse(pl.path));
              places.append(b);
            }
            if (!(list || []).some((pl) => pl.kind === "drive")) {
              places.append(el("span", { class: "folder-facts", text: "No se detecta ning\xFAn disco externo." }));
            }
            const rescan = el("button", { class: "place", type: "button", title: "Volver a buscar discos conectados" });
            rescan.append(icon("refresh"), el("span", { text: "Buscar discos" }));
            rescan.addEventListener("click", () => __async(null, null, function* () {
              try {
                drawPlaces((yield api.mediaSource()).places);
              } catch (e) {
              }
            }));
            places.append(rescan);
          }
          drawPlaces(info.places);
          const head = el("div", { class: "folder-head" });
          const folders = el("div", { class: "folder-list", role: "group", "aria-label": "Subcarpetas" });
          const facts = el("p", { class: "folder-facts" });
          const modes = el("fieldset", { class: "mode-options" });
          modes.append(el("legend", { text: "C\xF3mo leer esta carpeta" }));
          const radios = {};
          const option = (value, title, text) => {
            const input = el("input", { type: "radio", name: "source-mode", value });
            radios[value] = input;
            modes.append(el(
              "label",
              { class: "mode-option" },
              input,
              el("div", {}, el("strong", { text: title }), el("span", { text }))
            ));
          };
          option(
            "direct",
            "Respetar mis carpetas",
            "Usa el orden que ya tiene: carpetas Pel\xEDculas, Series, temporadas\u2026 Ideal para un disco ya organizado."
          );
          option(
            "organize",
            "Ordenar por nombre",
            "RomeFlix separa pel\xEDculas y series por el nombre del archivo (S01E01). Ideal para descargas sueltas."
          );
          const pickNote = el("p", { class: "scan-note", role: "status" });
          const useBtn = el("button", { class: "btn primary", type: "button", text: "Usar esta carpeta" });
          const cancel = el("button", { class: "btn ghost", type: "button", text: "Cancelar" });
          cancel.addEventListener("click", () => showSummary(info));
          let currentDir = null;
          function browse(path) {
            return __async(this, null, function* () {
              folders.innerHTML = "";
              folders.append(el("p", { class: "folder-empty", text: "Abriendo\u2026" }));
              pickNote.textContent = "";
              try {
                drawDir(yield api.browseFolder(path));
              } catch (err) {
                folders.innerHTML = "";
                folders.append(el("p", { class: "folder-empty", text: err.message }));
              }
            });
          }
          function drawDir(d) {
            currentDir = d;
            head.innerHTML = "";
            if (d.parent) {
              const up = el("button", { class: "btn ghost", type: "button", title: d.parent });
              up.append(icon("chevronLeft"), "Subir");
              up.addEventListener("click", () => browse(d.parent));
              head.append(up);
            }
            head.append(icon("folder"), el("span", { class: "folder-path", text: d.path }));
            folders.innerHTML = "";
            for (const sub of d.dirs) {
              const row = el("button", { class: "folder-item", type: "button" });
              row.append(icon("folder"), el("span", { text: sub.name }), icon("chevronRight"));
              row.addEventListener("click", () => browse(sub.path));
              folders.append(row);
            }
            if (!d.dirs.length) folders.append(el("p", { class: "folder-empty", text: "No hay subcarpetas." }));
            const bits = [`${d.videoFiles} video${d.videoFiles === 1 ? "" : "s"} sueltos aqu\xED`];
            if (d.categoryFolders.length) bits.push(`carpetas ordenadas: ${d.categoryFolders.slice(0, 4).join(", ")}`);
            facts.textContent = bits.join(" \xB7 ");
            (radios[d.suggestedMode] || radios.organize).checked = true;
            useBtn.disabled = !d.selectable;
            pickNote.textContent = d.selectable ? "" : "Esta carpeta es demasiado general: entra en una carpeta o un disco concretos.";
          }
          useBtn.addEventListener("click", () => __async(null, null, function* () {
            if (!currentDir) return;
            const mode = radios.direct.checked ? "direct" : "organize";
            useBtn.disabled = true;
            cancel.disabled = true;
            pickNote.textContent = "Guardando\u2026";
            try {
              yield api.setMediaSource(currentDir.path, mode);
              waitForScan(pickNote, "Carpeta cambiada. Buscando tus videos\u2026");
            } catch (err) {
              pickNote.textContent = err.message;
              useBtn.disabled = false;
              cancel.disabled = false;
            }
          }));
          picker.append(
            placesLabel,
            places,
            head,
            folders,
            facts,
            modes,
            el("div", { class: "picker-actions" }, useBtn, cancel, pickNote)
          );
          body.append(picker);
          browse(info.current.available ? info.current.path : void 0);
        }
        return panel2;
      }
      function waitForScan(noteEl, message) {
        noteEl.textContent = message;
        clearInterval(pollTimer);
        pollTimer = setInterval(() => __async(null, null, function* () {
          var _a;
          try {
            const s = yield api.status();
            if (!s.scanning) {
              clearInterval(pollTimer);
              pollTimer = null;
              scanMessage = `Listo: ${(_a = s.itemCount) != null ? _a : 0} t\xEDtulos en la biblioteca.`;
              draw(s);
            }
          } catch (e) {
          }
        }), 1e3);
      }
      function actionsPanel() {
        const panel2 = el("section", { class: "panel" });
        const h = el("h2");
        h.append(icon("refresh"), "Biblioteca");
        panel2.append(h);
        const actions = el("div", { class: "actions" });
        const scanBtn = el("button", { class: "btn primary", type: "button" });
        scanBtn.append(icon("refresh"), "Volver a escanear");
        const note = el("p", {
          class: "scan-note",
          role: "status",
          text: status.scanning ? "Hay un escaneo en curso\u2026" : scanMessage
        });
        function pollUntilDone() {
          return __async(this, null, function* () {
            clearInterval(pollTimer);
            pollTimer = setInterval(() => __async(null, null, function* () {
              var _a;
              try {
                const s = yield api.status();
                if (!s.scanning) {
                  clearInterval(pollTimer);
                  pollTimer = null;
                  scanMessage = `Escaneo completado: ${(_a = s.itemCount) != null ? _a : 0} t\xEDtulos en la biblioteca.`;
                  draw(s);
                }
              } catch (e) {
              }
            }), POLL_MS);
          });
        }
        scanBtn.addEventListener("click", () => __async(null, null, function* () {
          scanBtn.disabled = true;
          scanMessage = "";
          note.textContent = "Escaneando la biblioteca\u2026";
          try {
            const res = yield api.scan();
            if (res && res.started === false) note.textContent = "Ya hay un escaneo en curso\u2026";
            pollUntilDone();
          } catch (err) {
            note.textContent = `No se pudo iniciar el escaneo: ${err.message}`;
            scanBtn.disabled = false;
          }
        }));
        if (status.scanning) {
          scanBtn.disabled = true;
          pollUntilDone();
        }
        actions.append(scanBtn, note);
        panel2.append(actions);
        return panel2;
      }
      function metadataPanel(s) {
        const panel2 = el("section", { class: "panel" });
        const h = el("h2");
        h.append(icon("info"), "Metadatos / IMDb");
        panel2.append(h);
        const md = s && s.metadata ? s.metadata : null;
        if (!md) {
          panel2.append(el("p", {
            style: "color:var(--text-dim);margin:0",
            text: "La organizaci\xF3n autom\xE1tica de metadatos no est\xE1 disponible en este servidor."
          }));
          return panel2;
        }
        panel2.append(el("p", {
          style: "color:var(--text-dim);margin:0 0 16px;font-size:14.5px",
          text: "Descarga car\xE1tulas, sinopsis, g\xE9neros y valoraciones desde TMDB para tus pel\xEDculas y series. Los videos familiares nunca se env\xEDan a internet."
        }));
        const provider = (md.provider || "tmdb").toUpperCase();
        const hasKey = !!md.hasKey;
        const state = md.state && typeof md.state === "object" ? md.state : {};
        const enabled = state.enabledOverride != null ? !!state.enabledOverride : !!md.enabled;
        const toggleRow = el("div", { class: "meta-toggle-row" });
        const label = el(
          "div",
          { class: "meta-toggle-label" },
          el("strong", { text: "Activar metadatos" }),
          el("span", { class: "meta-toggle-sub", text: hasKey ? `Proveedor: ${provider}` : "Falta la clave de API" })
        );
        const toggle = el("button", {
          class: "switch",
          type: "button",
          role: "switch",
          "aria-checked": enabled ? "true" : "false",
          "aria-label": "Activar metadatos"
        });
        toggleRow.append(label, toggle);
        panel2.append(toggleRow);
        const note = el("p", { class: "scan-note", role: "status", style: "min-height:18px" });
        panel2.append(note);
        toggle.addEventListener("click", () => __async(null, null, function* () {
          const next = toggle.getAttribute("aria-checked") !== "true";
          toggle.disabled = true;
          note.textContent = next ? "Activando\u2026" : "Desactivando\u2026";
          try {
            yield api.setMetaEnabled(next);
            toggle.setAttribute("aria-checked", next ? "true" : "false");
            note.textContent = next ? hasKey ? "Metadatos activados. La b\xFAsqueda se ejecuta en segundo plano." : "Activado, pero falta la clave de API en config.json." : "Metadatos desactivados.";
          } catch (err) {
            note.textContent = err.message || "No se pudo cambiar el ajuste.";
          } finally {
            toggle.disabled = false;
          }
        }));
        if (!hasKey) {
          panel2.append(el("p", {
            style: "color:var(--text-dim);font-size:13px;margin:4px 0 0",
            text: "A\xF1ade tu clave de API de TMDB en config.json (metadata.tmdbApiKey) para descargar car\xE1tulas y datos."
          }));
        }
        const list = el("dl", { class: "kv-list", style: "margin-top:16px" });
        list.append(el(
          "div",
          { class: "kv" },
          el("dt", { text: "\xDAltima actualizaci\xF3n" }),
          el("dd", { text: formatDateTime(state.lastRun) })
        ));
        panel2.append(list);
        const refreshBtn = el("button", { class: "btn", type: "button", style: "margin-top:16px" });
        refreshBtn.append(icon("refresh"), "Actualizar metadatos");
        refreshBtn.addEventListener("click", () => __async(null, null, function* () {
          refreshBtn.disabled = true;
          note.textContent = "Solicitando actualizaci\xF3n\u2026";
          try {
            yield api.refreshMetadata({ force: false });
            note.textContent = "Actualizaci\xF3n solicitada. Se ejecuta en segundo plano.";
          } catch (err) {
            note.textContent = err.message || "No se pudo iniciar la actualizaci\xF3n.";
          } finally {
            refreshBtn.disabled = false;
          }
        }));
        panel2.append(refreshBtn);
        panel2.append(el("p", {
          style: "color:var(--text-faint);font-size:12.5px;margin:14px 0 0",
          text: "La clave de API se configura en config.json, no desde la web."
        }));
        return panel2;
      }
      function meshPanel() {
        const panel2 = el("section", { class: "panel" });
        const h = el("h2");
        h.append(icon("mesh"), "Red / Malla");
        panel2.append(h);
        panel2.append(el("p", {
          style: "color:var(--text-dim);margin:0 0 14px;font-size:14.5px",
          text: "Comparte tu biblioteca con nodos de confianza y reproduce la de ellos, sin servidor central."
        }));
        const statusLine = el("p", { class: "scan-note", role: "status", style: "margin:0 0 14px", hidden: "" });
        panel2.append(statusLine);
        const openBtn = el("a", { class: "btn primary", href: "#/mesh" });
        openBtn.append(icon("mesh"), "Abrir Red / Malla");
        panel2.append(openBtn);
        mesh.status().then((s) => {
          if (!panel2.isConnected) return;
          const sharing = Number(s.sharingCount) || 0;
          const peers = Number(s.peerCount) || 0;
          statusLine.hidden = false;
          statusLine.textContent = `Compartes ${sharing} t\xEDtulo${sharing === 1 ? "" : "s"} \xB7 sigues a ${peers} nodo${peers === 1 ? "" : "s"}.`;
        }).catch(() => {
        });
        return panel2;
      }
      function profilePanel() {
        const profile = getProfile();
        const panel2 = el("section", { class: "panel" });
        const h = el("h2");
        h.append(icon("user"), "Perfil");
        panel2.append(h);
        if (profile) {
          panel2.append(el(
            "p",
            { style: "margin:0 0 14px;font-size:15px" },
            "Est\xE1s viendo como ",
            el("strong", { text: `${profile.avatar || ""} ${profile.name || ""}`.trim() })
          ));
        }
        panel2.append(el("a", { class: "btn ghost", href: "#/profiles", text: "Cambiar de perfil" }));
        return panel2;
      }
      function draw(s) {
        status = s;
        grid.innerHTML = "";
        grid.append(serverPanel(s), drivesPanel(s), sourcePanel(), actionsPanel(), metadataPanel(s), meshPanel(), profilePanel());
      }
      draw(status);
      return () => {
        if (pollTimer) clearInterval(pollTimer);
      };
    });
  }

  // web/js/mesh.js
  var mesh_exports = {};
  __export(mesh_exports, {
    render: () => render7
  });
  var SHARE_POLL_MS = 8e3;
  var PEERS_POLL_MS = 15e3;
  function panel(titleText, iconName) {
    const section = el("section", { class: "panel" });
    const h = el("h2");
    h.append(icon(iconName), titleText);
    section.append(h);
    return section;
  }
  function miniSpinner() {
    const s = spinner();
    s.classList.add("mini");
    return s;
  }
  function normTitle(t) {
    return String(t || "").trim().toLowerCase();
  }
  function formatSync(iso) {
    const t = iso ? Date.parse(iso) : NaN;
    if (!Number.isFinite(t)) return "nunca";
    const diff = Date.now() - t;
    if (diff < 45e3) return "hace un momento";
    const min = Math.floor(diff / 6e4);
    if (min < 60) return `hace ${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `hace ${h} h`;
    const d = Math.floor(h / 24);
    return `hace ${d} d\xEDa${d === 1 ? "" : "s"}`;
  }
  function copyToClipboard(text) {
    return __async(this, null, function* () {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          yield navigator.clipboard.writeText(text);
          return true;
        }
      } catch (e) {
      }
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-1000px";
        ta.style.opacity = "0";
        document.body.append(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch (e) {
        return false;
      }
    });
  }
  function makeSwitch(label) {
    return el("button", {
      class: "switch",
      type: "button",
      role: "switch",
      "aria-checked": "false",
      "aria-label": label
    });
  }
  function showFeedback(node, message, isError) {
    node.hidden = false;
    node.textContent = message;
    node.classList.toggle("err", !!isError);
  }
  function flashButton(btn2, tempLabel) {
    const prev = btn2.innerHTML;
    btn2.textContent = tempLabel;
    setTimeout(() => {
      if (btn2.isConnected) btn2.innerHTML = prev;
    }, 1600);
  }
  function flattenLibrary(data) {
    const rows = data && Array.isArray(data.rows) ? data.rows : [];
    const seenItems = /* @__PURE__ */ new Set();
    const seenShows = /* @__PURE__ */ new Set();
    const items = [];
    const shows = [];
    for (const row of rows) {
      if (!row || row.key === "mesh") continue;
      for (const it of row.items || []) {
        if (!it || !it.id) continue;
        if (it.type === "show") {
          if (seenShows.has(it.id)) continue;
          seenShows.add(it.id);
          shows.push(it);
        } else if (it.type !== "episode") {
          if (seenItems.has(it.id)) continue;
          seenItems.add(it.id);
          items.push(it);
        }
      }
    }
    return { items, shows };
  }
  function groupByCategory(items) {
    const map = /* @__PURE__ */ new Map();
    for (const it of items) {
      const cat = it.category || "otros";
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat).push(it);
    }
    return map;
  }
  function shareRowTitle(item) {
    if (item.type === "episode" && item.show) {
      const se = Number.isFinite(item.season) && Number.isFinite(item.episode) ? `T${item.season}E${item.episode} \xB7 ` : "";
      return `${item.show} \u2014 ${se}${item.title || ""}`;
    }
    return item.title || "Sin t\xEDtulo";
  }
  function shareRowMeta(item) {
    const bits = [];
    if (item.year) bits.push(String(item.year));
    const d = formatDuration(item.duration);
    if (d) bits.push(d);
    return bits.join(" \xB7 ");
  }
  function render7(root) {
    const profile = getProfile();
    const ctx = {
      destroyed: false,
      timers: [],
      profileId: profile ? profile.id : "",
      addTimer(fn, ms) {
        if (ctx.destroyed) return;
        ctx.timers.push(setInterval(fn, ms));
      }
    };
    function clearTimers() {
      for (const id of ctx.timers) clearInterval(id);
      ctx.timers = [];
    }
    function mount() {
      return __async(this, null, function* () {
        clearTimers();
        if (ctx.destroyed) return;
        root.innerHTML = "";
        root.append(spinner());
        let identity;
        try {
          identity = yield mesh.identity();
        } catch (err) {
          if (ctx.destroyed) return;
          root.innerHTML = "";
          root.append(buildUnavailable(err.message, mount));
          return;
        }
        if (ctx.destroyed) return;
        root.innerHTML = "";
        const view = el("div", { class: "view mesh-view" });
        const back = el("a", { class: "btn ghost", href: "#/settings", style: "margin-bottom:18px" });
        back.append(icon("back"), "Ajustes");
        view.append(back);
        view.append(el("h1", { class: "view-title", text: "Red / Malla" }));
        view.append(el("p", {
          class: "mesh-hint",
          text: "Comparte tu propia biblioteca con nodos de confianza y reproduce la de ellos. Es una red entre vosotros: no hay b\xFAsqueda p\xFAblica ni \xEDndice de terceros."
        }));
        const sections = el("div", { class: "mesh-sections" });
        sections.append(
          buildNodeSection(ctx, identity),
          buildShareSection(ctx),
          buildPeersSection(ctx)
        );
        view.append(sections);
        root.append(view);
      });
    }
    mount();
    return () => {
      ctx.destroyed = true;
      clearTimers();
    };
  }
  function buildUnavailable(message, retry) {
    const back = el("a", { class: "btn ghost", href: "#/settings", text: "Volver a Ajustes" });
    const again = el("button", { class: "btn primary", type: "button", text: "Reintentar" });
    again.addEventListener("click", () => retry());
    return el(
      "div",
      { class: "view" },
      emptyState(
        "\u{1F578}\uFE0F",
        "La red no est\xE1 disponible",
        `No se pudo contactar con el servicio de malla. Puede estar desactivado en este servidor. ${message || ""}`.trim(),
        again,
        back
      )
    );
  }
  function buildNodeSection(ctx, identity) {
    const section = panel("Tu nodo", "user");
    const notice = el("div", { class: "mesh-notice" });
    notice.append(icon("info"));
    notice.append(el("span", {
      html: "<strong>Comparte solo contenido tuyo.</strong> V\xEDdeos caseros, familiares o material del que tengas derechos. Cada nodo solo ve lo que t\xFA le compartes."
    }));
    section.append(notice);
    if (identity.node8) {
      section.append(el("p", { class: "mesh-hint", html: `Identificador de tu nodo: <code>${identity.node8}</code>` }));
    }
    const feedback = el("p", { class: "mesh-feedback", role: "status", hidden: "" });
    const nameInput = el("input", {
      id: "mesh-node-name",
      type: "text",
      maxlength: "48",
      value: identity.name || "",
      autocomplete: "off"
    });
    const saveBtn = el("button", { class: "btn primary small", type: "button", text: "Guardar" });
    const codeInput = el("input", {
      id: "mesh-invite-code",
      class: "code",
      type: "text",
      readonly: "",
      value: identity.inviteCode || "",
      "aria-label": "C\xF3digo de invitaci\xF3n"
    });
    codeInput.addEventListener("focus", () => codeInput.select());
    const copyCodeBtn = el("button", { class: "btn ghost small", type: "button" });
    copyCodeBtn.append(icon("copy"), "Copiar");
    const linkInput = el("input", {
      id: "mesh-invite-link",
      class: "code",
      type: "text",
      readonly: "",
      value: identity.link || "",
      "aria-label": "Enlace de invitaci\xF3n"
    });
    linkInput.addEventListener("focus", () => linkInput.select());
    const copyLinkBtn = el("button", { class: "btn ghost small", type: "button" });
    copyLinkBtn.append(icon("link"), "Copiar enlace");
    saveBtn.addEventListener("click", () => __async(null, null, function* () {
      const name = nameInput.value.trim();
      if (!name) {
        showFeedback(feedback, "Escribe un nombre para tu nodo.", true);
        return;
      }
      saveBtn.disabled = true;
      saveBtn.textContent = "Guardando\u2026";
      try {
        yield mesh.setName(name);
        showFeedback(feedback, "Nombre actualizado. Se ha vuelto a firmar tu cat\xE1logo.", false);
        try {
          const fresh = yield mesh.identity();
          nameInput.value = fresh.name || name;
          codeInput.value = fresh.inviteCode || codeInput.value;
          linkInput.value = fresh.link || linkInput.value;
        } catch (e) {
        }
      } catch (err) {
        showFeedback(feedback, err.message, true);
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = "Guardar";
      }
    }));
    copyCodeBtn.addEventListener("click", () => __async(null, null, function* () {
      const ok = yield copyToClipboard(codeInput.value);
      flashButton(copyCodeBtn, ok ? "\xA1Copiado!" : "Error");
      showFeedback(
        feedback,
        ok ? "C\xF3digo copiado al portapapeles." : "No se pudo copiar. Selecci\xF3nalo y c\xF3pialo a mano.",
        !ok
      );
    }));
    copyLinkBtn.addEventListener("click", () => __async(null, null, function* () {
      const ok = yield copyToClipboard(linkInput.value);
      flashButton(copyLinkBtn, ok ? "\xA1Copiado!" : "Error");
      showFeedback(
        feedback,
        ok ? "Enlace copiado al portapapeles." : "No se pudo copiar. Selecci\xF3nalo y c\xF3pialo a mano.",
        !ok
      );
    }));
    const shortCodeValue = el("div", { class: "mesh-shortcode", text: identity.code || "\xB7\xB7\xB7\xB7\xB7\xB7\xB7\xB7" });
    const copyShortBtn = el("button", { class: "btn primary small", type: "button" });
    copyShortBtn.append(icon("copy"), "Copiar c\xF3digo");
    copyShortBtn.addEventListener("click", () => __async(null, null, function* () {
      const ok = yield copyToClipboard(identity.code || "");
      flashButton(copyShortBtn, ok ? "\xA1Copiado!" : "Error");
      showFeedback(
        feedback,
        ok ? "C\xF3digo copiado al portapapeles." : "No se pudo copiar. Escr\xEDbelo a mano.",
        !ok
      );
    }));
    const details = el("details", { class: "mesh-advanced" });
    details.append(el("summary", { text: "C\xF3digo largo y enlace (respaldo)" }));
    details.append(
      el(
        "div",
        { class: "mesh-field" },
        el("label", { for: "mesh-invite-code", text: "C\xF3digo de invitaci\xF3n" }),
        el("div", { class: "mesh-field-row" }, codeInput, copyCodeBtn)
      ),
      el(
        "div",
        { class: "mesh-field" },
        el("label", { for: "mesh-invite-link", text: "Enlace" }),
        el("div", { class: "mesh-field-row" }, linkInput, copyLinkBtn)
      )
    );
    section.append(
      el(
        "div",
        { class: "mesh-field" },
        el("label", { text: "Tu c\xF3digo RomeFlix" }),
        el("div", { class: "mesh-code-row" }, shortCodeValue, copyShortBtn),
        el("p", { class: "mesh-hint", text: "Comparte estos 8 caracteres para que te a\xF1adan desde otro dispositivo (celular o TV)." })
      ),
      el(
        "div",
        { class: "mesh-field" },
        el("label", { for: "mesh-node-name", text: "Nombre del nodo" }),
        el("div", { class: "mesh-field-row" }, nameInput, saveBtn)
      ),
      details,
      feedback
    );
    return section;
  }
  function buildShareSection(ctx) {
    const section = panel("Compartir", "share");
    const summary = el("p", { class: "mesh-hint" });
    const body = el("div", { class: "share-body" });
    const feedback = el("p", { class: "mesh-feedback", role: "status", hidden: "" });
    section.append(summary, body, feedback);
    let shares = [];
    let byItemId = /* @__PURE__ */ new Map();
    let byTitle = /* @__PURE__ */ new Map();
    const controllers = [];
    function rebuildMaps() {
      byItemId = /* @__PURE__ */ new Map();
      byTitle = /* @__PURE__ */ new Map();
      for (const s of shares) {
        if (!s) continue;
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
      summary.textContent = count ? `Compartiendo ${count} t\xEDtulo${count === 1 ? "" : "s"} \xB7 ${peers} par${peers === 1 ? "" : "es"} conectado${peers === 1 ? "" : "s"}.` : "A\xFAn no compartes nada. Activa los interruptores para poner tus t\xEDtulos a disposici\xF3n de tus nodos.";
    }
    function reloadShares() {
      return __async(this, null, function* () {
        if (ctx.destroyed) return;
        let list;
        try {
          list = yield mesh.shares();
        } catch (e) {
          return;
        }
        if (ctx.destroyed) return;
        shares = Array.isArray(list) ? list : [];
        rebuildMaps();
        for (const apply of controllers) apply();
        updateSummary();
      });
    }
    function makeShareRow(item) {
      const info = el(
        "div",
        { class: "share-item-info" },
        el("h4", { text: shareRowTitle(item) }),
        el("p", { text: shareRowMeta(item) })
      );
      const seed = el("span", { class: "seed-badge", hidden: "" });
      const sw = makeSwitch(`Compartir ${item.title || "este t\xEDtulo"}`);
      const row = el("div", { class: "share-item" }, info, seed, sw);
      function apply() {
        const share = findShare(item);
        const on = !!share;
        sw.setAttribute("aria-checked", on ? "true" : "false");
        if (on) {
          const peers = Number(share.peers) || 0;
          const seeding = share.seeding !== false;
          seed.hidden = false;
          seed.textContent = seeding ? peers > 0 ? `Sembrando \xB7 ${peers} par${peers === 1 ? "" : "es"}` : "Sembrando" : "En pausa";
          seed.classList.remove("err");
        } else {
          seed.hidden = true;
        }
      }
      sw.addEventListener("click", () => __async(null, null, function* () {
        const share = findShare(item);
        sw.disabled = true;
        try {
          if (share) {
            yield mesh.unshare(share.shareId);
            showFeedback(feedback, `Dejaste de compartir \xAB${item.title || ""}\xBB.`, false);
          } else {
            yield mesh.shareItem(item.id);
            showFeedback(feedback, `Compartiendo \xAB${item.title || ""}\xBB. La siembra puede tardar unos segundos.`, false);
          }
          yield reloadShares();
        } catch (err) {
          showFeedback(feedback, err.message, true);
        } finally {
          sw.disabled = false;
        }
      }));
      controllers.push(apply);
      apply();
      return row;
    }
    function bulkShare(category, btn2, confirmMsg) {
      return __async(this, null, function* () {
        if (confirmMsg && !window.confirm(confirmMsg)) return;
        const prev = btn2.textContent;
        btn2.disabled = true;
        btn2.textContent = "Compartiendo\u2026";
        try {
          yield mesh.shareCategory(category);
          showFeedback(feedback, "Compartiendo la categor\xEDa. La siembra puede tardar unos segundos.", false);
          setTimeout(() => {
            if (!ctx.destroyed) reloadShares();
          }, 1500);
        } catch (err) {
          showFeedback(feedback, err.message, true);
        } finally {
          btn2.disabled = false;
          btn2.textContent = prev;
        }
      });
    }
    function categoryHeader(catKey, label) {
      const bulkBtn = el("button", { class: "btn ghost small", type: "button", text: "Compartir todo" });
      bulkBtn.addEventListener("click", () => bulkShare(catKey, bulkBtn));
      return el("div", { class: "share-group-head" }, el("h3", { text: label }), bulkBtn);
    }
    function seriesCountLabel(show) {
      const n = Number(show.itemCount);
      return Number.isFinite(n) && n > 0 ? `${n} episodio${n === 1 ? "" : "s"}` : "Serie";
    }
    function makeSeriesRow(show) {
      const caret = el("span", { class: "series-caret", "aria-hidden": "true" });
      caret.innerHTML = ICONS.chevronRight;
      const head = el(
        "button",
        { class: "series-head", type: "button", "aria-expanded": "false" },
        caret,
        el("span", { class: "series-name", text: show.title || "Serie" }),
        el("span", { class: "series-count", text: seriesCountLabel(show) })
      );
      const bodyBox = el("div", { class: "series-body", hidden: "" });
      let loaded = false;
      head.addEventListener("click", () => __async(null, null, function* () {
        const willOpen = bodyBox.hidden;
        bodyBox.hidden = !willOpen;
        head.setAttribute("aria-expanded", willOpen ? "true" : "false");
        if (!willOpen || loaded) return;
        loaded = true;
        bodyBox.append(miniSpinner());
        const slug = show.id && show.id.startsWith("show:") ? show.id.slice(5) : slugify(show.title);
        let data;
        try {
          data = yield api.show(slug);
        } catch (err) {
          bodyBox.innerHTML = "";
          bodyBox.append(el("p", { class: "mesh-feedback err", text: `No se pudieron cargar los episodios: ${err.message}` }));
          loaded = false;
          return;
        }
        if (ctx.destroyed) return;
        bodyBox.innerHTML = "";
        const eps = [];
        for (const s of data.seasons || []) for (const ep of s.episodes || []) eps.push(ep);
        if (!eps.length) {
          bodyBox.append(el("p", { class: "mesh-hint", text: "Esta serie no tiene episodios disponibles." }));
          return;
        }
        for (const ep of eps) bodyBox.append(makeShareRow(ep));
      }));
      return el("div", { class: "series" }, head, bodyBox);
    }
    function loadLibrary() {
      return __async(this, null, function* () {
        body.innerHTML = "";
        body.append(miniSpinner());
        let lib;
        try {
          lib = yield api.library(ctx.profileId);
        } catch (err) {
          body.innerHTML = "";
          body.append(errorState(err.message, () => loadLibrary()));
          return;
        }
        let list;
        try {
          list = yield mesh.shares();
        } catch (e) {
          list = [];
        }
        if (ctx.destroyed) return;
        shares = Array.isArray(list) ? list : [];
        rebuildMaps();
        controllers.length = 0;
        const { items, shows } = flattenLibrary(lib);
        body.innerHTML = "";
        if (!items.length && !shows.length) {
          body.append(emptyState(
            "\u{1F4C0}",
            "Tu biblioteca est\xE1 vac\xEDa",
            "Conecta un disco USB con tus v\xEDdeos para poder compartirlos con tus nodos."
          ));
          updateSummary();
          return;
        }
        const allBtn = el("button", { class: "btn ghost small", type: "button", text: "Compartir toda la biblioteca" });
        allBtn.addEventListener("click", () => bulkShare(
          "all",
          allBtn,
          "\xBFCompartir TODA tu biblioteca con los nodos de confianza que hayas a\xF1adido?"
        ));
        body.append(el("div", { class: "share-toolbar" }, allBtn));
        for (const [cat, list2] of groupByCategory(items)) {
          body.append(categoryHeader(cat, categoryLabel(cat)));
          const box = el("div", { class: "share-group" });
          for (const it of list2) box.append(makeShareRow(it));
          body.append(box);
        }
        if (shows.length) {
          body.append(categoryHeader("shows", "Series"));
          const box = el("div", { class: "share-group" });
          for (const show of shows) box.append(makeSeriesRow(show));
          body.append(box);
        }
        updateSummary();
        ctx.addTimer(reloadShares, SHARE_POLL_MS);
      });
    }
    loadLibrary();
    return section;
  }
  function buildPeersSection(ctx) {
    const section = panel("Nodos", "mesh");
    section.append(el("p", {
      class: "mesh-hint",
      text: "A\xF1ade el c\xF3digo de invitaci\xF3n de otro nodo para ver y reproducir su biblioteca compartida."
    }));
    const feedback = el("p", { class: "mesh-feedback", role: "status", hidden: "" });
    const input = el("input", {
      type: "text",
      placeholder: "Pega un c\xF3digo RFX1-\u2026 o un enlace romeflix-mesh://",
      "aria-label": "C\xF3digo de invitaci\xF3n de otro nodo",
      autocomplete: "off",
      spellcheck: "false"
    });
    const addBtn = el("button", { class: "btn primary small", type: "submit" });
    addBtn.append(icon("plus"), "A\xF1adir");
    const form = el("form", { class: "mesh-add" }, input, addBtn);
    const listBox = el("div", { class: "peers-list" });
    section.append(form, feedback, listBox);
    function reload() {
      return __async(this, null, function* () {
        if (ctx.destroyed) return;
        let peers;
        try {
          peers = yield mesh.peers();
        } catch (err) {
          listBox.innerHTML = "";
          listBox.append(errorState(err.message, () => reload()));
          return;
        }
        if (ctx.destroyed) return;
        listBox.innerHTML = "";
        if (!peers.length) {
          listBox.append(emptyState(
            "\u{1F44B}",
            "A\xFAn no sigues a ning\xFAn nodo",
            "A\xF1ade el c\xF3digo de un familiar o amigo para ver aqu\xED su biblioteca compartida."
          ));
          return;
        }
        for (const p of peers) listBox.append(peerRow(p));
      });
    }
    function addPeer() {
      return __async(this, null, function* () {
        let code = input.value.trim();
        if (!code) {
          showFeedback(feedback, "Pega un c\xF3digo de invitaci\xF3n.", true);
          return;
        }
        code = code.replace(/^romeflix-mesh:\/\//i, "").trim();
        addBtn.disabled = true;
        input.disabled = true;
        try {
          yield mesh.addPeer(code);
          input.value = "";
          showFeedback(feedback, "Nodo a\xF1adido. Sincronizando su cat\xE1logo\u2026", false);
          yield reload();
        } catch (err) {
          showFeedback(feedback, err.message, true);
        } finally {
          addBtn.disabled = false;
          input.disabled = false;
        }
      });
    }
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      addPeer();
    });
    function peerRow(peer) {
      const node8 = String(peer.node8 || peer.id || "").slice(0, 8);
      const count = Number(peer.itemCount) || 0;
      const online = !!peer.online;
      const dot = el("span", {
        class: `status-dot ${online ? "online" : "offline"}`,
        title: online ? "En l\xEDnea" : "Sin conexi\xF3n",
        "aria-hidden": "true"
      });
      const main2 = el(
        "div",
        { class: "peer-main" },
        el("h4", { text: peer.name || "Nodo" }),
        el("p", {
          text: `${count} t\xEDtulo${count === 1 ? "" : "s"} \xB7 ${online ? "En l\xEDnea" : "Sin conexi\xF3n"} \xB7 Sincronizado ${formatSync(peer.lastSyncAt)}`
        })
      );
      const chip = el("span", { class: "node-chip", title: "Identificador del nodo", text: node8 || "\u2014" });
      const refreshBtn = el("button", {
        class: "icon-btn",
        type: "button",
        "aria-label": `Refrescar el cat\xE1logo de ${peer.name || "este nodo"}`,
        title: "Refrescar cat\xE1logo"
      });
      refreshBtn.innerHTML = ICONS.refresh;
      refreshBtn.addEventListener("click", () => __async(null, null, function* () {
        refreshBtn.disabled = true;
        refreshBtn.classList.add("spinning");
        try {
          yield mesh.refreshPeer(node8);
          showFeedback(feedback, `Cat\xE1logo de \xAB${peer.name || "nodo"}\xBB actualizado.`, false);
          yield reload();
        } catch (err) {
          showFeedback(feedback, err.message, true);
          refreshBtn.disabled = false;
          refreshBtn.classList.remove("spinning");
        }
      }));
      const removeBtn = el("button", {
        class: "icon-btn danger",
        type: "button",
        "aria-label": `Eliminar el nodo ${peer.name || node8}`,
        title: "Eliminar nodo"
      });
      removeBtn.innerHTML = ICONS.trash;
      removeBtn.addEventListener("click", () => __async(null, null, function* () {
        if (!window.confirm(`\xBFEliminar el nodo \xAB${peer.name || node8}\xBB? Dejar\xE1s de ver su biblioteca.`)) return;
        removeBtn.disabled = true;
        try {
          yield mesh.removePeer(node8);
          showFeedback(feedback, "Nodo eliminado.", false);
          yield reload();
        } catch (err) {
          showFeedback(feedback, err.message, true);
          removeBtn.disabled = false;
        }
      }));
      const actions = el("div", { class: "peer-actions" }, refreshBtn, removeBtn);
      return el("div", { class: "peer" }, dot, main2, chip, actions);
    }
    listBox.append(miniSpinner());
    reload();
    ctx.addTimer(reload, PEERS_POLL_MS);
    return section;
  }

  // web/js/player.js
  var player_exports = {};
  __export(player_exports, {
    render: () => render8
  });
  var SAVE_INTERVAL_MS = 1e4;
  var HIDE_CONTROLS_MS = 3e3;
  var SKIP_SECONDS = 10;
  var QUALITIES = [
    { value: "auto", label: "Auto" },
    { value: "1080", label: "1080p" },
    { value: "720", label: "720p" },
    { value: "480", label: "480p" }
  ];
  function guessDirectPlay(item) {
    const container = String(item.container || "").toLowerCase();
    const vcodec = String(item.vcodec || "").toLowerCase();
    const acodec = String(item.acodec || "").toLowerCase();
    const extMatch = String(item.path || "").toLowerCase().match(/\.([a-z0-9]+)$/);
    let containerOk;
    if (extMatch) {
      containerOk = ["mp4", "m4v", "mov", "webm"].includes(extMatch[1]);
    } else {
      const parts = container.split(/[\s,]+/).filter(Boolean);
      containerOk = !parts.includes("matroska") && parts.some((p) => ["mp4", "m4v", "m4a", "mov", "webm"].includes(p));
    }
    const videoOk = !vcodec || ["h264", "vp9", "av1"].includes(vcodec);
    const audioOk = !acodec || ["aac", "mp3", "opus", "vorbis"].includes(acodec);
    return containerOk && videoOk && audioOk;
  }
  function btn(className, iconName, label) {
    const b = el("button", { class: className, type: "button", "aria-label": label, title: label });
    b.innerHTML = ICONS[iconName];
    return b;
  }
  function render8(root, params, query) {
    return __async(this, null, function* () {
      var _a, _b;
      const id = params[0];
      const profile = getProfile();
      const profileId = profile ? profile.id : "";
      root.append(el("div", { class: "player-root buffering" }, el("div", { class: "player-spinner" })));
      let item;
      try {
        item = yield api.item(id, profileId);
      } catch (err) {
        root.innerHTML = "";
        root.append(buildFatal(err.message, id));
        return;
      }
      root.innerHTML = "";
      document.title = `RomeFlix \u2014 ${item.title || "Reproduciendo"}`;
      const isMesh = isMeshId(item.id);
      const state = {
        // Mesh is always native (never a server-side virtual timeline).
        virtual: isMesh ? false : !guessDirectPlay(item),
        // provisional until metadata loads
        offset: 0,
        // seconds skipped server-side (virtual)
        pendingSeek: null,
        // seek to apply once metadata loads (direct)
        quality: "auto",
        scrubbing: false,
        scrubFraction: 0,
        next: null,
        // next episode, resolved async
        destroyed: false
      };
      const video = el("video", { playsinline: "", preload: "auto" });
      const prefs = getVolumePrefs();
      video.volume = prefs.volume;
      video.muted = prefs.muted;
      const playerRoot = el("div", { class: "player-root buffering" });
      playerRoot.append(video, el("div", { class: "player-spinner" }));
      if (isMesh) {
        playerRoot.append(el("div", {
          class: "player-net-loading",
          role: "status",
          text: "Cargando de la red\u2026"
        }));
      }
      const backBtn = btn("ctrl-btn", "back", "Volver");
      const titleBox = el("div", { class: "player-title" });
      if (item.type === "episode" && item.show) {
        titleBox.append(
          el("h1", { text: item.show }),
          el("p", { text: `T${(_a = item.season) != null ? _a : "?"} E${(_b = item.episode) != null ? _b : "?"} \xB7 ${item.title || ""}` })
        );
      } else {
        titleBox.append(el("h1", { text: item.title || "Sin t\xEDtulo" }));
        if (item.year) titleBox.append(el("p", { text: String(item.year) }));
      }
      const topBar = el("div", { class: "player-top" }, backBtn, titleBox);
      const seekFill = el("div", { class: "seek-fill" });
      const seekBuffered = el("div", { class: "seek-buffered" });
      const seekHandle = el("div", { class: "seek-handle" });
      const seekBubble = el("div", { class: "seek-bubble", text: "00:00" });
      const seekTrack = el("div", { class: "seek-track" }, seekBuffered, seekFill, seekHandle);
      const seek = el("div", {
        class: "seek",
        role: "slider",
        tabindex: "0",
        "aria-label": "Posici\xF3n de reproducci\xF3n",
        "aria-valuemin": "0"
      }, seekTrack, seekBubble);
      const playBtn = btn("ctrl-btn big", "play", "Reproducir");
      const rewindBtn = btn("ctrl-btn", "rewind10", "Retroceder 10 segundos");
      const forwardBtn = btn("ctrl-btn", "forward10", "Avanzar 10 segundos");
      const muteBtn = btn("ctrl-btn", "volume", "Silenciar");
      const volumeSlider = el("input", {
        type: "range",
        min: "0",
        max: "1",
        step: "0.05",
        value: String(video.volume),
        "aria-label": "Volumen"
      });
      const volumeGroup = el("div", { class: "volume-group" }, muteBtn, volumeSlider);
      const timeLabel = el("span", { class: "time-label" });
      const nextBtn = el("button", { class: "next-btn", type: "button", hidden: "" });
      nextBtn.innerHTML = `${ICONS.next}<span>Siguiente episodio</span>`;
      const qualityBtn = el("button", {
        class: "quality-btn",
        type: "button",
        "aria-haspopup": "true",
        "aria-expanded": "false"
      }, "Calidad: Auto");
      const qualityMenu = el("div", { class: "quality-menu", hidden: "" });
      const qualityWrap = el("div", { class: "quality-wrap", hidden: "" }, qualityBtn, qualityMenu);
      const fsBtn = btn("ctrl-btn", "fullscreen", "Pantalla completa");
      const controls = el(
        "div",
        { class: "controls" },
        playBtn,
        rewindBtn,
        forwardBtn,
        volumeGroup,
        timeLabel,
        el("div", { class: "spacer" }),
        nextBtn,
        qualityWrap,
        fsBtn
      );
      const bottomBar = el("div", { class: "player-bottom" }, seek, controls);
      const ui = el("div", { class: "player-ui" }, topBar, bottomBar);
      playerRoot.append(ui);
      root.append(playerRoot);
      function totalDuration() {
        if (!state.virtual && Number.isFinite(video.duration) && video.duration > 0) {
          return video.duration;
        }
        return Number(item.duration) || 0;
      }
      function currentPosition() {
        return state.offset + (video.currentTime || 0);
      }
      function loadStream(position) {
        playerRoot.classList.add("buffering");
        const total = totalDuration();
        if (total > 2 && position > total - 1) position = total - 1;
        if (state.virtual) {
          state.offset = Math.max(0, Math.floor(position));
          state.pendingSeek = null;
          const url = streamUrl(item.id, { start: state.offset, quality: state.quality });
          video.src = url;
          syncRealStart(url);
        } else {
          state.offset = 0;
          state.pendingSeek = position > 0.5 ? position : null;
          video.src = streamUrl(item.id, { quality: state.quality });
        }
        video.load();
        const playing = video.play();
        if (playing && playing.catch) playing.catch(() => {
        });
      }
      let realStartToken = 0;
      function syncRealStart(url) {
        const token = ++realStartToken;
        if (state.offset <= 0 || typeof fetch !== "function") return;
        fetch(url, { method: "HEAD" }).then((res) => {
          const real = parseFloat(res.headers.get("X-RomeFlix-Start"));
          if (token !== realStartToken || state.destroyed || !state.virtual) return;
          if (Number.isFinite(real) && real >= 0 && real <= state.offset) {
            state.offset = real;
            updateTimeline();
          }
        }).catch(() => {
        });
      }
      function seekTo(seconds) {
        const total = totalDuration();
        const target = Math.min(Math.max(0, seconds), total > 2 ? total - 1 : seconds);
        if (state.virtual) {
          saveNow();
          loadStream(target);
        } else {
          video.currentTime = target;
        }
        updateTimeline();
      }
      function skip(delta) {
        seekTo(currentPosition() + delta);
      }
      let saveTimer = null;
      function saveNow(positionOverride, useBeacon = false) {
        if (!profileId) return;
        const duration = Math.round(totalDuration());
        const position = Math.round(positionOverride != null ? positionOverride : currentPosition());
        if (!duration || position <= 0) return;
        if (useBeacon) {
          saveProgressBeacon(profileId, item.id, position, duration);
        } else {
          api.saveProgress(profileId, item.id, position, duration).catch(() => {
          });
        }
      }
      saveTimer = setInterval(() => {
        if (!video.paused && !video.ended) saveNow();
      }, SAVE_INTERVAL_MS);
      const onVisibility = () => {
        if (document.visibilityState === "hidden") saveNow(null, true);
      };
      document.addEventListener("visibilitychange", onVisibility);
      const onPageHide = () => saveNow(null, true);
      window.addEventListener("pagehide", onPageHide);
      function updatePlayIcon() {
        playBtn.innerHTML = video.paused ? ICONS.play : ICONS.pause;
        const label = video.paused ? "Reproducir" : "Pausar";
        playBtn.setAttribute("aria-label", label);
        playBtn.title = label;
      }
      function updateMuteIcon() {
        const muted = video.muted || video.volume === 0;
        muteBtn.innerHTML = muted ? ICONS.muted : ICONS.volume;
        const label = muted ? "Quitar silencio" : "Silenciar";
        muteBtn.setAttribute("aria-label", label);
        muteBtn.title = label;
      }
      function updateFsIcon() {
        const active = !!document.fullscreenElement;
        fsBtn.innerHTML = active ? ICONS.exitFullscreen : ICONS.fullscreen;
        const label = active ? "Salir de pantalla completa" : "Pantalla completa";
        fsBtn.setAttribute("aria-label", label);
        fsBtn.title = label;
      }
      function updateTimeline() {
        const total = totalDuration();
        const pos = state.scrubbing ? state.scrubFraction * total : currentPosition();
        const fraction = total > 0 ? Math.min(1, pos / total) : 0;
        seekFill.style.width = `${(fraction * 100).toFixed(2)}%`;
        seekHandle.style.left = `${(fraction * 100).toFixed(2)}%`;
        timeLabel.innerHTML = "";
        timeLabel.append(el("b", { text: formatTime(pos) }), ` / ${formatTime(total)}`);
        seek.setAttribute("aria-valuemax", String(Math.round(total)));
        seek.setAttribute("aria-valuenow", String(Math.round(pos)));
        seek.setAttribute("aria-valuetext", `${formatTime(pos)} de ${formatTime(total)}`);
        if (!state.virtual && video.buffered && video.buffered.length && total > 0) {
          const end = video.buffered.end(video.buffered.length - 1);
          seekBuffered.style.width = `${Math.min(100, end / total * 100).toFixed(2)}%`;
        } else {
          seekBuffered.style.width = "0";
        }
      }
      function updateQualityUI() {
        qualityWrap.hidden = isMesh || !state.virtual;
        const active = QUALITIES.find((q) => q.value === state.quality) || QUALITIES[0];
        qualityBtn.textContent = `Calidad: ${active.label}`;
        qualityMenu.innerHTML = "";
        const maxH = Number(item.height) || 0;
        for (const q of QUALITIES) {
          if (q.value !== "auto" && maxH > 0 && Number(q.value) > maxH) continue;
          const option = el("button", {
            class: q.value === state.quality ? "selected" : "",
            type: "button",
            text: q.label
          });
          option.addEventListener("click", () => {
            qualityMenu.hidden = true;
            qualityBtn.setAttribute("aria-expanded", "false");
            if (q.value === state.quality) return;
            state.quality = q.value;
            const pos = currentPosition();
            loadStream(pos);
            updateQualityUI();
          });
          qualityMenu.append(option);
        }
      }
      video.addEventListener("loadedmetadata", () => {
        const finite = Number.isFinite(video.duration) && video.duration > 0;
        if (!finite && !state.virtual && !isMesh) {
          state.virtual = true;
          if (state.pendingSeek != null && state.pendingSeek > 0.5) {
            const target = state.pendingSeek;
            state.pendingSeek = null;
            loadStream(target);
            return;
          }
          state.pendingSeek = null;
        } else if (!state.virtual && state.pendingSeek != null) {
          if (finite) video.currentTime = state.pendingSeek;
          state.pendingSeek = null;
        }
        updateQualityUI();
        updateTimeline();
      });
      video.addEventListener("timeupdate", () => {
        if (!state.scrubbing) updateTimeline();
      });
      video.addEventListener("progress", () => {
        if (!state.scrubbing) updateTimeline();
      });
      video.addEventListener("play", () => {
        updatePlayIcon();
        wakeControls();
      });
      video.addEventListener("pause", () => {
        updatePlayIcon();
        wakeControls();
        if (!video.ended) saveNow();
      });
      video.addEventListener("waiting", () => playerRoot.classList.add("buffering"));
      video.addEventListener("playing", () => playerRoot.classList.remove("buffering"));
      video.addEventListener("canplay", () => playerRoot.classList.remove("buffering"));
      video.addEventListener("volumechange", () => {
        updateMuteIcon();
        volumeSlider.value = String(video.muted ? 0 : video.volume);
        setVolumePrefs(video.volume, video.muted);
      });
      video.addEventListener("ended", () => {
        saveNow(totalDuration());
        showEndOverlay();
      });
      video.addEventListener("error", () => {
        if (state.destroyed || !video.src) return;
        playerRoot.classList.remove("buffering");
        showErrorOverlay();
      });
      let overlay = null;
      function closeOverlay() {
        if (overlay) {
          overlay.remove();
          overlay = null;
        }
      }
      function showEndOverlay() {
        var _a2, _b2;
        closeOverlay();
        overlay = el("div", { class: "player-overlay" });
        overlay.append(el("h2", { text: "Reproducci\xF3n finalizada" }));
        const actions = el("div", { class: "actions" });
        if (state.next) {
          const nextEp = state.next;
          const goNext = el("button", { class: "btn primary", type: "button" });
          goNext.innerHTML = `${ICONS.play}<span></span>`;
          goNext.querySelector("span").textContent = ` Siguiente: T${(_a2 = nextEp.season) != null ? _a2 : "?"} E${(_b2 = nextEp.episode) != null ? _b2 : "?"} \xB7 ${nextEp.title || ""}`;
          goNext.addEventListener("click", () => {
            location.hash = `#/player/${nextEp.id}?t=0`;
          });
          actions.append(goNext);
        } else {
          const replay = el("button", { class: "btn primary", type: "button", text: "Ver de nuevo" });
          replay.addEventListener("click", () => {
            closeOverlay();
            state.virtual ? loadStream(0) : seekTo(0);
            video.play().catch(() => {
            });
          });
          actions.append(replay);
        }
        const back = el("button", { class: "btn ghost", type: "button", text: "Volver" });
        back.addEventListener("click", goBack);
        actions.append(back);
        overlay.append(actions);
        playerRoot.append(overlay);
        wakeControls();
      }
      function showErrorOverlay() {
        closeOverlay();
        overlay = el("div", { class: "player-overlay" });
        overlay.append(
          el("h2", { text: "No se pudo reproducir el video" }),
          el("p", { text: "Puede que el servidor est\xE9 ocupado (demasiadas transcodificaciones) o que el archivo no est\xE9 disponible. Int\xE9ntalo de nuevo." })
        );
        const retry = el("button", { class: "btn primary", type: "button", text: "Reintentar" });
        retry.addEventListener("click", () => {
          closeOverlay();
          loadStream(currentPosition());
        });
        const back = el("button", { class: "btn ghost", type: "button", text: "Volver" });
        back.addEventListener("click", goBack);
        overlay.append(el("div", { class: "actions" }, retry, back));
        playerRoot.append(overlay);
        wakeControls();
      }
      function buildFatal(message, itemId) {
        const back = el("a", { class: "btn primary", href: "#/home", text: "Ir al inicio" });
        const retry = el("a", { class: "btn ghost", href: `#/player/${itemId}`, text: "Reintentar", onclick: () => location.reload() });
        return el(
          "div",
          { class: "player-root" },
          el(
            "div",
            { class: "player-overlay" },
            el("h2", { text: "No se pudo cargar el video" }),
            el("p", { text: message }),
            el("div", { class: "actions" }, back, retry)
          )
        );
      }
      function togglePlay() {
        closeOverlayIfEnded();
        if (video.paused) video.play().catch(() => {
        });
        else video.pause();
      }
      function closeOverlayIfEnded() {
        if (overlay && video.ended) {
          closeOverlay();
        }
      }
      function toggleMute() {
        video.muted = !video.muted;
      }
      function toggleFullscreen() {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {
          });
        } else {
          (playerRoot.requestFullscreen ? playerRoot.requestFullscreen() : Promise.reject()).catch(() => {
          });
        }
      }
      function goBack() {
        if (item.type === "episode" && item.show && !isMesh) location.hash = `#/show/${slugify(item.show)}`;
        else location.hash = `#/item/${item.id}`;
      }
      playBtn.addEventListener("click", togglePlay);
      rewindBtn.addEventListener("click", () => skip(-SKIP_SECONDS));
      forwardBtn.addEventListener("click", () => skip(SKIP_SECONDS));
      muteBtn.addEventListener("click", toggleMute);
      fsBtn.addEventListener("click", toggleFullscreen);
      backBtn.addEventListener("click", goBack);
      volumeSlider.addEventListener("input", () => {
        const v = parseFloat(volumeSlider.value);
        video.volume = Number.isFinite(v) ? v : 1;
        video.muted = video.volume === 0;
      });
      qualityBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const open = qualityMenu.hidden;
        qualityMenu.hidden = !open;
        qualityBtn.setAttribute("aria-expanded", open ? "true" : "false");
      });
      playerRoot.addEventListener("click", () => {
        if (!qualityMenu.hidden) {
          qualityMenu.hidden = true;
          qualityBtn.setAttribute("aria-expanded", "false");
        }
      });
      let clickTimer = null;
      video.addEventListener("click", () => {
        if (clickTimer) return;
        clickTimer = setTimeout(() => {
          clickTimer = null;
          togglePlay();
        }, 220);
      });
      video.addEventListener("dblclick", () => {
        if (clickTimer) {
          clearTimeout(clickTimer);
          clickTimer = null;
        }
        toggleFullscreen();
      });
      document.addEventListener("fullscreenchange", updateFsIcon);
      function fractionFromEvent(e) {
        const rect = seekTrack.getBoundingClientRect();
        if (rect.width <= 0) return 0;
        return Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      }
      function moveBubble(fraction) {
        const total = totalDuration();
        seekBubble.textContent = formatTime(fraction * total);
        seekBubble.style.left = `${(fraction * 100).toFixed(2)}%`;
      }
      seek.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 && e.pointerType === "mouse") return;
        state.scrubbing = true;
        seek.classList.add("scrubbing");
        try {
          seek.setPointerCapture(e.pointerId);
        } catch (e2) {
        }
        state.scrubFraction = fractionFromEvent(e);
        moveBubble(state.scrubFraction);
        updateTimeline();
      });
      seek.addEventListener("pointermove", (e) => {
        const fraction = fractionFromEvent(e);
        moveBubble(fraction);
        if (state.scrubbing) {
          state.scrubFraction = fraction;
          updateTimeline();
        }
      });
      const endScrub = (e) => {
        if (!state.scrubbing) return;
        state.scrubbing = false;
        seek.classList.remove("scrubbing");
        state.scrubFraction = fractionFromEvent(e);
        closeOverlayIfEnded();
        seekTo(state.scrubFraction * totalDuration());
      };
      seek.addEventListener("pointerup", endScrub);
      seek.addEventListener("pointercancel", () => {
        state.scrubbing = false;
        seek.classList.remove("scrubbing");
      });
      let hideTimer = null;
      function wakeControls() {
        playerRoot.classList.remove("idle");
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
          if (!video.paused && !state.scrubbing && qualityMenu.hidden && !overlay) {
            playerRoot.classList.add("idle");
          }
        }, HIDE_CONTROLS_MS);
      }
      playerRoot.addEventListener("pointermove", wakeControls);
      playerRoot.addEventListener("pointerdown", wakeControls);
      function onKeyDown(e) {
        if (state.destroyed) return;
        if (e.target && e.target.tagName === "INPUT") {
          wakeControls();
          return;
        }
        switch (e.key) {
          case " ":
          case "k":
          case "K":
            e.preventDefault();
            togglePlay();
            break;
          case "ArrowLeft":
            e.preventDefault();
            skip(-SKIP_SECONDS);
            break;
          case "ArrowRight":
            e.preventDefault();
            skip(SKIP_SECONDS);
            break;
          case "f":
          case "F":
            e.preventDefault();
            toggleFullscreen();
            break;
          case "m":
          case "M":
            e.preventDefault();
            toggleMute();
            break;
          case "Escape":
            if (!document.fullscreenElement) {
              if (!qualityMenu.hidden) {
                qualityMenu.hidden = true;
                qualityBtn.setAttribute("aria-expanded", "false");
              } else {
                goBack();
              }
            }
            break;
          default:
            break;
        }
        wakeControls();
      }
      document.addEventListener("keydown", onKeyDown);
      if (item.type === "episode" && item.show && !isMesh) {
        api.show(slugify(item.show)).then((show) => {
          if (state.destroyed) return;
          const flat = [];
          for (const season of show.seasons || []) {
            for (const ep of season.episodes || []) flat.push(ep);
          }
          flat.sort((a, b) => (a.season || 0) - (b.season || 0) || (a.episode || 0) - (b.episode || 0));
          const idx = flat.findIndex((ep) => ep.id === item.id);
          if (idx >= 0 && idx + 1 < flat.length) {
            state.next = flat[idx + 1];
            nextBtn.hidden = false;
            nextBtn.title = `Siguiente: ${state.next.title || ""}`;
          }
        }).catch(() => {
        });
      }
      nextBtn.addEventListener("click", () => {
        saveNow();
        location.hash = `#/player/${state.next.id}?t=0`;
      });
      let startAt = 0;
      const tParam = query ? query.get("t") : null;
      if (tParam != null) {
        const t = parseFloat(tParam);
        if (Number.isFinite(t) && t > 0) startAt = t;
      } else {
        const resume = Number(item.resumePosition);
        const dur = Number(item.duration);
        if (Number.isFinite(resume) && resume > 10 && dur > 0 && resume < dur * 0.92) {
          startAt = resume;
        }
      }
      updatePlayIcon();
      updateMuteIcon();
      updateFsIcon();
      updateQualityUI();
      updateTimeline();
      wakeControls();
      loadStream(startAt);
      return function cleanup() {
        state.destroyed = true;
        clearInterval(saveTimer);
        clearTimeout(hideTimer);
        if (clickTimer) clearTimeout(clickTimer);
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("visibilitychange", onVisibility);
        document.removeEventListener("fullscreenchange", updateFsIcon);
        window.removeEventListener("pagehide", onPageHide);
        if (!video.ended) saveNow();
        try {
          video.pause();
          video.removeAttribute("src");
          video.load();
        } catch (e) {
        }
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {
        });
      };
    });
  }

  // web/js/app.js
  var header = document.getElementById("app-header");
  var main = document.getElementById("app-main");
  var ID_PATTERN = "[a-f0-9]{12}|mesh:[a-f0-9]{8}:[a-f0-9]{40}";
  var ROUTES = [
    { name: "profiles", pattern: /^\/profiles$/, view: profiles_exports, title: "Perfiles" },
    { name: "home", pattern: /^\/home$/, view: home_exports, title: "Inicio" },
    { name: "item", pattern: new RegExp(`^/item/(${ID_PATTERN})$`), view: detail_exports, title: "Detalle" },
    { name: "show", pattern: /^\/show\/([a-z0-9-]+)$/, view: show_exports, title: "Serie" },
    { name: "player", pattern: new RegExp(`^/player/(${ID_PATTERN})$`), view: player_exports, title: "Reproduciendo" },
    { name: "search", pattern: /^\/search$/, view: search_exports, title: "Buscar" },
    { name: "settings", pattern: /^\/settings$/, view: settings_exports, title: "Ajustes" },
    { name: "mesh", pattern: /^\/mesh$/, view: mesh_exports, title: "Red / Malla" }
  ];
  var NAV_LINKS = [
    { href: "#/home", label: "Inicio", name: "home" },
    { href: "#/search", label: "Buscar", name: "search" },
    { href: "#/settings", label: "Ajustes", name: "settings" }
  ];
  var activeCleanup = null;
  var navToken = 0;
  function parseHash() {
    const raw = location.hash || "#/home";
    const noHash = raw.startsWith("#") ? raw.slice(1) : raw;
    const qIndex = noHash.indexOf("?");
    const path = qIndex === -1 ? noHash : noHash.slice(0, qIndex);
    const query = new URLSearchParams(qIndex === -1 ? "" : noHash.slice(qIndex + 1));
    return { path, query };
  }
  function renderHeader(activeName) {
    header.innerHTML = "";
    header.append(el("a", { class: "logo", href: "#/home", "aria-label": "RomeFlix \u2014 Inicio", text: "ROMEFLIX" }));
    const nav = el("nav", { class: "main-nav", "aria-label": "Navegaci\xF3n principal" });
    for (const link of NAV_LINKS) {
      const a = el("a", { href: link.href, text: link.label });
      if (link.name === activeName) a.setAttribute("aria-current", "page");
      nav.append(a);
    }
    header.append(nav);
    const profile = getProfile();
    if (profile) {
      header.append(el(
        "a",
        {
          class: "profile-chip",
          href: "#/profiles",
          title: "Cambiar de perfil",
          "aria-label": `Perfil actual: ${profile.name}. Cambiar de perfil`
        },
        el("span", { class: "avatar", "aria-hidden": "true", text: profile.avatar || "\u{1F642}" }),
        el("span", { class: "name", text: profile.name || "" })
      ));
    }
  }
  function navigate() {
    return __async(this, null, function* () {
      const token = ++navToken;
      const { path, query } = parseHash();
      let route = null;
      let match = null;
      for (const candidate of ROUTES) {
        match = path.match(candidate.pattern);
        if (match) {
          route = candidate;
          break;
        }
      }
      if (route && route.name !== "profiles" && !getProfile()) {
        location.hash = "#/profiles";
        return;
      }
      if (activeCleanup) {
        try {
          activeCleanup();
        } catch (e) {
        }
        activeCleanup = null;
      }
      const chromeless = route && (route.name === "player" || route.name === "profiles");
      header.hidden = !!chromeless || !route;
      document.body.classList.toggle("player-open", !!route && route.name === "player");
      renderHeader(route ? route.name : "");
      document.title = route ? `RomeFlix \u2014 ${route.title}` : "RomeFlix";
      main.innerHTML = "";
      window.scrollTo(0, 0);
      if (!route) {
        const back = el("a", { class: "btn primary", href: "#/home", text: "Ir al inicio" });
        main.append(el(
          "div",
          { class: "view" },
          el(
            "div",
            { class: "empty-state" },
            el("div", { class: "emoji", "aria-hidden": "true", text: "\u{1F9ED}" }),
            el("h2", { text: "P\xE1gina no encontrada" }),
            el("p", { text: "La direcci\xF3n que intentas abrir no existe." }),
            el("div", { class: "actions" }, back)
          )
        ));
        return;
      }
      const viewRoot = el("div", { class: `view-root view-${route.name}` });
      main.append(viewRoot);
      let cleanup = null;
      try {
        cleanup = yield route.view.render(viewRoot, match.slice(1), query);
      } catch (e) {
        if (token === navToken) {
          viewRoot.innerHTML = "";
          viewRoot.append(el(
            "div",
            { class: "view" },
            el(
              "div",
              { class: "empty-state" },
              el("div", { class: "emoji", "aria-hidden": "true", text: "\u{1F4E1}" }),
              el("h2", { text: "Algo sali\xF3 mal" }),
              el("p", { text: "No se pudo cargar esta pantalla. Comprueba la conexi\xF3n con el servidor." }),
              el(
                "div",
                { class: "actions" },
                el("button", { class: "btn primary", type: "button", onclick: () => navigate() }, "Reintentar")
              )
            )
          ));
        }
        return;
      }
      if (typeof cleanup === "function") {
        if (token === navToken) activeCleanup = cleanup;
        else {
          try {
            cleanup();
          } catch (e) {
          }
        }
      }
    });
  }
  function boot() {
    return __async(this, null, function* () {
      const stored = getProfile();
      if (stored) {
        try {
          const profiles = yield api.profiles();
          if (!profiles.some((p) => p.id === stored.id)) clearProfile();
        } catch (e) {
        }
      }
      if (!location.hash) {
        location.hash = getProfile() ? "#/home" : "#/profiles";
      }
      navigate();
    });
  }
  window.addEventListener("hashchange", navigate);
  boot();
})();
