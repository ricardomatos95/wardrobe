export const CATEGORIES = {
  tee: 'top', shirt: 'top', polo: 'top', sweater: 'top', hoodie: 'top', tank: 'top',
  jacket: 'outer', coat: 'outer', blazer: 'outer', vest: 'outer',
  jeans: 'bottom', trousers: 'bottom', shorts: 'bottom', skirt: 'bottom',
  dress: 'full',
  sneakers: 'shoes', shoes: 'shoes', boots: 'shoes', sandals: 'shoes',
  socks: 'socks',
  hat: 'accessory', scarf: 'accessory', belt: 'accessory', bag: 'accessory', accessory: 'accessory',
  other: 'accessory',
};
export const slotOf = (cat) => CATEGORIES[cat] || 'accessory';

export const NEUTRALS = new Set(['black', 'white', 'grey', 'navy', 'beige', 'cream', 'khaki', 'brown']);
export const STYLES = ['casual', 'smart-casual', 'formal', 'sporty', 'streetwear'];
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
export const MATERIALS = ['cotton', 'linen', 'wool', 'cashmere', 'merino', 'denim', 'leather', 'suede', 'silk', 'satin', 'polyester', 'nylon',
  'viscose', 'fleece', 'knit', 'corduroy', 'tweed', 'down', 'canvas', 'mesh', 'jersey', 'synthetic', 'blend'];
// Best guess from the product title (e.g. "Merino wool crew neck"), or '' when nothing matches.
export function guessMaterial(title = '') {
  const t = String(title).toLowerCase();
  const order = ['cashmere', 'merino', 'wool', 'linen', 'denim', 'suede', 'leather', 'silk', 'satin', 'corduroy', 'tweed', 'fleece', 'down', 'canvas', 'mesh', 'jersey', 'viscose', 'polyester', 'nylon', 'cotton', 'knit'];
  return order.find((m) => new RegExp(`\\b${m}`).test(t)) || (/\bjeans?\b/.test(t) ? 'denim' : '');
}

const KEYWORDS = [
  [/t-?shirt|\btee\b|tshirt/i, 'tee'], [/polo/i, 'polo'], [/hood|sweatshirt/i, 'hoodie'],
  [/sweater|jumper|cardigan|knit|pullover/i, 'sweater'], [/shirt|blouse|oxford/i, 'shirt'], [/tank|vest top/i, 'tank'],
  [/blazer/i, 'blazer'], [/parka|coat|overcoat|trench|puffer/i, 'coat'], [/jacket|bomber|windbreaker|anorak|fleece/i, 'jacket'],
  [/jean|denim/i, 'jeans'], [/chino|trouser|pant|jogger|cargo/i, 'trousers'], [/short/i, 'shorts'], [/skirt/i, 'skirt'], [/dress/i, 'dress'],
  [/sneaker|trainer|runner/i, 'sneakers'], [/boot/i, 'boots'], [/sandal|slide|flip/i, 'sandals'], [/loafer|derby|oxford shoe|shoe/i, 'shoes'],
  [/sock/i, 'socks'], [/cap\b|hat|beanie/i, 'hat'], [/scarf/i, 'scarf'], [/belt/i, 'belt'], [/bag|backpack/i, 'bag'],
];
export function guessCategory(text) {
  for (const [re, c] of KEYWORDS) if (re.test(text || '')) return c;
  return 'other';
}
export function defaultSeasons(cat) {
  if (['coat', 'sweater', 'boots', 'scarf', 'hoodie'].includes(cat)) return ['autumn', 'winter'];
  if (['shorts', 'tank', 'sandals'].includes(cat)) return ['spring', 'summer'];
  return SEASONS;
}
export function defaultFormality(cat) {
  if (['blazer', 'shirt', 'trousers', 'shoes'].includes(cat)) return 3;
  if (['hoodie', 'sneakers', 'tee', 'shorts', 'jeans', 'tank', 'sandals'].includes(cat)) return 2;
  return 2;
}
