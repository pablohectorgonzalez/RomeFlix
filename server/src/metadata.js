'use strict';

// TMDB metadata layer, OFFLINE-FIRST and privacy-preserving.
//   MetadataCache — a JSON key/value store of raw TMDB responses under dataDir,
//                   so a machine with no internet still shows everything it has.
//   MetaState     — small persisted UI/run state (enable override, last run).
//   TmdbProvider  — cache-first TMDB client. Every network method returns null
//                   on ANY error or when no API key is configured, so the rest
//                   of RomeFlix behaves exactly as before the feature existed.
//
// Only Node 18 globals are used (fetch, AbortController); no npm deps.

const { writeJsonAtomic, readJsonSafe } = require('./library');

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';
const REQUEST_TIMEOUT_MS = 10000;
const MIN_INTERVAL_MS = 250; // >= 250ms between requests (concurrency 1)
const CACHE_SAVE_DEBOUNCE_MS = 500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Combining diacritical marks (U+0300–U+036F), built from escapes so the file
// stays plain-ASCII.
const DIACRITICS_RE = new RegExp('[\\u0300-\\u036f]', 'g');

/** Normalise a title for use in a resolve cache key (accent/case/punct-free). */
function normTitle(title) {
  return String(title == null ? '' : title)
    .normalize('NFKD')
    .replace(DIACRITICS_RE, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/* ------------------------------------------------------------------ */
/* MetadataCache                                                       */
/* ------------------------------------------------------------------ */

class MetadataCache {
  constructor(filePath) {
    this.filePath = filePath;
    const loaded = readJsonSafe(filePath, { version: 1, entries: {} }, 'metadata');
    this.data = (loaded && typeof loaded.entries === 'object' && loaded.entries)
      ? { version: 1, entries: loaded.entries }
      : { version: 1, entries: {} };
    this._saveChain = Promise.resolve();
    this._saveTimer = null;
  }

  /** Cached value for a key, or undefined when never fetched or older than maxAgeMs. */
  get(key, maxAgeMs) {
    const entry = this.data.entries[key];
    if (!entry) return undefined;
    if (maxAgeMs != null && Number.isFinite(maxAgeMs)) {
      const ts = entry.fetchedAt ? Date.parse(entry.fetchedAt) : NaN;
      if (!Number.isFinite(ts) || (Date.now() - ts) > maxAgeMs) return undefined; // stale -> re-fetch
    }
    return entry.value;
  }

  /** { value, fetchedAt } for a key, or undefined. */
  getEntry(key) {
    return this.data.entries[key];
  }

  set(key, value) {
    this.data.entries[key] = { value, fetchedAt: new Date().toISOString() };
    this._scheduleSave();
  }

  _scheduleSave() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.save();
    }, CACHE_SAVE_DEBOUNCE_MS);
    if (this._saveTimer.unref) this._saveTimer.unref();
  }

  save() {
    const snapshot = { version: 1, entries: this.data.entries };
    this._saveChain = this._saveChain
      .then(() => writeJsonAtomic(this.filePath, snapshot))
      .catch((err) => console.warn(`[metadata] No se pudo guardar ${this.filePath}: ${err.message}`));
    return this._saveChain;
  }
}

/* ------------------------------------------------------------------ */
/* MetaState                                                           */
/* ------------------------------------------------------------------ */

class MetaState {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = { version: 1, enabledOverride: null, lastRun: null, pending: false };
    const loaded = readJsonSafe(filePath, null, 'metadata-state');
    if (loaded && typeof loaded === 'object') {
      if (loaded.enabledOverride === null || typeof loaded.enabledOverride === 'boolean') {
        this.data.enabledOverride = loaded.enabledOverride;
      }
      if (loaded.lastRun === null || typeof loaded.lastRun === 'string') {
        this.data.lastRun = loaded.lastRun;
      }
      if (typeof loaded.pending === 'boolean') this.data.pending = loaded.pending;
    }
    this._saveChain = Promise.resolve();
  }

  get() {
    return this.data;
  }

  set(patch) {
    this.data = { ...this.data, ...patch, version: 1 };
    const snapshot = { ...this.data };
    this._saveChain = this._saveChain
      .then(() => writeJsonAtomic(this.filePath, snapshot))
      .catch((err) => console.warn(`[metadata-state] No se pudo guardar ${this.filePath}: ${err.message}`));
    return this._saveChain;
  }
}

/* ------------------------------------------------------------------ */
/* TmdbProvider                                                        */
/* ------------------------------------------------------------------ */

class TmdbProvider {
  constructor({ apiKey, language, posterSize, backdropSize, cache, cacheTtlDays } = {}) {
    this.source = 'tmdb';
    this.apiKey = (apiKey || '').trim();
    this.language = language || 'es-ES';
    this.posterSize = posterSize || 'w500';
    this.backdropSize = backdropSize || 'w780';
    this.cache = cache;
    // Cached TMDB responses older than this are treated as a miss and re-fetched
    // (so cacheTtlDays genuinely refreshes instead of serving forever).
    this._cacheTtlMs = (Number(cacheTtlDays) > 0 ? Number(cacheTtlDays) : 30) * 86400000;
    // concurrency=1 + >=250ms min-interval limiter
    this._chain = Promise.resolve();
    this._lastAt = 0;
    this._active = new Set(); // in-flight AbortControllers (for stop())
  }

  isEnabled() {
    return !!this.apiKey;
  }

  /** Abort every in-flight request (used by Enricher.stop()). */
  abort() {
    for (const controller of this._active) {
      try { controller.abort(); } catch { /* already settled */ }
    }
    this._active.clear();
  }

  _url(endpoint, params) {
    const url = new URL(TMDB_BASE + endpoint);
    url.searchParams.set('api_key', this.apiKey);
    url.searchParams.set('language', this.language);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
      }
    }
    return url.toString();
  }

  /** Serialize through the limiter, honouring the minimum interval. */
  _limit(fn) {
    const task = this._chain.then(async () => {
      const wait = this._lastAt + MIN_INTERVAL_MS - Date.now();
      if (wait > 0) await sleep(wait);
      this._lastAt = Date.now();
      return fn();
    });
    this._chain = task.then(() => undefined, () => undefined);
    return task;
  }

  async _fetch(url, asBuffer) {
    return this._limit(async () => {
      const controller = new AbortController();
      this._active.add(controller);
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: asBuffer ? undefined : { Accept: 'application/json' }
        });
        if (!res.ok) return null;
        if (asBuffer) return Buffer.from(await res.arrayBuffer());
        return await res.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        this._active.delete(controller);
      }
    });
  }

  async searchMovie(title, year) {
    if (!this.isEnabled()) return null;
    const norm = normTitle(title);
    if (!norm) return null;
    const key = `resolve:movie:${norm}:${year || ''}`;
    const cached = this.cache && this.cache.get(key, this._cacheTtlMs);
    if (cached !== undefined) return cached;
    const params = { query: title, include_adult: 'false' };
    if (year) params.year = year;
    const json = await this._fetch(this._url('/search/movie', params));
    if (json === null) return null;
    const result = (Array.isArray(json.results) && json.results[0]) || null;
    // Only cache real hits, so a nomatch can be retried later.
    if (result && this.cache) this.cache.set(key, result);
    return result;
  }

  async searchTv(title) {
    if (!this.isEnabled()) return null;
    const norm = normTitle(title);
    if (!norm) return null;
    const key = `resolve:tv:${norm}:`;
    const cached = this.cache && this.cache.get(key, this._cacheTtlMs);
    if (cached !== undefined) return cached;
    const json = await this._fetch(this._url('/search/tv', { query: title, include_adult: 'false' }));
    if (json === null) return null;
    const result = (Array.isArray(json.results) && json.results[0]) || null;
    if (result && this.cache) this.cache.set(key, result);
    return result;
  }

  /** Raw search results (up to the TMDB page) for the manual match picker. */
  async searchAll(type, query, year) {
    if (!this.isEnabled()) return [];
    const q = String(query == null ? '' : query).trim();
    if (!q) return [];
    const endpoint = type === 'tv' ? '/search/tv' : '/search/movie';
    const params = { query: q, include_adult: 'false' };
    if (type === 'movie' && year) params.year = year;
    const json = await this._fetch(this._url(endpoint, params));
    if (!json || !Array.isArray(json.results)) return [];
    return json.results;
  }

  async movieDetails(id) {
    if (!this.isEnabled() || !id) return null;
    const key = `tmdb:movie:${id}`;
    const cached = this.cache && this.cache.get(key, this._cacheTtlMs);
    if (cached !== undefined) return cached;
    const json = await this._fetch(this._url(`/movie/${id}`, { append_to_response: 'external_ids' }));
    if (json === null) return null;
    if (this.cache) this.cache.set(key, json);
    return json;
  }

  async tvDetails(id) {
    if (!this.isEnabled() || !id) return null;
    const key = `tmdb:tv:${id}`;
    const cached = this.cache && this.cache.get(key, this._cacheTtlMs);
    if (cached !== undefined) return cached;
    const json = await this._fetch(this._url(`/tv/${id}`, { append_to_response: 'external_ids' }));
    if (json === null) return null;
    if (this.cache) this.cache.set(key, json);
    return json;
  }

  async tvSeason(id, seasonNum) {
    if (!this.isEnabled() || !id || seasonNum === null || seasonNum === undefined) return null;
    const key = `tmdb:tv:${id}:season:${seasonNum}`;
    const cached = this.cache && this.cache.get(key, this._cacheTtlMs);
    if (cached !== undefined) return cached;
    const json = await this._fetch(this._url(`/tv/${id}/season/${seasonNum}`));
    if (json === null) return null;
    if (this.cache) this.cache.set(key, json);
    return json;
  }

  /** Download an image (no api key) as a Buffer, or null on any error. */
  async imageBuffer(tmdbPath, size) {
    if (!tmdbPath) return null;
    const url = `${TMDB_IMAGE_BASE}/${size || this.posterSize}${tmdbPath}`;
    return this._fetch(url, true);
  }

  posterUrl(tmdbPath, size) {
    if (!tmdbPath) return '';
    return `${TMDB_IMAGE_BASE}/${size || this.posterSize}${tmdbPath}`;
  }
}

/* ------------------------------------------------------------------ */
/* JikanProvider                                                       */
/* ------------------------------------------------------------------ */

// MyAnimeList metadata via the KEYLESS Jikan REST API (api.jikan.moe/v4).
// It is a drop-in adapter: it exposes the SAME interface as TmdbProvider and
// returns TMDB-SHAPED objects, so the Enricher's meta builders need no change.
// Jikan has NO IMDb ids and NO real "seasons" (anime stages are separate
// entries), so imdbId stays null and each stage is matched individually via
// searchTv(show). It is keyless, so isEnabled() is always true.

const JIKAN_BASE = 'https://api.jikan.moe/v4';
const JIKAN_MIN_INTERVAL_MS = 1100; // respect Jikan's ~60 req/min limit

class JikanProvider {
  constructor({ language, posterSize, backdropSize, cache, cacheTtlDays } = {}) {
    this.source = 'mal';
    this.language = language || 'es-ES';
    this.posterSize = posterSize || 'w500';
    this.backdropSize = backdropSize || 'w780';
    this.cache = cache;
    // Cached responses older than this are treated as a miss and re-fetched.
    this._cacheTtlMs = (Number(cacheTtlDays) > 0 ? Number(cacheTtlDays) : 30) * 86400000;
    // concurrency=1 + >=1100ms min-interval limiter (Jikan is keyless & capped)
    this._chain = Promise.resolve();
    this._lastAt = 0;
    this._active = new Set(); // in-flight AbortControllers (for abort())
  }

  isEnabled() {
    return true; // keyless: always available
  }

  /** Abort every in-flight request (used by Enricher.stop()). */
  abort() {
    for (const controller of this._active) {
      try { controller.abort(); } catch { /* already settled */ }
    }
    this._active.clear();
  }

  _url(endpoint, params) {
    const url = new URL(JIKAN_BASE + endpoint);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
      }
    }
    return url.toString();
  }

  /** Serialize through the limiter, honouring the minimum interval. */
  _limit(fn) {
    const task = this._chain.then(async () => {
      const wait = this._lastAt + JIKAN_MIN_INTERVAL_MS - Date.now();
      if (wait > 0) await sleep(wait);
      this._lastAt = Date.now();
      return fn();
    });
    this._chain = task.then(() => undefined, () => undefined);
    return task;
  }

  async _fetch(url, asBuffer) {
    return this._limit(async () => {
      const controller = new AbortController();
      this._active.add(controller);
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: asBuffer ? undefined : { Accept: 'application/json' }
        });
        if (!res.ok) return null;
        if (asBuffer) return Buffer.from(await res.arrayBuffer());
        return await res.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        this._active.delete(controller);
      }
    });
  }

  /** Jikan puts payloads under json.data as either an array or an object. */
  _arr(json) {
    if (!json) return [];
    if (Array.isArray(json.data)) return json.data;
    if (json.data && typeof json.data === 'object') return [json.data];
    return [];
  }

  /** Map a Jikan anime object to a TMDB-shaped detail object. */
  _mapAnime(A) {
    if (!A || typeof A !== 'object') return null;
    const aired = (A.aired && A.aired.from) || (A.year ? String(A.year) + '-01-01' : null);
    const poster = (A.images && A.images.jpg &&
      (A.images.jpg.large_image_url || A.images.jpg.image_url)) || null;
    return {
      id: A.mal_id,
      external_ids: { imdb_id: null },
      title: A.title_english || A.title,
      name: A.title_english || A.title,
      original_name: A.title,
      overview: A.synopsis || '',
      genres: (A.genres || []).map((g) => ({ name: g.name })),
      vote_average: (typeof A.score === 'number' ? A.score : null),
      runtime: null,
      release_date: aired,
      first_air_date: aired,
      poster_path: poster,
      backdrop_path: null
    };
  }

  async searchMovie(title, year) {
    const norm = normTitle(title);
    if (!norm) return null;
    const key = `resolve:jikan:movie:${norm}:${year || ''}`;
    const cached = this.cache && this.cache.get(key, this._cacheTtlMs);
    if (cached !== undefined) return cached;
    const json = await this._fetch(this._url('/anime', { q: title, type: 'movie', limit: 1, sfw: 'true' }));
    if (json === null) return null;
    const first = this._arr(json)[0] || null;
    const result = first ? this._mapAnime(first) : null;
    if (result && this.cache) this.cache.set(key, result);
    return result;
  }

  async searchTv(title) {
    const norm = normTitle(title);
    if (!norm) return null;
    const key = `resolve:jikan:tv:${norm}`;
    const cached = this.cache && this.cache.get(key, this._cacheTtlMs);
    if (cached !== undefined) return cached;
    const json = await this._fetch(this._url('/anime', { q: title, limit: 1, sfw: 'true' }));
    if (json === null) return null;
    const first = this._arr(json)[0] || null;
    const result = first ? this._mapAnime(first) : null;
    if (result && this.cache) this.cache.set(key, result);
    return result;
  }

  /** Raw search results (mapped to a compact shape) for the manual match picker. */
  async searchAll(type, query) {
    const q = String(query == null ? '' : query).trim();
    if (!q) return [];
    const json = await this._fetch(this._url('/anime', { q, limit: 8, sfw: 'true' }));
    if (!json) return [];
    return this._arr(json).map((A) => {
      const aired = (A.aired && A.aired.from) || null;
      const poster = (A.images && A.images.jpg &&
        (A.images.jpg.large_image_url || A.images.jpg.image_url)) || null;
      return {
        id: A.mal_id,
        title: A.title_english || A.title,
        name: A.title,
        release_date: aired,
        first_air_date: aired,
        poster_path: poster,
        overview: A.synopsis || ''
      };
    });
  }

  async movieDetails(id) {
    return this._animeDetails(id);
  }

  async tvDetails(id) {
    return this._animeDetails(id);
  }

  async _animeDetails(id) {
    if (!id) return null;
    const key = `jikan:anime:${id}`;
    const cached = this.cache && this.cache.get(key, this._cacheTtlMs);
    if (cached !== undefined) return cached;
    const json = await this._fetch(this._url(`/anime/${id}/full`));
    if (json === null) return null;
    const data = this._arr(json)[0] || null;
    const mapped = data ? this._mapAnime(data) : null;
    if (mapped && this.cache) this.cache.set(key, mapped);
    return mapped;
  }

  async tvSeason(id) {
    if (!id) return null;
    const key = `jikan:anime:${id}:episodes`;
    const cached = this.cache && this.cache.get(key, this._cacheTtlMs);
    if (cached !== undefined) return cached;
    const episodes = [];
    let ok = false;
    let page = 1;
    for (let i = 0; i < 3; i += 1) { // follow pagination up to 3 pages
      const json = await this._fetch(this._url(`/anime/${id}/episodes`, { page }));
      if (json === null) break;
      ok = true;
      for (const e of this._arr(json)) {
        episodes.push({
          episode_number: e.mal_id,
          id: null,
          name: e.title || e.title_romanji || null,
          overview: '',
          vote_average: (typeof e.score === 'number' ? e.score : null),
          still_path: null,
          runtime: null
        });
      }
      if (!(json.pagination && json.pagination.has_next_page)) break;
      page += 1;
    }
    if (!ok) return null;
    const result = { poster_path: null, episodes };
    if (this.cache) this.cache.set(key, result);
    return result;
  }

  /** Download an image from its FULL url (keyless) as a Buffer, or null on error. */
  async imageBuffer(url) {
    if (!url) return null;
    return this._fetch(url, true);
  }

  posterUrl(url) {
    return url || '';
  }
}


// AniList (graphql.anilist.co) — KEYLESS anime metadata with its OWN database,
// independent of MyAnimeList (so it stays up when Jikan/MAL is down). Drop-in
// adapter returning TMDB-SHAPED objects. AniList exposes NO reliable per-episode
// titles (only an episode count) and NO IMDb ids, so tvSeason() returns no episode
// list (the scanned filename keeps the episode title) and imdbId is null. Its wide
// bannerImage becomes the backdrop. Keyless -> isEnabled() is always true.

const ANILIST_URL = 'https://graphql.anilist.co';
const ANILIST_MIN_INTERVAL_MS = 1500; // AniList can throttle to ~30 req/min when degraded
const ANILIST_FIELDS = 'id title{romaji english native} description(asHtml:false) '
  + 'genres averageScore episodes seasonYear startDate{year} '
  + 'coverImage{extraLarge large} bannerImage';

// AniList indexes anime "stages/seasons" as ORDINAL WORDS ("Fifth Stage"), not
// digits ("5th Stage"), so a digit search can miss. We retry with the word form.
const ORDINAL_WORDS = {
  1: 'First', 2: 'Second', 3: 'Third', 4: 'Fourth', 5: 'Fifth',
  6: 'Sixth', 7: 'Seventh', 8: 'Eighth', 9: 'Ninth', 10: 'Tenth'
};
function ordinalToWords(s) {
  return String(s).replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/gi, (m, n) => ORDINAL_WORDS[Number(n)] || m);
}

class AniListProvider {
  constructor({ language, posterSize, backdropSize, cache, cacheTtlDays } = {}) {
    this.source = 'anilist';
    this.language = language || 'es-ES';
    this.posterSize = posterSize || 'w500';
    this.backdropSize = backdropSize || 'w780';
    this.cache = cache;
    this._cacheTtlMs = (Number(cacheTtlDays) > 0 ? Number(cacheTtlDays) : 30) * 86400000;
    this._chain = Promise.resolve();
    this._lastAt = 0;
    this._active = new Set();
  }

  isEnabled() {
    return true; // keyless
  }

  abort() {
    for (const controller of this._active) {
      try { controller.abort(); } catch { /* already settled */ }
    }
    this._active.clear();
  }

  _limit(fn) {
    const task = this._chain.then(async () => {
      const wait = this._lastAt + ANILIST_MIN_INTERVAL_MS - Date.now();
      if (wait > 0) await sleep(wait);
      this._lastAt = Date.now();
      return fn();
    });
    this._chain = task.then(() => undefined, () => undefined);
    return task;
  }

  async _gql(query, variables) {
    return this._limit(async () => {
      const controller = new AbortController();
      this._active.add(controller);
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const res = await fetch(ANILIST_URL, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query, variables })
        });
        if (!res.ok) return null;
        const json = await res.json();
        if (!json || json.errors || !json.data) return null;
        return json.data;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        this._active.delete(controller);
      }
    });
  }

  async _image(url) {
    // CDN images (s4.anilist.co) are NOT the rate-limited GraphQL API, so they
    // skip the 1.5s limiter — otherwise a whole series' posters would crawl.
    if (!url) return null;
    const controller = new AbortController();
    this._active.add(controller);
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      this._active.delete(controller);
    }
  }

  _map(m) {
    if (!m) return null;
    const t = m.title || {};
    const title = t.english || t.romaji || t.native || '';
    const year = (m.startDate && m.startDate.year) || m.seasonYear || null;
    const score = (typeof m.averageScore === 'number') ? Math.round(m.averageScore) / 10 : null;
    const poster = (m.coverImage && (m.coverImage.extraLarge || m.coverImage.large)) || null;
    return {
      id: m.id,
      external_ids: { imdb_id: null },
      title,
      name: title,
      original_name: t.native || title,
      overview: String(m.description || '').replace(/<[^>]+>/g, '').trim(),
      genres: (m.genres || []).map((g) => ({ name: g })),
      vote_average: score,
      runtime: null,
      release_date: year ? String(year) + '-01-01' : null,
      first_air_date: year ? String(year) + '-01-01' : null,
      poster_path: poster,       // full URL; imageBuffer fetches it directly
      backdrop_path: m.bannerImage || null
    };
  }

  async _searchOnce(q) {
    const data = await this._gql('query($q:String){Media(search:$q,type:ANIME){' + ANILIST_FIELDS + '}}', { q });
    return this._map(data && data.Media);
  }

  async _searchMedia(query) {
    const q = String(query == null ? '' : query).trim();
    if (!q) return null;
    const key = `resolve:anilist:${normTitle(q)}`;
    const cached = this.cache && this.cache.get(key, this._cacheTtlMs);
    if (cached !== undefined) return cached;
    let mapped = await this._searchOnce(q);
    if (!mapped) {
      const alt = ordinalToWords(q); // "5th Stage" -> "Fifth Stage"
      if (alt !== q) mapped = await this._searchOnce(alt);
    }
    if (mapped && this.cache) {
      this.cache.set(key, mapped);
      this.cache.set('anilist:media:' + mapped.id, mapped); // makes *Details(id) a cache hit
    }
    return mapped;
  }

  async searchMovie(title) {
    return this._searchMedia(title);
  }

  async searchTv(title) {
    return this._searchMedia(title);
  }

  async _details(id) {
    if (!id) return null;
    const key = 'anilist:media:' + id;
    const cached = this.cache && this.cache.get(key, this._cacheTtlMs);
    if (cached !== undefined) return cached;
    const data = await this._gql('query($id:Int){Media(id:$id,type:ANIME){' + ANILIST_FIELDS + '}}', { id: Number(id) });
    const mapped = this._map(data && data.Media);
    if (mapped && this.cache) this.cache.set(key, mapped);
    return mapped;
  }

  async movieDetails(id) {
    return this._details(id);
  }

  async tvDetails(id) {
    return this._details(id);
  }

  // AniList has no reliable per-episode titles -> no episode list. The scanned
  // filename keeps the episode title; the series poster/backdrop still apply.
  async tvSeason() {
    return { poster_path: null, episodes: [] };
  }

  async searchAll(type, query) {
    const q = String(query == null ? '' : query).trim();
    if (!q) return [];
    const data = await this._gql('query($q:String){Page(perPage:8){media(search:$q,type:ANIME){' + ANILIST_FIELDS + '}}}', { q });
    const list = (data && data.Page && Array.isArray(data.Page.media)) ? data.Page.media : [];
    return list.map((m) => {
      const mapped = this._map(m);
      return {
        id: mapped.id,
        title: mapped.title,
        name: mapped.name,
        release_date: mapped.release_date,
        first_air_date: mapped.first_air_date,
        poster_path: mapped.poster_path,
        overview: mapped.overview
      };
    });
  }

  async imageBuffer(url) {
    return this._image(url);
  }

  posterUrl(url) {
    return url || '';
  }
}

module.exports = { MetadataCache, MetaState, TmdbProvider, JikanProvider, AniListProvider };
