import * as cheerio from 'cheerio';
import sharp from 'sharp';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { DATA } from './db.js';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const HEADERS = { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,image/avif,image/webp,*/*;q=0.8', 'accept-language': 'en-US,en;q=0.9' };

const first = (v) => (Array.isArray(v) ? first(v[0]) : v);
const abs = (u, base) => { try { return new URL(u, base).href; } catch { return null; } };

function flattenLd(node, out = []) {
  if (!node) return out;
  if (Array.isArray(node)) { node.forEach((n) => flattenLd(n, out)); return out; }
  if (typeof node === 'object') {
    out.push(node);
    if (node['@graph']) flattenLd(node['@graph'], out);
  }
  return out;
}

export async function scrapeProduct(url, { image: wantImage = true } = {}) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) links are supported');
  const res = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(res.status === 429 || res.status === 403
    ? `The shop refused the app's request (${res.status}: it blocks automated visits or is rate-limiting). Drag the product image into the drop box instead, then add the link when asked.`
    : `Site returned ${res.status}. Drag the product image into the drop box instead.`);
  const ctype = res.headers.get('content-type') || '';
  if (ctype.startsWith('image/')) {
    if (!wantImage) throw new Error('That link is an image, not a shop page');
    return { title: '', brand: '', price: '', imageUrl: url, imageBuf: Buffer.from(await res.arrayBuffer()) };
  }
  const html = await res.text();
  const $ = cheerio.load(html);
  const meta = (p) => $(`meta[property="${p}"], meta[name="${p}"]`).attr('content');

  let title = meta('og:title') || meta('twitter:title') || $('title').text() || '';
  let image = meta('og:image') || meta('og:image:secure_url') || meta('twitter:image');
  let brand = meta('product:brand') || meta('og:site_name') || '';
  let price = meta('product:price:amount') || meta('og:price:amount') || '';
  let currency = meta('product:price:currency') || meta('og:price:currency') || '';

  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const nodes = flattenLd(JSON.parse($(el).contents().text()));
      const p = nodes.find((n) => [].concat(n['@type'] || []).some((t) => /Product/i.test(t)));
      if (!p) return;
      title = p.name || title;
      const img = first(p.image);
      image = (typeof img === 'object' ? img?.url : img) || image;
      const b = p.brand; brand = (typeof b === 'object' ? b?.name : b) || brand;
      const offer = first(p.offers);
      if (offer) { price = offer.price ?? offer.lowPrice ?? price; currency = offer.priceCurrency || currency; }
    } catch { /* ignore bad JSON-LD */ }
  });

  title = title.replace(/\s+/g, ' ').trim();
  if (!image) image = $('img').map((_, e) => $(e).attr('src')).get().find((s) => s && /\.(jpe?g|png|webp)/i.test(s));
  const imageUrl = image && abs(image, url);
  const fmtPrice = price ? `${price}${currency ? ' ' + currency : ''}` : '';
  if (!wantImage) return { title, brand: String(brand || '').trim(), price: fmtPrice, imageUrl };
  if (!imageUrl) throw new Error('Could not find a product image on that page. Use "Upload image" instead.');

  const ir = await fetch(imageUrl, { headers: { ...HEADERS, referer: url }, signal: AbortSignal.timeout(20000) });
  if (!ir.ok) throw new Error(`Image download failed (${ir.status})`);
  return {
    title, brand: String(brand || '').trim(), price: price ? `${price}${currency ? ' ' + currency : ''}` : '',
    imageUrl, imageBuf: Buffer.from(await ir.arrayBuffer()),
  };
}

// Normalise any image to a max-1200px JPEG on a white background and store it.
export async function saveImage(buf, dir = 'images') {
  const name = `${crypto.randomUUID()}.jpg`;
  const out = await sharp(buf).rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer();
  fs.writeFileSync(path.join(DATA, dir, name), out);
  return name;
}

// Rough dominant-colour name from the pixels (ignores near-white backdrop).
const NAMED = {
  black: [20, 20, 20], white: [245, 245, 245], grey: [128, 128, 128], navy: [25, 35, 80], blue: [40, 90, 200],
  lightblue: [150, 190, 235], red: [190, 30, 40], burgundy: [110, 25, 45], pink: [235, 150, 175], orange: [235, 120, 30],
  yellow: [240, 200, 40], green: [40, 130, 70], olive: [110, 115, 50], teal: [30, 130, 130], purple: [110, 60, 150],
  brown: [110, 70, 40], beige: [215, 195, 160], cream: [240, 232, 210], khaki: [170, 155, 100],
};
export async function dominantColors(file) {
  const { data } = await sharp(path.join(DATA, 'images', file)).resize(40, 40, { fit: 'cover' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const votes = {};
  for (let i = 0; i < data.length; i += 3) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (r > 238 && g > 238 && b > 238) continue; // studio backdrop
    let best = null, bd = Infinity;
    for (const [n, [R, G, B]] of Object.entries(NAMED)) {
      const d = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2;
      if (d < bd) { bd = d; best = n; }
    }
    votes[best] = (votes[best] || 0) + 1;
  }
  const total = Object.values(votes).reduce((a, b) => a + b, 0);
  if (!total) return ['white']; // only backdrop-coloured pixels: a white/very light item
  const ranked = Object.entries(votes).sort((a, b) => b[1] - a[1]);
  return ranked.filter(([, v], i) => i === 0 || v / total > 0.18).slice(0, 2).map(([n]) => n);
}
