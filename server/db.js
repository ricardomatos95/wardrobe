import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = path.join(ROOT, 'data');
for (const d of ['images', 'me', 'tryon']) fs.mkdirSync(path.join(DATA, d), { recursive: true });

export const db = new Database(path.join(DATA, 'wardrobe.db'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT, title TEXT, brand TEXT, price TEXT,
  category TEXT DEFAULT 'other',
  colors TEXT DEFAULT '[]',
  style TEXT DEFAULT 'casual',
  formality INTEGER DEFAULT 2,
  seasons TEXT DEFAULT '["spring","summer","autumn","winter"]',
  pattern TEXT DEFAULT 'solid',
  image TEXT,
  owned INTEGER DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS outfits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT, item_ids TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`);

// Add columns introduced after the first version (existing wardrobes keep their data).
const cols = db.prepare('PRAGMA table_info(items)').all().map((c) => c.name);
if (!cols.includes('material')) db.exec("ALTER TABLE items ADD COLUMN material TEXT DEFAULT ''");

const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
export const rowToItem = (r) => r && ({
  ...r, colors: parse(r.colors, []), seasons: parse(r.seasons, []), owned: !!r.owned,
  imageUrl: r.image ? `/images/${r.image}` : null,
});

export const Items = {
  all: () => db.prepare('SELECT * FROM items ORDER BY id DESC').all().map(rowToItem),
  get: (id) => rowToItem(db.prepare('SELECT * FROM items WHERE id=?').get(id)),
  many: (ids) => ids.map((i) => Items.get(i)).filter(Boolean),
  insert: (it) => {
    const r = db.prepare(`INSERT INTO items (url,title,brand,price,category,colors,style,formality,seasons,pattern,material,image,owned)
      VALUES (@url,@title,@brand,@price,@category,@colors,@style,@formality,@seasons,@pattern,@material,@image,@owned)`).run({
      url: it.url ?? null, title: it.title ?? '', brand: it.brand ?? '', price: it.price ?? '',
      category: it.category ?? 'other', colors: JSON.stringify(it.colors ?? []), style: it.style ?? 'casual',
      formality: it.formality ?? 2, seasons: JSON.stringify(it.seasons ?? ['spring', 'summer', 'autumn', 'winter']),
      pattern: it.pattern ?? 'solid', material: it.material ?? '', image: it.image ?? null, owned: it.owned === false ? 0 : 1,
    });
    return Items.get(r.lastInsertRowid);
  },
  update: (id, patch) => {
    const cur = Items.get(id); if (!cur) return null;
    const m = { ...cur, ...patch };
    db.prepare(`UPDATE items SET url=?,title=?,brand=?,price=?,category=?,colors=?,style=?,formality=?,seasons=?,pattern=?,material=?,owned=? WHERE id=?`)
      .run(m.url || null, m.title, m.brand, m.price, m.category, JSON.stringify(m.colors), m.style, m.formality, JSON.stringify(m.seasons), m.pattern, String(m.material || '').trim().toLowerCase(), m.owned ? 1 : 0, id);
    return Items.get(id);
  },
  remove: (id) => {
    const it = Items.get(id);
    if (it?.image) fs.rmSync(path.join(DATA, 'images', it.image), { force: true });
    db.prepare('DELETE FROM items WHERE id=?').run(id);
  },
};

export const Outfits = {
  all: () => db.prepare('SELECT * FROM outfits ORDER BY id DESC').all().map((o) => ({ ...o, item_ids: parse(o.item_ids, []) })),
  add: (name, ids) => db.prepare('INSERT INTO outfits (name,item_ids) VALUES (?,?)').run(name, JSON.stringify(ids)).lastInsertRowid,
  remove: (id) => db.prepare('DELETE FROM outfits WHERE id=?').run(id),
};

export const Settings = {
  all: () => Object.fromEntries(db.prepare('SELECT * FROM settings').all().map((r) => [r.key, r.value])),
  set: (k, v) => db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v)),
};
