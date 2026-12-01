// Outfit board: the selected garments laid out like a figure (top over bottoms, shoes at the feet).
// The browser draws the same layout live (public/app.js BOARD); this server version makes a single image,
// used as the outfit reference for image generators that accept only a few input images.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { DATA } from './db.js';
import { slotOf } from './taxonomy.js';
import { cutoutFor } from './cutout.js';

// Boxes as fractions of a 3:4 board: x, y, width, height, layer, vertical alignment.
export const BOARD = {
  outer: [0.08, 0.15, 0.50, 0.42, 1, 'top'],
  bottom: [0.28, 0.50, 0.44, 0.36, 2, 'top'],
  top: [0.36, 0.16, 0.48, 0.40, 3, 'top'],
  full: [0.22, 0.15, 0.56, 0.66, 3, 'top'],
  socks: [0.70, 0.86, 0.16, 0.12, 4, 'bottom'],
  shoes: [0.28, 0.85, 0.40, 0.14, 4, 'bottom'],
};
const ACC = (i) => [0.80, 0.16 + i * 0.17, 0.18, 0.15, 5, 'top'];

export function boardBoxes(items) {
  let acc = 0;
  return items.map((it) => {
    const slot = slotOf(it.category);
    return { it, box: slot === 'accessory' || !BOARD[slot] ? ACC(acc++) : BOARD[slot] };
  }).sort((a, b) => a.box[4] - b.box[4]);
}

export async function composeBoard(items, { width = 900, background = '#ffffff' } = {}) {
  const W = width, H = Math.round(width * 4 / 3);
  const layers = [];
  for (const { it, box } of boardBoxes(items)) {
    const [x, y, w, h, , align] = box;
    const src = (await cutoutFor(it)) || path.join(DATA, 'images', it.image);
    if (!fs.existsSync(src)) continue;
    const bw = Math.round(w * W), bh = Math.round(h * H);
    const img = await sharp(src).resize(bw, bh, { fit: 'inside' }).png().toBuffer();
    const m = await sharp(img).metadata();
    layers.push({ input: img, left: Math.round(x * W + (bw - m.width) / 2), top: Math.round(y * H + (align === 'bottom' ? bh - m.height : 0)) });
  }
  return sharp({ create: { width: W, height: H, channels: 3, background } }).composite(layers).png().toBuffer();
}
