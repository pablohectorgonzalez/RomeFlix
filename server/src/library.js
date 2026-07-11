'use strict';

// In-memory library index persisted as JSON on disk with atomic writes
// (write to a temp file, then rename over the target).

const fs = require('fs');
const fsp = fs.promises;

async function writeJsonAtomic(filePath, data) {
  const tmpPath = `${filePath}.tmp`;
  const json = JSON.stringify(data, null, 2);
  await fsp.writeFile(tmpPath, json, 'utf8');
  await fsp.rename(tmpPath, filePath);
}

function readJsonSafe(filePath, fallback, label) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (parsed === null || typeof parsed !== 'object') throw new Error('contenido inválido');
    return parsed;
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.warn(`[${label}] Archivo ${filePath} ilegible o corrupto (${err.message}); se empieza de cero`);
    }
    return fallback;
  }
}

class Library {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = { version: 1, updatedAt: new Date().toISOString(), items: {} };
    this._saveChain = Promise.resolve();
  }

  load() {
    const parsed = readJsonSafe(this.filePath, null, 'library');
    if (parsed && parsed.items && typeof parsed.items === 'object' && !Array.isArray(parsed.items)) {
      this.data = {
        version: 1,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        items: parsed.items
      };
    } else if (parsed) {
      console.warn(`[library] Estructura inesperada en ${this.filePath}; se empieza con biblioteca vacía`);
    }
  }

  save() {
    this.data.updatedAt = new Date().toISOString();
    // Snapshot serialization now; serialize writes to avoid interleaving.
    const snapshot = JSON.stringify(this.data, null, 2);
    this._saveChain = this._saveChain
      .then(async () => {
        const tmpPath = `${this.filePath}.tmp`;
        await fsp.writeFile(tmpPath, snapshot, 'utf8');
        await fsp.rename(tmpPath, this.filePath);
      })
      .catch((err) => {
        console.warn(`[library] No se pudo guardar ${this.filePath}: ${err.message}`);
      });
    return this._saveChain;
  }

  getItem(id) {
    return Object.prototype.hasOwnProperty.call(this.data.items, id) ? this.data.items[id] : null;
  }

  allItems() {
    return Object.values(this.data.items);
  }

  onlineItems() {
    return this.allItems().filter((item) => !item.offline);
  }

  replaceItems(items) {
    this.data.items = items;
    return this.save();
  }
}

module.exports = { Library, writeJsonAtomic, readJsonSafe };
