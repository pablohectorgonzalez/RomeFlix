'use strict';

// Read-only view of the HomeFlix library.json. Share is a local, trusted
// companion, so it reads the library directly to obtain absolute file paths for
// seeding. Only items present in this library may ever be seeded — arbitrary
// client paths are never accepted.

const fs = require('fs');

const ITEM_ID = /^[a-f0-9]{12}$/;

class MeshLibrary {
  constructor(filePath) {
    this.filePath = filePath;
    this._items = {};
    this._mtimeMs = 0;
  }

  // Reload from disk if the file changed since last read. Returns true if data
  // is available (file exists and parsed), false otherwise.
  reload() {
    let stat;
    try {
      stat = fs.statSync(this.filePath);
    } catch {
      this._items = {};
      this._mtimeMs = 0;
      return false;
    }
    if (stat.mtimeMs === this._mtimeMs && Object.keys(this._items).length >= 0 && this._mtimeMs !== 0) {
      return true;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (parsed && parsed.items && typeof parsed.items === 'object' && !Array.isArray(parsed.items)) {
        this._items = parsed.items;
        this._mtimeMs = stat.mtimeMs;
        return true;
      }
      this._items = {};
      this._mtimeMs = stat.mtimeMs;
      return true;
    } catch (err) {
      // Corrupt or partially-written file: keep whatever we had.
      return Object.keys(this._items).length > 0;
    }
  }

  // Return a library item by id, or null. Validates the id shape and that the
  // item carries a usable absolute path.
  getItem(id) {
    if (typeof id !== 'string' || !ITEM_ID.test(id)) return null;
    this.reload();
    const item = Object.prototype.hasOwnProperty.call(this._items, id) ? this._items[id] : null;
    if (!item || typeof item !== 'object') return null;
    return item;
  }

  // Return the absolute path of an item only if it exists in the library and on
  // disk. Guards against seeding anything that is not a real library file.
  resolvePath(id) {
    const item = this.getItem(id);
    if (!item) return null;
    const p = item.path;
    if (typeof p !== 'string' || !p.startsWith('/')) return null;
    try {
      const st = fs.statSync(p);
      if (!st.isFile()) return null;
    } catch {
      return null;
    }
    return p;
  }

  allItems() {
    this.reload();
    return Object.entries(this._items)
      .filter(([, v]) => v && typeof v === 'object' && !v.offline)
      .map(([id, v]) => Object.assign({ id }, v));
  }

  itemsByCategory(category) {
    if (category === 'all') return this.allItems();
    return this.allItems().filter((it) => it.category === category);
  }
}

module.exports = { MeshLibrary, ITEM_ID };
