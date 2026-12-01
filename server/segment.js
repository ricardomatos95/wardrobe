// AI cut-outs that run locally (no API, no account):
//  - BiRefNet-lite (MIT) removes any background: wall, hanger, street, studio.
//  - SegFormer-b2-clothes labels garments and body parts, so on photos of a model wearing the item
//    only that garment is kept (no shirt, hands or shoes around a pair of jeans).
// Models download from Hugging Face on first use (~145 MB) into data/models and are reused after that.
import path from 'node:path';
import sharp from 'sharp';
import { DATA } from './db.js';
import { log } from './log.js';
import { slotOf } from './taxonomy.js';

const MODELS = {
  bg: { id: 'onnx-community/BiRefNet_lite-ONNX', dtype: 'fp16' },
  clothes: { id: 'Xenova/segformer_b2_clothes', dtype: 'q8' },
};
const MAX = 1024;

// Garment labels of the clothes model to keep for each kind of item.
const LABELS = {
  top: ['Upper-clothes'], outer: ['Upper-clothes'], bottom: ['Pants', 'Skirt'], full: ['Dress', 'Upper-clothes', 'Skirt'],
  shoes: ['Left-shoe', 'Right-shoe'], hat: ['Hat'], bag: ['Bag'], scarf: ['Scarf'], belt: ['Belt'],
};
const PERSON = ['Hair', 'Face', 'Left-leg', 'Right-leg', 'Left-arm', 'Right-arm'];

let tf = null, pipes = {};
async function lib() {
  if (!tf) {
    tf = await import('@huggingface/transformers');
    tf.env.cacheDir = path.join(DATA, 'models');
  }
  return tf;
}
function getPipe(kind) {
  if (!pipes[kind]) {
    const { id, dtype } = MODELS[kind];
    const started = Date.now();
    log('info', `Loading cut-out model ${id} (first time downloads it)`);
    pipes[kind] = lib()
      .then((t) => t.pipeline(kind === 'bg' ? 'background-removal' : 'image-segmentation', id, { dtype }))
      .then((p) => { log('info', `Cut-out model ${id} ready after ${((Date.now() - started) / 1000).toFixed(1)}s`); return p; })
      .catch((e) => { pipes[kind] = null; throw e; });
  }
  return pipes[kind];
}

// One image at a time: the models are large and run on the CPU.
let queue = Promise.resolve();
const serial = (fn) => { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; };

const maskOf = (raw, N) => { // RawImage (1 or more channels) -> Uint8Array alpha of N pixels
  const c = raw.channels, out = new Uint8Array(N);
  for (let p = 0; p < N; p++) out[p] = raw.data[p * c + (c - 1)];
  return out;
};

async function blur1(mask, W, H, sigma) {
  return new Uint8Array(await sharp(Buffer.from(mask), { raw: { width: W, height: H, channels: 1 } })
    .blur(Math.max(0.3, sigma)).extractChannel(0).raw().toBuffer());
}

// Drop specks: keep connected parts at least 3% the size of the largest one (keeps both shoes).
function keepMainParts(alpha, W, H) {
  const N = W * H, label = new Int32Array(N), sizes = [0], stack = new Int32Array(N);
  let id = 0;
  for (let s = 0; s < N; s++) {
    if (alpha[s] < 128 || label[s]) continue;
    id++; let top = 0, size = 0; stack[top++] = s; label[s] = id;
    while (top) {
      const p = stack[--top]; size++;
      const x = p % W;
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
        if (q >= 0 && q < N && !label[q] && alpha[q] >= 128) { label[q] = id; stack[top++] = q; }
      }
    }
    sizes.push(size);
  }
  const biggest = Math.max(0, ...sizes);
  if (!biggest) return alpha;
  const out = new Uint8Array(alpha);
  // Soft edge pixels (<128) take the part of a neighbouring solid pixel; drop them when that part is dropped.
  for (let p = 0; p < N; p++) {
    const l = label[p];
    if (l && sizes[l] < biggest * 0.03) out[p] = 0;
    else if (!l && alpha[p]) {
      const x = p % W, near = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W].map((q) => (q >= 0 && q < N ? label[q] : 0)).find(Boolean);
      if (near && sizes[near] < biggest * 0.03) out[p] = 0;
    }
  }
  return out;
}

export async function aiCutout(src, item) {
  return serial(async () => {
    const t0 = Date.now();
    const t = await lib();
    const jpg = await sharp(src).rotate().resize(MAX, MAX, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 95 }).toBuffer();
    const image = await t.RawImage.fromBlob(new Blob([jpg], { type: 'image/jpeg' }));
    const W = image.width, H = image.height, N = W * H;

    const fg = await (await getPipe('bg'))(image);
    let alpha = maskOf(fg, N);

    const slot = slotOf(item.category);
    const want = LABELS[item.category] || LABELS[slot];
    let how = 'background removed';
    if (want) {
      const segs = await (await getPipe('clothes'))(image);
      for (const s of segs) if (s.mask.width !== W || s.mask.height !== H) s.mask = await s.mask.resize(W, H);
      const area = (labels) => {
        const m = new Uint8Array(N); let n = 0;
        for (const s of segs) if (labels.includes(s.label)) { const d = s.mask.data, c = s.mask.channels || 1; for (let p = 0; p < N; p++) if (d[p * c] > 127 && !m[p]) { m[p] = 255; n++; } }
        return { m, frac: n / N };
      };
      const garment = area(want), person = area(PERSON);
      if (garment.frac > 0.02) {
        // Worn by a model: tight around the garment (cuts away arms, shirt, shoes).
        // Not worn (hanger, flat lay): loose, only trims far-away things like hooks.
        const worn = person.frac > 0.015;
        const grow = await blur1(garment.m, W, H, Math.max(W, H) * (worn ? 0.006 : 0.03));
        for (let p = 0; p < N; p++) alpha[p] = Math.min(alpha[p], grow[p] > (worn ? 90 : 20) ? 255 : 0);
        how = worn ? `kept only the ${want.join('/').toLowerCase()} (worn by a model)` : 'background removed, trimmed to the garment';
      }
    }
    alpha = keepMainParts(alpha, W, H);

    let x0 = W, y0 = H, x1 = -1, y1 = -1, solid = 0;
    for (let p = 0; p < N; p++) if (alpha[p] > 24) { solid++; const x = p % W, y = (p / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (solid < N * 0.01) throw new Error('the AI found almost nothing to keep');
    const rgb = await sharp(jpg).removeAlpha().raw().toBuffer();
    const rgba = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).joinChannel(Buffer.from(alpha), { raw: { width: W, height: H, channels: 1 } }).raw().toBuffer();
    const m = 4; x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
    const buf = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } })
      .extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }).png().toBuffer();
    log('info', `AI cut-out for ${item.category} #${item.id}: ${how}`, `${((Date.now() - t0) / 1000).toFixed(1)}s`);
    return buf;
  });
}

// Head cut-out for the board: background removed, then only face + hair kept (a little grown so ears,
// beard and the top of the neck stay). rect = {left, top, side} in pixels of the source photo.
export async function aiHeadCutout(src, rect) {
  return serial(async () => {
    const t0 = Date.now();
    const t = await lib();
    const meta = await sharp(src).metadata();
    // A bit of room around the chosen square so hair and chin are not clipped.
    const grow = Math.round(rect.side * 0.25);
    const left = Math.max(0, rect.left - grow), top = Math.max(0, rect.top - grow);
    const width = Math.min(meta.width - left, rect.side + 2 * grow), height = Math.min(meta.height - top, rect.side + 2 * grow);
    const jpg = await sharp(src).extract({ left, top, width, height }).resize(768, 768, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 95 }).toBuffer();
    const image = await t.RawImage.fromBlob(new Blob([jpg], { type: 'image/jpeg' }));
    const W = image.width, H = image.height, N = W * H;
    let alpha = maskOf(await (await getPipe('bg'))(image), N);
    const segs = await (await getPipe('clothes'))(image);
    const head = new Uint8Array(N); let n = 0;
    for (const s of segs) {
      if (s.mask.width !== W || s.mask.height !== H) s.mask = await s.mask.resize(W, H);
      if (s.label !== 'Face' && s.label !== 'Hair' && s.label !== 'Hat' && s.label !== 'Sunglasses') continue;
      const d = s.mask.data, c = s.mask.channels || 1;
      for (let p = 0; p < N; p++) if (d[p * c] > 127 && !head[p]) { head[p] = 255; n++; }
    }
    let how = 'face and hair';
    if (n > N * 0.03) {
      const g = await blur1(head, W, H, Math.max(W, H) * 0.02);
      for (let p = 0; p < N; p++) alpha[p] = Math.min(alpha[p], g[p] > 30 ? 255 : 0);
    } else how = 'background removed (face not recognised)';
    alpha = keepMainParts(alpha, W, H);
    let x0 = W, y0 = H, x1 = -1, y1 = -1, solid = 0;
    for (let p = 0; p < N; p++) if (alpha[p] > 24) { solid++; const x = p % W, y = (p / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (solid < N * 0.02) throw new Error('no head found in that part of the photo');
    const rgb = await sharp(jpg).removeAlpha().raw().toBuffer();
    const rgba = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).joinChannel(Buffer.from(alpha), { raw: { width: W, height: H, channels: 1 } }).raw().toBuffer();
    const buf = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }).png().toBuffer();
    log('info', `AI head cut-out: ${how}`, `${((Date.now() - t0) / 1000).toFixed(1)}s`);
    return buf;
  });
}

// Load both models in the background at start-up, so the first cut-out does not wait for them.
export function warmModels() { return Promise.all([getPipe('bg'), getPipe('clothes')]); }
