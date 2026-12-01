// Background removal for product photos on a plain backdrop (white, grey, beige studio shots).
// Flood-fills from the image border through pixels close to the backdrop colour, so the garment stays even if
// it contains the same colour inside. Photos without a plain backdrop are left as they are (returns null).
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { DATA } from './db.js';
import { log } from './log.js';

const DIR = path.join(DATA, 'cutouts');
fs.mkdirSync(DIR, { recursive: true });
const MAX = 800;          // working size; plenty for a preview board
const PLAIN_TOL = 24;     // how close border pixels must be to count the backdrop as "plain"
const SOFT = 14;          // extra distance faded out for smoother edges

const dist = (d, i, c) => Math.hypot(d[i] - c[0], d[i + 1] - c[1], d[i + 2] - c[2]);

export async function removeBackground(input) {
  const { data, info } = await sharp(input).rotate().resize(MAX, MAX, { fit: 'inside', withoutEnlargement: true })
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info, N = W * H;

  // Backdrop colour = median of the border pixels; it must cover most of the border to count as "plain".
  const border = [];
  for (let x = 0; x < W; x++) border.push(x, (H - 1) * W + x);
  for (let y = 1; y < H - 1; y++) border.push(y * W, y * W + W - 1);
  const med = (k) => { const v = border.map((p) => data[p * 3 + k]).sort((a, b) => a - b); return v[v.length >> 1]; };
  const bg = [med(0), med(1), med(2)];
  const bd = border.map((p) => dist(data, p * 3, bg));
  const plain = bd.filter((d) => d < PLAIN_TOL).length / border.length;
  if (plain < 0.7) return { buf: null, reason: `backdrop not plain (${Math.round(plain * 100)}% of the border matches)` };
  // Tolerance follows the backdrop's own noise, so light garments on light backdrops survive (cream on grey).
  const near = bd.filter((d) => d < PLAIN_TOL);
  const mean = near.reduce((a, b) => a + b, 0) / near.length;
  const sd = Math.sqrt(near.reduce((a, b) => a + (b - mean) ** 2, 0) / near.length);
  const TOL = Math.min(26, Math.max(9, mean + 3 * sd + 5));

  // Flood fill from the border.
  const isBg = new Uint8Array(N), queue = new Int32Array(N);
  let head = 0, tail = 0;
  for (const p of border) if (!isBg[p] && dist(data, p * 3, bg) < TOL) { isBg[p] = 1; queue[tail++] = p; }
  while (head < tail) {
    const p = queue[head++], x = p % W, y = (p / W) | 0;
    for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) {
      if (q >= 0 && !isBg[q] && dist(data, q * 3, bg) < TOL) { isBg[q] = 1; queue[tail++] = q; }
    }
  }
  const removed = tail / N;
  if (removed > 0.95) return { buf: null, reason: 'garment too close to the backdrop colour' };
  if (removed < 0.05) return { buf: null, reason: 'almost no backdrop found' };

  // Alpha: backdrop transparent; pixels next to the backdrop fade by colour distance for softer edges.
  const alpha = Buffer.alloc(N, 255);
  for (let p = 0; p < N; p++) {
    if (isBg[p]) { alpha[p] = 0; continue; }
    const x = p % W, y = (p / W) | 0;
    const edge = (x > 0 && isBg[p - 1]) || (x < W - 1 && isBg[p + 1]) || (y > 0 && isBg[p - W]) || (y < H - 1 && isBg[p + W]);
    if (edge) { const d = dist(data, p * 3, bg); alpha[p] = d < TOL + SOFT ? Math.round(255 * (d - TOL) / SOFT) : 255; }
  }
  const smooth = await sharp(alpha, { raw: { width: W, height: H, channels: 1 } }).blur(0.6).extractChannel(0).raw().toBuffer(); // blur returns 3 channels otherwise
  // Crop to the garment (bounding box of visible pixels) plus a small margin.
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let p = 0; p < N; p++) if (smooth[p] > 16) { const x = p % W, y = (p / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return { buf: null, reason: 'nothing left after removing the backdrop' };
  const m = 4; x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
  // Two steps on purpose: sharp runs extract() before joinChannel() within one pipeline.
  const rgba = await sharp(data, { raw: { width: W, height: H, channels: 3 } })
    .joinChannel(smooth, { raw: { width: W, height: H, channels: 1 } }).raw().toBuffer();
  const buf = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } })
    .extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }).png().toBuffer();
  return { buf, reason: null, removed, tol: Math.round(TOL) };
}

// Cached per item image. "v2" = AI cut-outs (older simple cut-outs are ignored and redone).
//   data/cutouts/<image>.v2.png     garment without background
//   data/cutouts/<image>.v2.none    could not be cut out (reason inside)
//   data/cutouts/<image>.v2.sticker.png   magazine-style version for the Quick preview
const V = 'v2';
const useAI = () => !/^simple$/i.test(process.env.CUTOUT_ENGINE || '');
const files = (image) => { const b = path.join(DIR, `${path.parse(image).name}.${V}`); return { png: `${b}.png`, none: `${b}.none`, sticker: `${b}.sticker.png` }; };

export async function cutoutFor(item) {
  const { png, none } = files(item.image);
  if (fs.existsSync(png)) return png;
  if (fs.existsSync(none)) return null;
  const src = path.join(DATA, 'images', item.image);
  if (!fs.existsSync(src)) return null;
  let buf = null, reason = '';
  if (useAI()) {
    try { const { aiCutout } = await import('./segment.js'); buf = await aiCutout(src, item); }
    catch (e) {
      reason = `AI cut-out failed: ${e.message}`;
      log('warn', `AI cut-out failed for ${item.category} #${item.id}, trying the simple method`,
        /Cannot find (package|module)/.test(e.message) ? 'The AI library is not installed: run "npm install" in the wardrobe folder and restart.' : e.message);
    }
  }
  if (!buf) {
    try { const r = await removeBackground(src); buf = r.buf; if (!buf) reason += `${reason ? '; ' : ''}simple method: ${r.reason}`; }
    catch (e) { reason += `; simple method failed: ${e.message}`; }
  }
  if (!buf) { fs.writeFileSync(none, reason); log('info', `No cut-out for ${item.category} #${item.id}`, reason); return null; }
  fs.writeFileSync(png, buf);
  return png;
}

// Forget a cached cut-out (e.g. after the item's image or category changed, or to retry).
export function clearCutout(image) { for (const f of Object.values(files(image))) fs.rmSync(f, { force: true }); }

// ---- Magazine cut-out: an uneven white paper border, as if cut out with scissors.
function noiseField(W, H, cell, seed) {
  // Smooth random field 0..1 (value noise), so the paper edge wobbles gently instead of being a perfect offset.
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const gw = Math.ceil(W / cell) + 2, gh = Math.ceil(H / cell) + 2, g = new Float32Array(gw * gh).map(rnd);
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const gx = x / cell, gy = y / cell, ix = gx | 0, iy = gy | 0, fx = gx - ix, fy = gy - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = g[iy * gw + ix], b = g[iy * gw + ix + 1], c = g[(iy + 1) * gw + ix], d = g[(iy + 1) * gw + ix + 1];
    out[y * W + x] = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  return out;
}

async function sticker(input, seed) {
  const meta = await sharp(input).metadata();
  const pad = Math.max(10, Math.round(0.05 * Math.max(meta.width, meta.height)));
  const ext = await sharp(input).ensureAlpha().extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } }).raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = ext.info, N = W * H, px = ext.data;
  const a = Buffer.alloc(N); for (let p = 0; p < N; p++) a[p] = px[p * 4 + 3];
  const spread = await sharp(a, { raw: { width: W, height: H, channels: 1 } }).blur(pad * 0.42).extractChannel(0).raw().toBuffer();
  const wob = noiseField(W, H, Math.max(12, pad * 2.2), seed);
  const paper = Buffer.alloc(N);
  // Edge sits where the blurred shape falls to ~14; the noise nudges it in and out a little (scissor wobble).
  // Only near the shape (spread > 3), so no paper specks appear away from it.
  for (let p = 0; p < N; p++) { const v = spread[p] + (wob[p] - 0.5) * 16; paper[p] = a[p] > 0 || (spread[p] > 3 && v > 14) ? 255 : 0; }
  const edge = await sharp(paper, { raw: { width: W, height: H, channels: 1 } }).blur(0.6).extractChannel(0).raw().toBuffer();
  const out = Buffer.alloc(N * 4);
  for (let p = 0; p < N; p++) {
    // Paper colour (warm off-white) under the garment, garment on top.
    const ga = px[p * 4 + 3] / 255, pa = edge[p] / 255, oa = ga + pa * (1 - ga);
    const mix = (c, k) => (oa ? Math.round((c * ga + k * pa * (1 - ga)) / oa) : 0);
    out[p * 4] = mix(px[p * 4], 253); out[p * 4 + 1] = mix(px[p * 4 + 1], 251); out[p * 4 + 2] = mix(px[p * 4 + 2], 245); out[p * 4 + 3] = Math.round(oa * 255);
  }
  return sharp(out, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
}

// Photo that could not be cut out: shown as a rectangular clipping with a paper margin.
async function clipping(src) {
  const img = await sharp(src).resize(700, 700, { fit: 'inside', withoutEnlargement: true }).toBuffer();
  const m = await sharp(img).metadata(), pad = Math.max(8, Math.round(0.035 * Math.max(m.width, m.height)));
  return sharp(img).extend({ top: pad, bottom: pad, left: pad, right: pad, background: '#fdfbf5' }).png().toBuffer();
}

export async function stickerFor(item) {
  const f = files(item.image);
  if (fs.existsSync(f.sticker)) return f.sticker;
  const src = path.join(DATA, 'images', item.image);
  if (!fs.existsSync(src)) return null;
  const cut = await cutoutFor(item);
  const seed = [...item.image].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  fs.writeFileSync(f.sticker, cut ? await sticker(cut, seed) : await clipping(src));
  return f.sticker;
}

// ---- Face piece for the board: your head cut out of your photo, with the same paper border.
const FACE = { rect: path.join(DATA, 'me', 'face.json'), sticker: path.join(DATA, 'me', `face.${V}.sticker.png`), photo: path.join(DATA, 'me', 'me.jpg') };
export function clearFaceSticker() { fs.rmSync(FACE.sticker, { force: true }); }
export function saveFaceRect(rect) { fs.writeFileSync(FACE.rect, JSON.stringify(rect)); clearFaceSticker(); }
export function clearFace() { fs.rmSync(FACE.rect, { force: true }); clearFaceSticker(); }
export async function faceStickerFor() {
  if (fs.existsSync(FACE.sticker)) return FACE.sticker;
  if (!fs.existsSync(FACE.rect) || !fs.existsSync(FACE.photo)) return null;
  const rect = JSON.parse(fs.readFileSync(FACE.rect, 'utf8'));
  let cut = null;
  if (useAI()) {
    try { const { aiHeadCutout } = await import('./segment.js'); cut = await aiHeadCutout(FACE.photo, rect); }
    catch (e) { log('warn', 'AI head cut-out failed, using an oval crop', e.message); }
  }
  if (!cut) { // oval crop of the chosen square
    const s = rect.side, oval = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><ellipse cx="${s / 2}" cy="${s / 2}" rx="${s * 0.4}" ry="${s * 0.49}" fill="#fff"/></svg>`);
    cut = await sharp(FACE.photo).extract({ left: rect.left, top: rect.top, width: s, height: s }).composite([{ input: oval, blend: 'dest-in' }]).png().toBuffer();
  }
  fs.writeFileSync(FACE.sticker, await sticker(cut, 99));
  return FACE.sticker;
}

// ---- Background pre-cutting: new items right after they are added, existing ones at start-up.
let warming = Promise.resolve();
export function precut(items) {
  const list = [].concat(items).filter((i) => i?.image);
  warming = warming.then(async () => {
    for (const it of list) { try { await stickerFor(it); } catch (e) { log('warn', `Pre-cut failed for #${it.id}`, e.message); } }
  });
  return warming;
}
