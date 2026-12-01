import { llm, imgB64 } from './llm.js';
import { log } from './log.js';
import { dominantColors } from './scrape.js';
import { CATEGORIES, STYLES, SEASONS, MATERIALS, guessCategory, guessMaterial, defaultSeasons, defaultFormality } from './taxonomy.js';

const clamp = (n, a, b) => Math.min(b, Math.max(a, Number(n) || 2));

export async function heuristicTags({ title, image }) {
  const category = guessCategory(title);
  const colors = image ? await dominantColors(image).catch(() => []) : [];
  return { category, colors, style: 'casual', formality: defaultFormality(category), seasons: defaultSeasons(category), pattern: 'solid', material: guessMaterial(title) };
}

export async function aiTags(engine, { title, image }) {
  const prompt = `You are cataloguing a clothing item for a wardrobe app. Product title (may be empty): "${title || ''}".
Look at the image and answer with ONLY a JSON object:
{"category": one of [${Object.keys(CATEGORIES).join(', ')}],
 "colors": up to 2 main colours as simple words (black, white, grey, navy, blue, lightblue, red, burgundy, pink, orange, yellow, green, olive, teal, purple, brown, beige, cream, khaki),
 "pattern": one of [solid, striped, checked, printed, textured],
 "material": main fabric, one of [${MATERIALS.join(', ')}], or "unknown" if you cannot tell from the image or title,
 "style": one of [${STYLES.join(', ')}],
 "formality": integer 1 (very casual) to 5 (formal),
 "seasons": array from [${SEASONS.join(', ')}] when it is sensible to wear}`;
  const img = await imgB64(image);
  const j = await llm[engine](prompt, [img]);
  const category = CATEGORIES[j.category] ? j.category : guessCategory(title);
  return {
    category,
    colors: [].concat(j.colors || []).map((c) => String(c).toLowerCase()).slice(0, 2),
    pattern: j.pattern || 'solid',
    material: ((m) => (m && m !== 'unknown' ? m : guessMaterial(title)))(String(j.material || '').toLowerCase().trim()),
    style: STYLES.includes(j.style) ? j.style : 'casual',
    formality: clamp(j.formality, 1, 5),
    seasons: [].concat(j.seasons || []).filter((s) => SEASONS.includes(s)).length ? [].concat(j.seasons).filter((s) => SEASONS.includes(s)) : defaultSeasons(category),
  };
}

// Never fails: falls back to heuristics when the chosen engine errors.
export async function autoTag(engine, item) {
  const base = await heuristicTags(item);
  if (engine === 'rules' || !item.image) return { tags: base, note: engine === 'rules' ? null : 'no image' };
  try { return { tags: { ...base, ...(await aiTags(engine, item)) }, note: null }; }
  catch (e) { log('warn', `AI tagging with ${engine} failed, used basic tagging`, e.message); return { tags: base, note: `AI tagging failed (${e.message}); used basic tagging` }; }
}
