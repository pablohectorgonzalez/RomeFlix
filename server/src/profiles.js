'use strict';

// User profiles and playback progress, persisted in dataDir as
// profiles.json and progress.json (atomic writes).

const path = require('path');
const crypto = require('crypto');
const { writeJsonAtomic, readJsonSafe } = require('./library');

const MAX_PROFILES = 8;
const WATCHED_THRESHOLD = 0.92;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

class ProfileStore {
  constructor(dataDir) {
    this.profilesPath = path.join(dataDir, 'profiles.json');
    this.progressPath = path.join(dataDir, 'progress.json');
    this.profiles = [];
    this.progress = {}; // { profileId: { itemId: { position, duration, updatedAt } } }
    this._saveChain = Promise.resolve();
  }

  load() {
    const profilesData = readJsonSafe(this.profilesPath, { profiles: [] }, 'profiles');
    this.profiles = Array.isArray(profilesData.profiles)
      ? profilesData.profiles.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
      : [];
    const progressData = readJsonSafe(this.progressPath, {}, 'progress');
    this.progress = progressData && typeof progressData === 'object' && !Array.isArray(progressData) ? progressData : {};
  }

  _save(filePath, data) {
    this._saveChain = this._saveChain
      .then(() => writeJsonAtomic(filePath, data))
      .catch((err) => console.warn(`[profiles] No se pudo guardar ${filePath}: ${err.message}`));
    return this._saveChain;
  }

  list() {
    return this.profiles;
  }

  get(id) {
    return this.profiles.find((p) => p.id === id) || null;
  }

  create(name, avatar) {
    const cleanName = typeof name === 'string' ? name.trim() : '';
    if (!cleanName) throw new HttpError(400, 'El nombre del perfil es obligatorio');
    if (cleanName.length > 40) throw new HttpError(400, 'El nombre del perfil es demasiado largo (máx. 40 caracteres)');
    if (this.profiles.length >= MAX_PROFILES) throw new HttpError(400, `Máximo ${MAX_PROFILES} perfiles`);
    let cleanAvatar = typeof avatar === 'string' ? avatar.trim() : '';
    if (!cleanAvatar) cleanAvatar = '🙂';
    if (Array.from(cleanAvatar).length > 4) throw new HttpError(400, 'El avatar debe ser un emoji');
    const profile = {
      id: crypto.randomBytes(6).toString('hex'),
      name: cleanName,
      avatar: cleanAvatar,
      createdAt: new Date().toISOString()
    };
    this.profiles.push(profile);
    this._save(this.profilesPath, { profiles: this.profiles });
    return profile;
  }

  remove(id) {
    const index = this.profiles.findIndex((p) => p.id === id);
    if (index === -1) return false;
    this.profiles.splice(index, 1);
    this._save(this.profilesPath, { profiles: this.profiles });
    if (this.progress[id]) {
      delete this.progress[id];
      this._save(this.progressPath, this.progress);
    }
    return true;
  }

  getProgress(profileId) {
    const map = this.progress[profileId];
    return map && typeof map === 'object' ? map : {};
  }

  setProgress(profileId, itemId, position, duration) {
    if (!this.get(profileId)) throw new HttpError(404, 'Perfil no encontrado');
    if (!Number.isFinite(position) || position < 0 || !Number.isFinite(duration) || duration <= 0) {
      throw new HttpError(400, 'Posición o duración inválidas');
    }
    if (!this.progress[profileId]) this.progress[profileId] = {};
    if (position / duration >= WATCHED_THRESHOLD) {
      // Watched: drop the entry so it leaves the "continue watching" row.
      delete this.progress[profileId][itemId];
    } else {
      this.progress[profileId][itemId] = {
        position: Math.round(position * 10) / 10,
        duration: Math.round(duration * 10) / 10,
        updatedAt: new Date().toISOString()
      };
    }
    this._save(this.progressPath, this.progress);
  }

  removeItemEverywhere(itemId) {
    let changed = false;
    for (const map of Object.values(this.progress)) {
      if (map && map[itemId]) {
        delete map[itemId];
        changed = true;
      }
    }
    if (changed) this._save(this.progressPath, this.progress);
  }
}

module.exports = { ProfileStore, HttpError, MAX_PROFILES, WATCHED_THRESHOLD };
