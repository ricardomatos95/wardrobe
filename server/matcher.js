import { Items } from './db.js';
import { log } from './log.js';
import { llm } from './llm.js';
import { slotOf, NEUTRALS } from './taxonomy.js';

const HUE = { red: 0, burgundy: 345, pink: 340, orange: 25, yellow: 50, olive: 70, green: 130, teal: 180, lightblue: 205, blue: 220, purple: 280 };
const hueDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

export function currentSeason(d = new Date()) {
  const m = d.getMonth(); return m <= 1 || m === 11 ? 'winter' : m <= 4 ? 'spring' : m <= 7 ? 'summer' : 'autumn';
}

function colorPair(a, b) {
  const ca = a.colors[0], cb = b.colors[0];
  if (!ca || !cb) return 0.7;
  const na = NEUTRALS.has(ca), nb = NEUTRALS.has(cb);
  if (na && nb) {
    if (ca === cb && ca !== 'white' && ca !== 'black') return 0.7;
    if ((ca === 'black' && cb === 'brown') || (ca === 'brown' && cb === 'black')) return 0.45;
    if ((ca === 'black' && cb === 'navy') || (ca === 'navy' && cb === 'black')) return 0.5;
    return 0.9;
  }
  if (na || nb) return 0.85;
  if (ca === cb) return 0.7;
  const d = hueDiff(HUE[ca] ?? 0, HUE[cb] ?? 0);
  if (d <= 45) return 0.8;
  if (d >= 150) return 0.7;
  return 0.35;
}

export function scoreOutfit(items, { season, formality } = {}) {
  let pairs = 0, sum = 0;
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    let s = colorPair(items[i], items[j]);
    if (items[i].pattern !== 'solid' && items[j].pattern !== 'solid') s -= 0.3;
    sum += s; pairs++;
  }
  let score = pairs ? sum / pairs : 0.7;
  const f = items.map((i) => i.formality);
  const spread = Math.max(...f) - Math.min(...f);
  score -= Math.max(0, spread - 1) * 0.12;
  if (season) score -= items.filter((i) => !i.seasons.includes(season)).length * 0.15;
  if (formality) score -= Math.abs(f.reduce((a, b) => a + b, 0) / f.length - formality) * 0.05;
  const styles = new Set(items.map((i) => i.style));
  if (styles.size === 1) score += 0.04;
  return Math.max(0, Math.min(1, score));
}

const OCCASION = { casual: 2, smart: 3, formal: 4 };

// Deterministic outfit builder. `pool` = items available, `pinned` = items that must appear.
export function rulesSuggest({ pool, pinned = [], season, occasion, count = 6 }) {
  const formality = OCCASION[occasion];
  const bySlot = (slot) => pool.filter((i) => slotOf(i.category) === slot);
  const pin = (slot) => pinned.filter((i) => slotOf(i.category) === slot);
  const choices = (slot) => (pin(slot).length ? pin(slot) : bySlot(slot));

  const bases = [];
  const tops = choices('top'), bottoms = choices('bottom'), shoes = choices('shoes'), dresses = choices('full');
  const pinnedSlots = new Set(pinned.map((i) => slotOf(i.category)));
  for (const t of tops) for (const b of bottoms) for (const s of (shoes.length ? shoes : [null])) bases.push([t, b, s].filter(Boolean));
  for (const d of dresses) for (const s of (shoes.length ? shoes : [null])) bases.push([d, s].filter(Boolean));

  const outers = choices('outer'), socks = bySlot('socks');
  const results = [];
  for (const base of bases) {
    const variants = [base];
    const needOuter = pinnedSlots.has('outer');
    const cands = outers.filter((o) => !season || o.seasons.includes(season));
    if (needOuter) variants.length = 0;
    for (const o of (cands.length ? cands : needOuter ? outers : [])) variants.push([...base, o]);
    for (const v of variants) {
      const ok = pinned.every((p) => v.some((i) => i.id === p.id));
      if (!ok) continue;
      let sc = scoreOutfit(v, { season, formality });
      const hasOuter = v.some((i) => slotOf(i.category) === 'outer');
      if (!hasOuter && cands.length) sc -= season === 'winter' ? 0.12 : season === 'autumn' ? 0.04 : 0;
      results.push({ items: v, score: sc });
    }
  }
  results.sort((a, b) => b.score - a.score);

  // diversity: avoid the same top+bottom repeated and the same item dominating
  const picked = [], used = {};
  for (const r of results) {
    const key = r.items.filter((i) => ['top', 'bottom', 'full'].includes(slotOf(i.category))).map((i) => i.id).join('-');
    if (picked.some((p) => p.key === key)) continue;
    const overuse = r.items.some((i) => !pinned.some((p) => p.id === i.id) && (used[i.id] || 0) >= 2);
    if (overuse) continue;
    r.items.forEach((i) => { used[i.id] = (used[i.id] || 0) + 1; });
    const sock = socks.length && r.items.some((i) => slotOf(i.category) === 'shoes') ? [...socks].sort((a, b) => colorPair(b, r.items.find((i) => slotOf(i.category) === 'shoes')) - colorPair(a, r.items.find((i) => slotOf(i.category) === 'shoes')))[0] : null;
    picked.push({ key, itemIds: r.items.map((i) => i.id), score: Number(r.score.toFixed(2)), sockId: sock?.id ?? null });
    if (picked.length >= count) break;
  }
  return picked.map(({ key, ...o }, n) => ({ name: `Outfit ${n + 1}`, reason: reasonFor(Items.many(o.itemIds)), ...o }));
}

function reasonFor(items) {
  const cols = [...new Set(items.flatMap((i) => i.colors.slice(0, 1)))];
  const neutral = cols.every((c) => NEUTRALS.has(c));
  return neutral ? `Clean neutral palette (${cols.join(', ') || 'mixed'}).` : `Balanced colours (${cols.join(' + ')}) with a consistent style.`;
}

const describe = (i) => `#${i.id} ${i.category} | ${i.title?.slice(0, 50) || 'untitled'} | colours:${i.colors.join('/') || '?'} | ${i.pattern} | material:${i.material || '?'} | ${i.style} | formality ${i.formality} | seasons:${i.seasons.join('/')}`;

async function llmSuggest(engine, { pool, pinned, season, occasion, count }) {
  const prompt = `You are a personal stylist. Build ${count} distinct outfits using ONLY items from this wardrobe (by id).
Each outfit needs: one top + one bottom + shoes (or a dress + shoes), optionally an outer layer (and socks if available). Respect season (${season}) and occasion (${occasion || 'everyday'}).
${pinned.length ? `Every outfit MUST include these item ids: ${pinned.map((p) => p.id).join(', ')}.` : ''}
Wardrobe:
${pool.map(describe).join('\n')}
Reply with ONLY JSON: {"outfits":[{"name":"short name","item_ids":[ids],"reason":"one sentence on why it works"}]}`;
  const j = await llm[engine](prompt);
  const valid = new Set(pool.map((i) => i.id));
  return (j.outfits || []).map((o) => ({ name: o.name, itemIds: (o.item_ids || []).map(Number).filter((id) => valid.has(id)), reason: o.reason }))
    .filter((o) => o.itemIds.length >= 2 && pinned.every((p) => o.itemIds.includes(p.id))).slice(0, count)
    .map((o) => ({ ...o, score: scoreOutfit(Items.many(o.itemIds), { season }) }));
}

export async function suggest({ engine = 'rules', pinnedIds = [], season = currentSeason(), occasion, count = 6, includeCandidates = false }) {
  const all = Items.all();
  const pool = all.filter((i) => i.owned || pinnedIds.includes(i.id) || includeCandidates);
  const pinned = pinnedIds.map((id) => all.find((i) => i.id === id)).filter(Boolean);
  if (!pool.length) return { engine, outfits: [], note: 'Add some clothes first.' };
  if (engine !== 'rules') {
    try {
      const outfits = await llmSuggest(engine, { pool, pinned, season, occasion, count });
      if (outfits.length) return { engine, outfits, note: null };
      return { engine: 'rules', outfits: rulesSuggest({ pool, pinned, season, occasion, count }), note: `${engine} returned no usable outfits; showing rule-based ones.` };
    } catch (e) {
      log('warn', `${engine} outfit ideas failed, used rules`, e.message);
      return { engine: 'rules', outfits: rulesSuggest({ pool, pinned, season, occasion, count }), note: `${engine} failed (${e.message.slice(0, 160)}); showing rule-based outfits.` };
    }
  }
  return { engine, outfits: rulesSuggest({ pool, pinned, season, occasion, count }), note: null };
}

// "I'm thinking of buying this — what does it go with?"
export async function evaluate({ engine = 'rules', itemId, season = currentSeason() }) {
  const item = Items.get(itemId);
  if (!item) throw new Error('Item not found');
  const owned = Items.all().filter((i) => i.owned && i.id !== item.id);
  const rules = rulesSuggest({ pool: [...owned, item], pinned: [item], season, count: 6 });
  const good = rules.filter((o) => o.score >= 0.65).length;
  const similar = owned.filter((o) => o.category === item.category && o.colors[0] && o.colors[0] === item.colors[0]);
  const slot = slotOf(item.category);
  const missing = [];
  if (slot === 'top' && !owned.some((i) => slotOf(i.category) === 'bottom')) missing.push('bottoms');
  if (slot !== 'shoes' && !owned.some((i) => slotOf(i.category) === 'shoes')) missing.push('shoes');
  const compatibleItems = owned.filter((o) => rules.some((r) => r.itemIds.includes(o.id))).map((o) => o.id);

  let verdict = good >= 4 ? 'Strong buy — it slots into many outfits.' : good >= 2 ? 'Decent fit — works with a handful of pieces.' : 'Weak fit — few of your current pieces pair well with it.';
  if (similar.length) verdict += ` You already own ${similar.length} similar ${item.category}${similar.length > 1 ? 's' : ''} in ${item.colors[0]}.`;
  if (missing.length) verdict += ` Your wardrobe has no ${missing.join(' / ')} to complete outfits.`;

  let advice = null, note = null;
  if (engine !== 'rules') {
    try {
      const j = await llm[engine](`You are a stylist. The user is considering buying: ${describe(item)}.
Their wardrobe:\n${owned.map(describe).join('\n')}\nIn at most 3 sentences, say whether it is worth buying and why, mentioning specific item ids it pairs with and any duplicates.
Reply ONLY JSON: {"advice":"..."}`);
      advice = j.advice;
    } catch (e) { log('warn', `${engine} advice failed, used rules`, e.message); note = `${engine} advice failed (${e.message.slice(0, 120)})`; }
  }
  return { item, verdict, advice, outfits: rules, goodOutfitCount: good, compatibleItemIds: compatibleItems, duplicates: similar.map((s) => s.id), note };
}
