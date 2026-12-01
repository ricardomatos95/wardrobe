import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import sharp from 'sharp';
import { cfg } from './config.js';
import { DATA, Items } from './db.js';
import { imgB64, runAgy } from './llm.js';
import { slotOf } from './taxonomy.js';
import { composeBoard } from './board.js';
import { log } from './log.js';

// Newest image file created after `since` under `root` (only walks folders changed since then).
function newestImageSince(root, since, depth = 7) {
  let best = null;
  const walk = (d, lvl) => {
    let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      let st; try { st = fs.statSync(p); } catch { continue; }
      if (e.isDirectory()) { if (lvl < depth && st.mtimeMs >= since - 2000) walk(p, lvl + 1); }
      else if (/\.(png|jpe?g|webp)$/i.test(e.name) && st.mtimeMs >= since && (!best || st.mtimeMs > best.t)) best = { p, t: st.mtimeMs };
    }
  };
  walk(root, 0);
  return best?.p || null;
}

export const mePath = () => path.join(DATA, 'me', 'me.jpg');
export const hasMe = () => fs.existsSync(mePath());

const ORDER = { top: 0, full: 0, bottom: 1, outer: 2, shoes: 3, socks: 4, accessory: 5 };

function prompt(items) {
  const list = items.map((it, n) => `Image ${n + 2}: ${it.category}${it.title ? ` (${it.title.slice(0, 60)})` : ''}${it.colors[0] ? `, ${it.colors[0]}` : ''}${it.material ? `, ${it.material}` : ''}`).join('\n');
  return `Virtual try-on. Image 1 is a photo of a person. The following images are clothing items:\n${list}\n\n` +
    `Generate ONE photorealistic full-body image of the SAME person from image 1 wearing ALL of these clothing items together as a coordinated outfit. ` +
    `Keep the person's face, skin tone, hair, body shape and the photo's lighting and background. Reproduce each garment's colour, pattern, material/texture, cut and details faithfully. ` +
    `Layer outerwear over tops, footwear on the feet. Do not add text, logos or extra people.`;
}

async function post(url, body, headers = {}, timeout = 240000) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}: ${t.slice(0, 300)}`);
  return JSON.parse(t);
}

const providers = {
  async gemini(items) {
    if (!cfg.geminiKey()) throw new Error('GEMINI_API_KEY is not set');
    const parts = [{ text: prompt(items) }, { inlineData: { mimeType: 'image/jpeg', data: fs.readFileSync(mePath()).toString('base64') } }];
    for (const it of items) parts.push({ inlineData: { mimeType: 'image/jpeg', data: await imgB64(it.image, 'images', 1024) } });
    const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${cfg.geminiImageModel()}:generateContent`,
      { contents: [{ parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } }, { 'x-goog-api-key': cfg.geminiKey() });
    const out = j.candidates?.[0]?.content?.parts?.find((p) => (p.inlineData || p.inline_data)?.data);
    if (!out) throw new Error(`Gemini returned no image${j.candidates?.[0]?.finishReason ? ` (${j.candidates[0].finishReason})` : ''}${j.promptFeedback?.blockReason ? ` — blocked: ${j.promptFeedback.blockReason}` : ''}`);
    return Buffer.from((out.inlineData || out.inline_data).data, 'base64');
  },

  // Experimental: asks Antigravity CLI (Google AI Pro / Ultra login) to use its built-in image generation.
  // Its image tool takes at most 3 reference images, so the garments go in as ONE outfit-board image.
  // It saves results in its own folder (~/.gemini/antigravity-cli/brain/...), so we look there for new images.
  async 'gemini-cli'(items) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wardrobe-tryon-'));
    const started = Date.now();
    try {
      const person = path.join(dir, 'person.jpg'), outfit = path.join(dir, 'outfit.png');
      fs.copyFileSync(mePath(), person);
      fs.writeFileSync(outfit, await composeBoard(items));
      const list = items.map((it) => `- ${it.category}${it.title ? ` (${it.title.slice(0, 60)})` : ''}${it.colors[0] ? `, ${it.colors[0]}` : ''}${it.material ? `, ${it.material}` : ''}`).join('\n');
      const text = `Virtual try-on. Use your image generation tool with exactly these 2 reference images:\n` +
        `1. ${person} - a photo of the person.\n2. ${outfit} - an outfit board showing every clothing item to wear:\n${list}\n\n` +
        `Generate ONE photorealistic full-body image of the SAME person wearing ALL of these items together. Keep their face, skin tone, hair and body shape. ` +
        `Reproduce each garment's colour, pattern, material and cut faithfully. Layer outerwear over tops, shoes on the feet. Portrait 3:4. No text or logos.\n` +
        `Do not edit or delete the input files. Save the image wherever your tool saves images, then reply with its full file path.`;
      const reply = await runAgy(text, dir, { timeout: cfg.agyTryonTimeout() * 1000, write: true, label: 'try-on' });

      const inputs = new Set([person, outfit]);
      const clean = (p) => path.normalize(p.replace(/^file:\/\//, '').replace(/^~(?=\/)/, os.homedir())).replace(/^\/+/, '/');
      const named = (reply.match(/(?:file:\/\/)?(?:~|\/)[^\s"'`()\[\]<>]+\.(?:png|jpe?g|webp)/gi) || []).map(clean)
        .filter((p) => !inputs.has(p) && !p.startsWith(dir + path.sep) && fs.existsSync(p) && fs.statSync(p).mtimeMs >= started);
      const out = named.at(-1) || newestImageSince(path.join(os.homedir(), '.gemini', 'antigravity-cli', 'brain'), started);
      if (!out) {
        if (/HTTP 500|INTERNAL|Internal error/i.test(reply)) throw new Error("Google's image service returned an internal error (HTTP 500) to Antigravity. That is on Google's side: try again in a few minutes. See Logs for Antigravity's full reply.");
        throw new Error(`Antigravity did not produce an image. Reply: ${reply.trim().slice(0, 300) || '(empty)'}`);
      }
      log('info', 'Antigravity try-on image found', out);
      return fs.readFileSync(out);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },

  // Experimental: depends on having an Ollama model that supports image generation/editing.
  async ollama(items) {
    const model = cfg.ollamaImageModel();
    if (!model) throw new Error('Set an Ollama image model (OLLAMA_IMAGE_MODEL or Settings) first');
    const images = [fs.readFileSync(mePath()).toString('base64')];
    for (const it of items) images.push(await imgB64(it.image, 'images', 1024));
    const j = await post(`${cfg.ollamaHost()}/api/generate`, { model, prompt: prompt(items), images, stream: false }, {}, 900000);
    const b64 = j.image || j.images?.[0];
    if (!b64) throw new Error(`Ollama model "${model}" did not return an image. It may not support image generation.`);
    return Buffer.from(b64, 'base64');
  },

  // No AI: your photo next to the chosen garments, so the layout works without any key.
  async mock(items) {
    const H = 900;
    const me = await sharp(mePath()).resize({ height: H, width: 600, fit: 'cover' }).toBuffer();
    const cell = Math.floor(H / Math.max(items.length, 1));
    const tiles = await Promise.all(items.map(async (it, i) => ({
      input: await sharp(path.join(DATA, 'images', it.image)).resize(300, Math.min(cell, 300), { fit: 'contain', background: '#fff' }).toBuffer(), left: 600, top: i * cell,
    })));
    return sharp({ create: { width: 900, height: H, channels: 3, background: '#f4f1ec' } })
      .composite([{ input: me, left: 0, top: 0 }, ...tiles]).jpeg({ quality: 85 }).toBuffer();
  },
};

export async function tryOn({ itemIds, engine }) {
  if (!hasMe()) throw new Error('Upload a photo of yourself first.');
  const items = Items.many(itemIds).filter((i) => i.image).sort((a, b) => ORDER[slotOf(a.category)] - ORDER[slotOf(b.category)]);
  if (!items.length) throw new Error('Select at least one item with an image.');
  const meHash = crypto.createHash('sha1').update(fs.readFileSync(mePath())).digest('hex').slice(0, 10);
  const model = engine === 'gemini' ? cfg.geminiImageModel() : engine === 'ollama' ? cfg.ollamaImageModel() : engine === 'gemini-cli' ? cfg.agyModel() : '';
  const key = crypto.createHash('sha1').update([engine, model, meHash, ...items.map((i) => i.id).sort()].join('|')).digest('hex').slice(0, 16);
  const file = `${key}.jpg`, full = path.join(DATA, 'tryon', file);
  if (fs.existsSync(full)) return { url: `/tryon/${file}`, cached: true, engine };
  const buf = await providers[engine](items);
  fs.writeFileSync(full, await sharp(buf).jpeg({ quality: 90 }).toBuffer());
  return { url: `/tryon/${file}`, cached: false, engine };
}
