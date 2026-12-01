import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { ROOT, DATA, Items, Outfits, Settings } from './db.js';
import { cfg, engines } from './config.js';
import { scrapeProduct, saveImage } from './scrape.js';
import { autoTag } from './tagging.js';
import { suggest, evaluate, currentSeason } from './matcher.js';
import { tryOn, hasMe, mePath } from './tryon.js';
const facePath = () => path.join(DATA, 'me', 'face.jpg');
import { log, tail, LOG_FILE } from './log.js';
import { cutoutFor, stickerFor, clearCutout, faceStickerFor, saveFaceRect, clearFace, precut } from './cutout.js';

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
app.use(express.json({ limit: '2mb' }));
app.use('/images', express.static(path.join(DATA, 'images'), { maxAge: '7d' }));
app.use('/tryon', express.static(path.join(DATA, 'tryon')));
app.use(express.static(path.join(ROOT, 'public')));

const isHttp = (u) => /^https?:\/\/\S+$/i.test(String(u || '').trim());
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { log('error', `${req.method} ${req.path} failed`, e.stack || e.message); res.status(400).json({ error: e.message }); });
const ENGINES = { brain: ['rules', 'claude-cli', 'gemini-cli', 'claude', 'gemini', 'ollama'], tryon: ['mock', 'gemini-cli', 'gemini', 'ollama'] };
const pickEngine = (kind, v) => (ENGINES[kind].includes(v) ? v : engines()[kind]);

app.get('/api/status', (req, res) => res.json({
  engines: engines(), options: ENGINES, season: currentSeason(), hasMe: hasMe(), hasFace: fs.existsSync(facePath()),
  keys: { gemini: !!cfg.geminiKey(), anthropic: !!cfg.anthropicKey(), ollamaImageModel: cfg.ollamaImageModel(), ollamaVisionModel: cfg.ollamaVisionModel() },
}));
app.put('/api/settings', wrap((req, res) => {
  const { brain, tryon, ollama_vision_model, ollama_image_model } = req.body;
  if (ENGINES.brain.includes(brain)) Settings.set('brain', brain);
  if (ENGINES.tryon.includes(tryon)) Settings.set('tryon', tryon);
  if (typeof ollama_vision_model === 'string') Settings.set('ollama_vision_model', ollama_vision_model.trim());
  if (typeof ollama_image_model === 'string') Settings.set('ollama_image_model', ollama_image_model.trim());
  res.json({ ok: true });
}));

// ---- items
app.get('/api/items', (req, res) => res.json(Items.all()));

app.post('/api/items/import', wrap(async (req, res) => {
  const { url, owned = true, pageUrl } = req.body;
  const brain = pickEngine('brain', req.body.engine);
  const s = await scrapeProduct(String(url || '').trim());
  const image = await saveImage(s.imageBuf);
  const { tags, note } = await autoTag(brain, { title: s.title, image });
  const isImageLink = s.imageUrl === url; // a bare image URL is not a shop link
  const item = Items.insert({ url: isHttp(pageUrl) ? pageUrl : isImageLink ? null : url, title: s.title, brand: s.brand, price: s.price, image, owned, ...tags });
  precut(item); // cut it out in the background, so the board is ready when you pick it
  res.json({ item, note });
}));

app.post('/api/items/upload', upload.single('image'), wrap(async (req, res) => {
  if (!req.file) throw new Error('No image uploaded');
  const brain = pickEngine('brain', req.body.engine);
  const image = await saveImage(req.file.buffer);
  const title = req.body.title || '';
  const { tags, note } = await autoTag(brain, { title, image });
  const item = Items.insert({ url: isHttp(req.body.url) ? req.body.url : null, title, image, owned: req.body.owned !== 'false', ...tags });
  precut(item);
  res.json({ item, note });
}));

app.patch('/api/items/:id', wrap((req, res) => {
  if ('url' in req.body && req.body.url && !isHttp(req.body.url)) throw new Error('The shop link must start with http:// or https://');
  const allowed = ['url', 'title', 'brand', 'price', 'category', 'colors', 'style', 'formality', 'seasons', 'pattern', 'material', 'owned'];
  const patch = Object.fromEntries(Object.entries(req.body).filter(([k]) => allowed.includes(k)));
  const before = Items.get(Number(req.params.id));
  const item = Items.update(Number(req.params.id), patch);
  if (before && item && before.category !== item.category) { clearCutout(item.image); precut(item); } // the cut depends on the kind of garment
  if (!item) throw new Error('Not found');
  res.json(item);
}));
// Attach a shop link to an item and, best effort, fill in its name, brand and price from the page.
app.post('/api/items/:id/link', wrap(async (req, res) => {
  const id = Number(req.params.id), it = Items.get(id); if (!it) throw new Error('Not found');
  const url = String(req.body.url || '').trim();
  if (!isHttp(url)) throw new Error('The shop link must start with http:// or https://');
  let patch = { url }, note = '';
  try {
    const s = await scrapeProduct(url, { image: false });
    patch = { url, title: it.title || s.title, brand: it.brand || s.brand, price: it.price || s.price }; // never overwrite what you typed
    note = s.price ? `Price: ${s.price}` : '';
  } catch (e) { note = `Link saved, but the shop page could not be read (${e.message}).`; }
  res.json({ item: Items.update(id, patch), note });
}));
app.post('/api/items/:id/retag', wrap(async (req, res) => {
  const it = Items.get(Number(req.params.id)); if (!it) throw new Error('Not found');
  const { tags, note } = await autoTag(pickEngine('brain', req.body?.engine), it);
  res.json({ item: Items.update(it.id, tags), note });
}));
app.delete('/api/items/:id', wrap((req, res) => { const it = Items.get(Number(req.params.id)); if (it?.image) clearCutout(it.image); Items.remove(Number(req.params.id)); res.json({ ok: true }); }));

// ---- me
app.get('/api/me', (req, res) => (hasMe() ? res.sendFile(mePath()) : res.status(404).end()));
app.post('/api/me', upload.single('photo'), wrap(async (req, res) => {
  if (!req.file) throw new Error('No photo uploaded');
  fs.writeFileSync(mePath(), await sharp(req.file.buffer).rotate().resize(1536, 1536, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer());
  fs.rmSync(facePath(), { force: true }); clearFace(); // the face crop belonged to the old photo
  res.json({ ok: true });
}));
// Face crop for the quick preview: x, y, size are fractions of the photo (square, size relative to width).
app.get('/api/me/face', wrap(async (req, res) => {
  if (!fs.existsSync(facePath())) return res.status(404).end();
  // ?style=sticker: your head cut out of the photo (AI), with a paper border, for the cork board
  const file = req.query.style === 'sticker' ? (await faceStickerFor()) || facePath() : facePath();
  res.set('cache-control', 'private, max-age=3600').sendFile(file);
}));
app.post('/api/me/face', wrap(async (req, res) => {
  if (!hasMe()) throw new Error('Add your photo first');
  const { width: W, height: H } = await sharp(mePath()).metadata();
  const side = Math.round(Math.min(W, H, Math.max(16, Number(req.body.size) * W)));
  const left = Math.round(Math.min(W - side, Math.max(0, Number(req.body.x) * W)));
  const top = Math.round(Math.min(H - side, Math.max(0, Number(req.body.y) * H)));
  if (![side, left, top].every(Number.isFinite)) throw new Error('Bad face area');
  fs.writeFileSync(facePath(), await sharp(mePath()).extract({ left, top, width: side, height: side }).resize(320, 320).jpeg({ quality: 90 }).toBuffer());
  saveFaceRect({ left, top, side });
  faceStickerFor().catch((e) => log('warn', 'Face cut-out failed', e.message)); // start cutting now, in the background
  res.json({ ok: true });
}));
app.delete('/api/me/face', (req, res) => { fs.rmSync(facePath(), { force: true }); clearFace(); res.json({ ok: true }); });

// ---- quick preview: garment with its plain backdrop removed (falls back to the original photo)
// ?style=sticker gives the magazine-style version (white paper border) used by the Quick preview.
app.get('/api/cutout/:id', wrap(async (req, res) => {
  const it = Items.get(Number(req.params.id));
  if (!it?.image) return res.status(404).end();
  const file = req.query.style === 'sticker' ? await stickerFor(it) : await cutoutFor(it);
  res.set('cache-control', 'private, max-age=3600');
  res.sendFile(file || path.join(DATA, 'images', it.image));
}));
// Redo an item's cut-out (e.g. after changing its category).
app.delete('/api/cutout/:id', wrap((req, res) => { const it = Items.get(Number(req.params.id)); if (it?.image) { clearCutout(it.image); precut(it); } res.json({ ok: true }); }));

// ---- stylist
app.post('/api/suggest', wrap(async (req, res) => {
  const { pinnedIds = [], season, occasion, count } = req.body;
  res.json(await suggest({ engine: pickEngine('brain', req.body.engine), pinnedIds: pinnedIds.map(Number), season: season || currentSeason(), occasion, count: Math.min(Number(count) || 6, 12) }));
}));
app.post('/api/evaluate', wrap(async (req, res) => {
  res.json(await evaluate({ engine: pickEngine('brain', req.body.engine), itemId: Number(req.body.itemId), season: req.body.season || currentSeason() }));
}));
app.post('/api/tryon', wrap(async (req, res) => {
  res.json(await tryOn({ itemIds: (req.body.itemIds || []).map(Number), engine: pickEngine('tryon', req.body.engine) }));
}));

// ---- saved outfits
app.get('/api/outfits', (req, res) => res.json(Outfits.all()));
app.post('/api/outfits', wrap((req, res) => res.json({ id: Outfits.add(req.body.name || 'My outfit', (req.body.itemIds || []).map(Number)) })));
app.delete('/api/outfits/:id', wrap((req, res) => { Outfits.remove(Number(req.params.id)); res.json({ ok: true }); }));

app.get('/api/logs', (req, res) => res.type('text/plain').send(tail(Math.min(2000, Number(req.query.n) || 400))));

app.listen(cfg.port, '127.0.0.1', () => {
  console.log(`Wardrobe running at http://localhost:${cfg.port}`); log('info', 'App started', `log file: ${LOG_FILE}`);
  // Pre-cut every item that has no cut-out yet (already-cut ones return at once), plus your face.
  const t0 = Date.now(), all = Items.all();
  precut(all).then(() => faceStickerFor().catch(() => null)).then(() => log('info', `Cut-outs ready for ${all.length} items`, `${((Date.now() - t0) / 1000).toFixed(1)}s`));
});
