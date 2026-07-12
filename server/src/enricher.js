'use strict';

// Background enrichment: matches library items against TMDB, writes an additive
// item.meta sub-object and downloads poster/backdrop art under dataDir. It is
// OFFLINE-FIRST and PRIVACY-preserving:
//   - a no-op whenever the feature is disabled or no API key is present;
//   - only 'movies'/'shows' items (config.metadata.categories) ever reach the
//     network — 'home' and other categories are NEVER sent anywhere;
//   - every item is wrapped in try/catch, and a whole pass never throws;
//   - the loop pauses while a transcode is running, so a Raspberry Pi keeps its
//     CPU for playback.

const fs = require('fs');
const fsp = fs.promises;
const thumbnails = require('./thumbnails');

const DEBOUNCE_MS = 1000;
const SAVE_BATCH = 10;
const PAUSE_POLL_MS = 2000;
const DAY_MS = 24 * 60 * 60 * 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Enricher {
  constructor({ library, cache, provider, state, config, dataDir, streaming } = {}) {
    this.library = library;
    this.cache = cache;
    this.provider = provider;
    this.state = state;
    this.config = config;
    this.dataDir = dataDir;
    this.streaming = streaming;

    this._debounce = null;
    this._running = false;
    this._rerun = false;
    this._stopped = false;
  }

  isEnabled() {
    const meta = (this.config && this.config.metadata) || {};
    const override = this.state ? this.state.get().enabledOverride : null;
    const on = override != null ? override : !!meta.enabled;
    return !!on && !!(this.provider && this.provider.isEnabled());
  }

  /* ---------------- config helpers ---------------- */

  _meta() {
    return (this.config && this.config.metadata) || {};
  }

  _categories() {
    const cats = this._meta().categories;
    return Array.isArray(cats) ? cats : ['movies', 'shows'];
  }

  _posterSize() {
    return this._meta().posterSize || 'w500';
  }

  _backdropSize() {
    return this._meta().backdropSize || 'w780';
  }

  _ttlMs(key, fallbackDays) {
    const n = Number(this._meta()[key]);
    return (Number.isFinite(n) && n >= 0 ? n : fallbackDays) * DAY_MS;
  }

  /* ---------------- scheduling ---------------- */

  requestEnrich() {
    if (this._stopped) return;
    if (this._debounce) clearTimeout(this._debounce);
    this._debounce = setTimeout(() => {
      this._debounce = null;
      if (!this.isEnabled()) return;
      this.enrichAll().catch((err) => console.warn(`[enricher] ${err.message}`));
    }, DEBOUNCE_MS);
    if (this._debounce.unref) this._debounce.unref();
  }

  /* ---------------- candidate selection ---------------- */

  _isEpisode(item) {
    return item.category === 'shows';
  }

  _needsEnrich(item, force) {
    if (!this._categories().includes(item.category)) return false; // privacy gate
    const meta = item.meta;
    if (meta && meta.locked && !force) return false;
    if (force) return true;
    if (!meta) return true;
    const ts = meta.fetchedAt ? Date.parse(meta.fetchedAt) : NaN;
    const age = Date.now() - (Number.isFinite(ts) ? ts : 0);
    if (meta.status === 'ok') return age > this._ttlMs('cacheTtlDays', 30);
    return age > this._ttlMs('nomatchTtlDays', 3); // nomatch / error
  }

  /* ---------------- passes ---------------- */

  async enrichAll({ force = false } = {}) {
    if (!this.isEnabled()) return;
    if (this._running) { this._rerun = true; return; }
    this._running = true;
    this._rerun = false;
    this._stopped = false;
    try {
      if (this.state) await this.state.set({ pending: true });

      const items = this.library.onlineItems().filter((it) => this._needsEnrich(it, force));
      const movies = [];
      const groups = new Map(); // "show\0season" -> [items]
      for (const item of items) {
        if (this._isEpisode(item)) {
          const key = `${item.show || ''}\u0000${item.season == null ? '' : item.season}`;
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(item);
        } else {
          movies.push(item);
        }
      }

      let sinceSave = 0;
      const bump = async (n = 1) => {
        sinceSave += n;
        if (sinceSave >= SAVE_BATCH) {
          sinceSave = 0;
          await this.library.save();
        }
      };

      for (const item of movies) {
        if (this._stopped) break;
        await this._waitForIdle();
        if (this._stopped) break;
        try {
          await this._enrichMovie(item, { force });
        } catch {
          this._setStatus(item, 'error');
        }
        await bump();
      }

      for (const group of groups.values()) {
        if (this._stopped) break;
        await this._waitForIdle();
        if (this._stopped) break;
        try {
          await this._enrichEpisodeGroup(group);
        } catch {
          for (const item of group) this._setStatus(item, 'error');
        }
        await bump(group.length);
      }

      await this.library.save();
    } catch (err) {
      console.warn(`[enricher] Fallo en el pase: ${err.message}`);
    } finally {
      try {
        if (this.state) await this.state.set({ lastRun: new Date().toISOString(), pending: false });
      } catch { /* state save best-effort */ }
      this._running = false;
      if (this._rerun && !this._stopped && this.isEnabled()) {
        this._rerun = false;
        this.enrichAll().catch(() => {});
      }
    }
  }

  async enrichOne(id, { force = false } = {}) {
    if (!this.isEnabled()) return;
    const item = this.library.getItem(id);
    if (!item) return;
    if (!this._categories().includes(item.category)) return; // privacy gate
    try {
      await this._waitForIdle();
      if (this._isEpisode(item)) await this._enrichEpisodeGroup([item]);
      else await this._enrichMovie(item, { force });
      await this.library.save();
      if (this.state) await this.state.set({ lastRun: new Date().toISOString() });
    } catch {
      this._setStatus(item, 'error');
      await this.library.save();
    }
  }

  /* ---------------- per-item enrichment ---------------- */

  async _enrichMovie(item, { force } = {}) {
    void force;
    const search = await this.provider.searchMovie(item.title, item.year || null);
    if (!search || !search.id) { this._setStatus(item, 'nomatch'); return; }
    const details = await this.provider.movieDetails(search.id);
    const meta = this._movieMeta(item, details || search, item.meta && item.meta.locked);
    await this._downloadArt(item.id, (details || search).poster_path, (details || search).backdrop_path, meta);
    this.library.setMeta(item.id, meta);
  }

  async _enrichEpisodeGroup(group) {
    const sample = group[0];
    const season = sample.season;
    // Stage-specific query so each named season matches its own AniList entry
    // (e.g. "Initial D 1st Stage"); classic shows keep querying by show name.
    const q = sample.seasonName ? (sample.show + ' ' + sample.seasonName) : (sample.show || sample.title);
    const search = await this.provider.searchTv(q);
    if (!search || !search.id) {
      for (const item of group) this._setStatus(item, 'nomatch');
      return;
    }
    const seriesId = search.id;
    const details = await this.provider.tvDetails(seriesId);
    const seasonData = season != null ? await this.provider.tvSeason(seriesId, season) : null;

    const posterPath = (seasonData && seasonData.poster_path) ||
      (details && details.poster_path) || search.poster_path || null;
    const backdropPath = (details && details.backdrop_path) || search.backdrop_path || null;

    // Fetch shared series artwork once, into the first episode's slot; the rest
    // reuse the same TMDB paths via saveArtwork into their own files.
    for (const item of group) {
      if (this._stopped) break;
      try {
        const meta = this._episodeMeta(item, details || search, seriesId, seasonData);
        await this._downloadArt(item.id, posterPath, backdropPath, meta);
        this.library.setMeta(item.id, meta);
      } catch {
        this._setStatus(item, 'error');
      }
    }
  }

  /* ---------------- meta builders ---------------- */

  /** Rating/metadata source label, taken from the active provider ('tmdb'|'mal'). */
  _source() {
    return (this.provider && this.provider.source) || 'tmdb';
  }

  _movieMeta(item, src, locked) {
    const ext = src.external_ids || {};
    return {
      source: this._source(),
      status: 'ok',
      tmdbId: src.id,
      imdbId: ext.imdb_id || null,
      title: src.title || src.name || item.title,
      year: this._yearFrom(src.release_date) || item.year || null,
      overview: src.overview || '',
      genres: this._genreNames(src.genres),
      tmdbRating: this._rating(src.vote_average),
      runtime: Number.isFinite(Number(src.runtime)) ? Number(src.runtime) : null,
      seriesTmdbId: null,
      episodeTitle: null,
      poster: false,
      backdrop: false,
      fetchedAt: new Date().toISOString(),
      locked: !!locked
    };
  }

  _episodeMeta(item, details, seriesId, seasonData) {
    const ext = details.external_ids || {};
    const epData = (seasonData && Array.isArray(seasonData.episodes))
      ? seasonData.episodes.find((e) => Number(e.episode_number) === Number(item.episode))
      : null;
    return {
      source: this._source(),
      status: 'ok',
      tmdbId: (epData && epData.id) || seriesId,
      imdbId: ext.imdb_id || null,
      title: details.name || details.original_name || item.show || item.title,
      year: this._yearFrom(details.first_air_date) || item.year || null,
      overview: (epData && epData.overview) || details.overview || '',
      genres: this._genreNames(details.genres),
      tmdbRating: (epData && this._rating(epData.vote_average)) || this._rating(details.vote_average),
      runtime: this._episodeRuntime(epData, details),
      seriesTmdbId: seriesId,
      episodeTitle: (epData && epData.name) || null,
      poster: false,
      backdrop: false,
      fetchedAt: new Date().toISOString(),
      locked: !!(item.meta && item.meta.locked)
    };
  }

  /** Minimal meta for a nomatch/error/refresh-failure (preserves prior fields). */
  _setStatus(item, status) {
    const prev = item.meta || {};
    this.library.setMeta(item.id, {
      source: this._source(),
      status,
      tmdbId: prev.tmdbId || null,
      imdbId: prev.imdbId || null,
      title: prev.title || item.title || '',
      year: prev.year != null ? prev.year : (item.year || null),
      overview: prev.overview || '',
      genres: Array.isArray(prev.genres) ? prev.genres : [],
      tmdbRating: prev.tmdbRating != null ? prev.tmdbRating : null,
      runtime: prev.runtime != null ? prev.runtime : null,
      seriesTmdbId: prev.seriesTmdbId || null,
      episodeTitle: prev.episodeTitle || null,
      poster: !!prev.poster,
      backdrop: !!prev.backdrop,
      fetchedAt: new Date().toISOString(),
      locked: !!prev.locked
    });
  }

  /* ---------------- artwork ---------------- */

  async _downloadArt(id, posterPath, backdropPath, meta) {
    if (posterPath) {
      const buf = await this.provider.imageBuffer(posterPath, this._posterSize());
      if (buf) {
        try {
          await thumbnails.saveArtwork(buf, thumbnails.posterFilePath(this.dataDir, id));
          meta.poster = true;
        } catch { /* keep going without poster */ }
      }
    }
    if (backdropPath) {
      const buf = await this.provider.imageBuffer(backdropPath, this._backdropSize());
      if (buf) {
        try {
          await thumbnails.saveArtwork(buf, thumbnails.backdropFilePath(this.dataDir, id));
          meta.backdrop = true;
        } catch { /* keep going without backdrop */ }
      }
    }
  }

  /* ---------------- manual matching (API-driven) ---------------- */

  async matches(id, q) {
    if (!this.isEnabled()) return [];
    const item = this.library.getItem(id);
    if (!item) return [];
    if (!this._categories().includes(item.category)) return []; // privacy gate: never query home/other
    const isEp = this._isEpisode(item);
    const type = isEp ? 'tv' : 'movie';
    const query = (q && String(q).trim()) || (isEp ? (item.show || item.title) : item.title) || '';
    if (!query) return [];
    const results = await this.provider.searchAll(type, query, item.year || null);
    return results.slice(0, 8).map((r) => ({
      tmdbId: r.id,
      type,
      title: r.title || r.name || '',
      year: this._yearFrom(r.release_date || r.first_air_date),
      posterUrl: r.poster_path ? this.provider.posterUrl(r.poster_path, this._posterSize()) : null,
      overview: r.overview || ''
    }));
  }

  async setMatch(id, { tmdbId, type, lock = true } = {}) {
    if (!this.isEnabled()) return null;
    const item = this.library.getItem(id);
    if (!item || !tmdbId) return null;
    if (!this._categories().includes(item.category)) return null; // privacy gate: never query home/other
    const t = type || (this._isEpisode(item) ? 'tv' : 'movie');

    let meta;
    let posterPath;
    let backdropPath;
    if (t === 'tv') {
      const details = await this.provider.tvDetails(tmdbId);
      if (!details) return null;
      const seasonData = item.season != null ? await this.provider.tvSeason(tmdbId, item.season) : null;
      meta = this._episodeMeta(item, details, tmdbId, seasonData);
      posterPath = (seasonData && seasonData.poster_path) || details.poster_path || null;
      backdropPath = details.backdrop_path || null;
    } else {
      const details = await this.provider.movieDetails(tmdbId);
      if (!details) return null;
      meta = this._movieMeta(item, details, lock);
      posterPath = details.poster_path || null;
      backdropPath = details.backdrop_path || null;
    }
    meta.locked = !!lock;
    await this._downloadArt(id, posterPath, backdropPath, meta);
    this.library.setMeta(id, meta);
    await this.library.save();
    if (this.state) await this.state.set({ lastRun: new Date().toISOString() });
    return meta;
  }

  async clearMatch(id) {
    this.library.removeMeta(id);
    await this._unlink(thumbnails.posterFilePath(this.dataDir, id));
    await this._unlink(thumbnails.backdropFilePath(this.dataDir, id));
    await this.library.save();
    return true;
  }

  async _unlink(p) {
    try { await fsp.unlink(p); } catch { /* not there */ }
  }

  /* ---------------- lifecycle / pacing ---------------- */

  async _waitForIdle() {
    while (!this._stopped) {
      const active = (this.streaming && typeof this.streaming.getActiveTranscodes === 'function')
        ? this.streaming.getActiveTranscodes() : 0;
      if (active > 0) await sleep(PAUSE_POLL_MS);
      else return;
    }
  }

  stop() {
    this._stopped = true;
    if (this._debounce) { clearTimeout(this._debounce); this._debounce = null; }
    if (this.provider && typeof this.provider.abort === 'function') {
      try { this.provider.abort(); } catch { /* nothing in flight */ }
    }
  }

  /* ---------------- small helpers ---------------- */

  _yearFrom(dateStr) {
    if (!dateStr) return null;
    const y = parseInt(String(dateStr).slice(0, 4), 10);
    return Number.isInteger(y) ? y : null;
  }

  _genreNames(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.map((g) => (g && g.name) ? g.name : null).filter(Boolean);
  }

  _rating(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : null;
  }

  _episodeRuntime(epData, details) {
    if (epData && Number.isFinite(Number(epData.runtime))) return Number(epData.runtime);
    if (details && Array.isArray(details.episode_run_time) && details.episode_run_time.length) {
      const n = Number(details.episode_run_time[0]);
      if (Number.isFinite(n)) return n;
    }
    return null;
  }
}

module.exports = { Enricher };
