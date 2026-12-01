const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (url, opts = {}) => {
  const r = await fetch(url, opts.body && !(opts.body instanceof FormData) ? { ...opts, headers: { 'content-type': 'application/json' }, body: JSON.stringify(opts.body) } : opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};

const SLOT = { tee: 'top', shirt: 'top', polo: 'top', sweater: 'top', hoodie: 'top', tank: 'top', jacket: 'outer', coat: 'outer', blazer: 'outer', vest: 'outer',
  jeans: 'bottom', trousers: 'bottom', shorts: 'bottom', skirt: 'bottom', dress: 'full', sneakers: 'shoes', shoes: 'shoes', boots: 'shoes', sandals: 'shoes', socks: 'socks' };
const slotOf = (c) => SLOT[c] || 'accessory';
const CATS = Object.keys(SLOT).concat(['hat', 'scarf', 'belt', 'bag', 'accessory', 'other']);
const CHIPS = [['all', 'All'], ['top', 'Tops'], ['bottom', 'Bottoms'], ['outer', 'Coats & jackets'], ['shoes', 'Shoes'], ['socks', 'Socks'], ['accessory', 'Accessories'], ['full', 'Dresses']];
const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const COLORHEX = { black: '#151515', white: '#f5f5f5', grey: '#8a8a8a', navy: '#19235a', blue: '#285ac8', lightblue: '#96bee9', red: '#be1e28', burgundy: '#6e192d', pink: '#eb96af', orange: '#eb781e', yellow: '#f0c828', green: '#28824a', olive: '#6e7332', teal: '#1e8282', purple: '#6e3c96', brown: '#6e4628', beige: '#d7c3a0', cream: '#f0e8d2', khaki: '#aa9b64' };

const S = { items: [], tab: 'wardrobe', chip: 'all', sel: [], status: null, ideas: null, evalRes: null, saved: [], occasion: '', season: '', pinned: null, tryUrl: null, dest: 'owned', view: 'preview', faceV: 0, cutV: {} };
const byId = (id) => S.items.find((i) => i.id === id);

function msg(el, text, err) { el.hidden = !text; el.textContent = text || ''; el.classList.toggle('err', !!err); }
const flash = (t, e) => msg($('#msg'), t, e);
const MATERIALS = ['cotton', 'linen', 'wool', 'cashmere', 'merino', 'denim', 'leather', 'suede', 'silk', 'satin', 'polyester', 'nylon', 'viscose', 'fleece', 'knit', 'corduroy', 'tweed', 'down', 'canvas', 'mesh', 'jersey', 'synthetic', 'blend'];
// After adding: if no material was found, say so with a button that opens a quick picker.
function askMaterial(item) {
  if (!item || item.material) return;
  const el = $('#msg'); el.hidden = false;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'linkbtn'; b.textContent = 'Set material';
  b.onclick = () => openEditor(item.id, true);
  el.append(' · Material not detected. ', b);
}

// ---------- loading
async function load() {
  [S.status, S.items, S.saved] = await Promise.all([api('/api/status'), api('/api/items'), api('/api/outfits')]);
  if (!S.season) S.season = S.status.season;
  S.sel = S.sel.filter((id) => byId(id));
  render();
}

function renderEngines() {
  const fill = (id, kind, label) => {
    const el = $(id), cur = S.status.engines[kind];
    el.innerHTML = S.status.options[kind].map((o) => `<option value="${o}" ${o === cur ? 'selected' : ''}>${label[o] || o}</option>`).join('');
  };
  fill('#brain', 'brain', { rules: 'Rules (no AI)', 'claude-cli': 'Claude (subscription)', 'gemini-cli': 'Gemini (subscription)', claude: 'Claude (API key)', gemini: 'Gemini (API key)', ollama: 'Ollama (local)' });
  fill('#tryon', 'tryon', { mock: 'Preview only', 'gemini-cli': 'Gemini (subscription, experimental)', gemini: 'Gemini (API key)', ollama: 'Ollama (local)' });
}

const isOwned = () => S.dest === 'owned';
const destName = (owned) => (owned ? 'My wardrobe' : 'Considering');
function renderDest() {
  document.querySelectorAll('#dest [data-dest]').forEach((b) => { const on = b.dataset.dest === S.dest; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
  $('#dropTo').innerHTML = `New items go to <b>${destName(isOwned())}</b>`;
}

function render() {
  renderEngines();
  const owned = S.items.filter((i) => i.owned), wish = S.items.filter((i) => !i.owned);
  $('#cWardrobe').textContent = owned.length || ''; $('#cWish').textContent = wish.length || '';
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  renderDest();
  $('#chips').hidden = !['wardrobe', 'wishlist'].includes(S.tab);
  $('#chips').innerHTML = CHIPS.map(([k, l]) => `<button data-chip="${k}" class="${S.chip === k ? 'on' : ''}">${l}</button>`).join('');
  const p = $('#panel');
  if (S.tab === 'wardrobe') p.innerHTML = grid(owned, 'Paste a link above to add your first item.');
  else if (S.tab === 'wishlist') p.innerHTML = wishPanel(wish);
  else if (S.tab === 'suggest') p.innerHTML = ideasPanel();
  else p.innerHTML = savedPanel();
  renderRight();
}

// ---------- left panels
function itemCard(i, extra = '') {
  const dots = i.colors.map((c) => `<span class="dot" style="background:${COLORHEX[c] || '#ccc'}"></span>`).join('');
  return `<div class="item ${S.sel.includes(i.id) ? 'sel' : ''}" data-item="${i.id}" title="${esc(i.title)}">
    <img src="${i.imageUrl}" loading="lazy" alt="">
    ${i.owned ? '' : '<span class="badge">Considering</span>'}
    <div class="tools"><button data-act="pin" title="Outfits with this">✦</button><button data-act="move" title="${i.owned ? 'Move to Considering' : 'I own it: move to My wardrobe'}">⇄</button>${i.url ? `<a class="shop" data-act="shop" href="${esc(i.url)}" target="_blank" rel="noopener" title="Open shop page">↗</a>` : ''}<button data-act="edit" title="Edit">✎</button><button data-act="del" title="Delete">✕</button></div>
    <div class="meta">${dots}${esc(i.category)}${i.material ? ' · ' + esc(i.material) : ''}${i.brand ? ' · ' + esc(i.brand) : ''}${i.price && i.owned ? ` · <span class="price">${esc(i.price)}</span>` : ''}</div>${extra}</div>`;
}
function grid(list, empty) {
  const f = list.filter((i) => S.chip === 'all' || slotOf(i.category) === S.chip);
  return f.length ? `<div class="grid">${f.map((i) => itemCard(i)).join('')}</div>` : `<div class="empty">${f.length || !list.length ? empty : 'Nothing in this category yet.'}</div>`;
}
function outfitCard(o, i) {
  const items = o.itemIds.map(byId).filter(Boolean);
  return `<div class="outfit" data-outfit="${i}"><span class="score">${Math.round(o.score * 100)}% match</span><strong>${esc(o.name || 'Outfit')}</strong>
    <div class="strip" style="margin-top:6px">${items.map((it) => `<img src="${it.imageUrl}" alt="">`).join('')}</div>
    ${o.reason ? `<div class="why">${esc(o.reason)}</div>` : ''}</div>`;
}
function wishPanel(wish) {
  const ev = S.evalRes;
  let top = `<div class="verdict">Choose <em>Add to: Considering</em> and add an image or link, then press <strong>Does it fit?</strong> to see how it works with what you own.</div>`;
  if (ev) top = `<div class="verdict"><strong>${esc(ev.verdict)}</strong>${ev.advice ? `<p>${esc(ev.advice)}</p>` : ''}${ev.note ? `<p class="why">${esc(ev.note)}</p>` : ''}
    <p class="why">Works in ${ev.goodOutfitCount} strong outfit${ev.goodOutfitCount === 1 ? '' : 's'}.</p></div>${ev.outfits.map((o, i) => outfitCard(o, i)).join('') || '<div class="empty">No complete outfit possible yet.</div>'}`;
  const cards = wish.filter((i) => S.chip === 'all' || slotOf(i.category) === S.chip).map((i) => itemCard(i, `${i.price ? `<div class="pline">${esc(i.price)}</div>` : ''}<div class="wishrow"><button data-act="eval" class="fit">Does it fit?</button>${i.url ? `<a class="shop" data-act="shop" href="${esc(i.url)}" target="_blank" rel="noopener" title="Open shop page">Shop ↗</a>` : '<button data-act="link" title="Add the shop link">+ Link</button>'}<button data-act="own" title="I bought it: move to My wardrobe">✓ Bought</button></div>`)).join('');
  return `${top}<div class="grid" style="margin-top:12px">${cards}</div>`;
}
function ideasPanel() {
  const pin = S.pinned && byId(S.pinned);
  const sel = (id, opts, cur) => `<select id="${id}">${opts.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const bar = `<div class="toolbar">${sel('occasion', [['', 'Any occasion'], ['casual', 'Casual'], ['smart', 'Smart'], ['formal', 'Formal']], S.occasion)}
    ${sel('season', SEASONS.map((s) => [s, s]), S.season)}<button class="primary" id="goSuggest">Suggest outfits</button>
    ${pin ? `<span class="chip" style="background:var(--acc2);padding:3px 10px;border-radius:99px">Built around: ${esc(pin.category)} <a href="#" id="unpin">✕</a></span>` : ''}</div>`;
  const r = S.ideas;
  if (!r) return bar + '<div class="empty">Press "Suggest outfits". Hover an item in your wardrobe and press ✦ to build around it.</div>';
  return bar + (r.note ? `<div class="msg">${esc(r.note)}</div>` : '') + `<div class="why" style="margin-bottom:8px">Engine: ${esc(r.engine)}</div>` +
    (r.outfits.map((o, i) => outfitCard(o, i)).join('') || '<div class="empty">No outfits yet — add tops, bottoms and shoes.</div>');
}
function savedPanel() {
  if (!S.saved.length) return '<div class="empty">No saved outfits yet.</div>';
  return S.saved.map((o, i) => { const items = o.item_ids.map(byId).filter(Boolean);
    return `<div class="outfit" data-saved="${i}"><button class="ghost" data-act="delsaved" style="float:right;padding:2px 8px">✕</button><strong>${esc(o.name)}</strong>
      <div class="strip" style="margin-top:6px">${items.map((it) => `<img src="${it.imageUrl}" alt="">`).join('')}</div></div>`; }).join('');
}

// ---------- right pane
// ---------- cork board (Quick preview): magazine cut-outs pinned on cork; move, resize, rotate, zoom, pan
// Starting layout = same boxes as server/board.js (fractions of a 3:4 board: x, y, w, h, layer).
const BOARD = {
  outer: [0.08, 0.15, 0.50, 0.42, 1], bottom: [0.28, 0.50, 0.44, 0.36, 2], top: [0.36, 0.16, 0.48, 0.40, 3],
  full: [0.22, 0.15, 0.56, 0.66, 3], socks: [0.70, 0.86, 0.16, 0.12, 4], shoes: [0.28, 0.85, 0.40, 0.14, 4],
};
const HEAD = [0.425, 0.012, 0.15, 0.1125];
const WORLD = { w: 1000, h: 1333 };
const tilt = (id) => (((id * 2654435761) >>> 0) % 900) / 100 - 4.5; // small, stable tilt per item
const LKEY = 'wardrobe.board.v1';
const layoutStore = {
  get() { try { return JSON.parse(localStorage.getItem(LKEY)) || {}; } catch { return {}; } },
  set(v) { try { localStorage.setItem(LKEY, JSON.stringify(v)); } catch { /* storage off: layout lasts until reload */ } },
};
const CB = { layout: layoutStore.get(), zoom: 1, panX: 0, panY: 0, sel: null, z: 10, fitted: false, nodes: new Map(), drag: null };
CB.z = Math.max(10, ...Object.values(CB.layout).map((l) => l.z || 0)) + 1;

function defaultPlace(key, item, accIndex) {
  // auto: still in its starting place, so it is sized to fit its box once the image's shape is known.
  if (key === 'face') { const [x, y, w, h] = HEAD; return { x: (x + w / 2) * WORLD.w, y: (y + h / 2) * WORLD.h + 20, w: w * WORLD.w * 1.15, r: -2, z: 6, auto: true, bw: w * WORLD.w * 1.25, bh: h * WORLD.h * 1.6 }; }
  const slot = slotOf(item.category);
  const b = slot === 'accessory' || !BOARD[slot] ? [0.80, 0.16 + accIndex * 0.17, 0.18, 0.15, 5] : BOARD[slot];
  return { x: (b[0] + b[2] / 2) * WORLD.w, y: (b[1] + b[3] / 2) * WORLD.h, w: b[2] * WORLD.w * 0.95, r: tilt(item.id), z: b[4], auto: true, bw: b[2] * WORLD.w, bh: b[3] * WORLD.h };
}

function ensureBoard() {
  const board = $('#board');
  if ($('#world')) return board;
  board.classList.add('cork');
  board.innerHTML = `<div id="world" class="world"></div>
    <div class="zoombar" title="Drag pieces to move them. Select one for resize (corner) and rotate (top) handles. Scroll to pan, ⌘ + scroll or pinch to zoom.">
      <button type="button" data-z="out" title="Zoom out">−</button><button type="button" data-z="fit" id="zoomPct" title="Fit the board">100%</button><button type="button" data-z="in" title="Zoom in">+</button>
      <button type="button" data-z="tidy" title="Put all pieces back in their starting places">Tidy up</button></div>`;
  board.addEventListener('pointerdown', boardDown);
  board.addEventListener('pointermove', boardMove);
  board.addEventListener('pointerup', boardUp);
  board.addEventListener('pointercancel', boardUp);
  board.addEventListener('wheel', boardWheel, { passive: false });
  board.querySelector('.zoombar').addEventListener('click', (e) => {
    const z = e.target.closest('[data-z]')?.dataset.z; if (!z) return;
    const r = board.getBoundingClientRect();
    if (z === 'in') zoomAt(1.25, r.width / 2, r.height / 2);
    if (z === 'out') zoomAt(0.8, r.width / 2, r.height / 2);
    if (z === 'fit') fitBoard();
    if (z === 'tidy') { for (const k of CB.nodes.keys()) delete CB.layout[k]; layoutStore.set(CB.layout); renderBoard(S.sel.map(byId).filter(Boolean), true); fitBoard(); }
  });
  return board;
}

function placePiece(el, L) {
  el.style.left = `${L.x}px`; el.style.top = `${L.y}px`; el.style.width = `${L.w}px`;
  el.style.transform = `translate(-50%, -50%) rotate(${L.r}deg)`; el.style.zIndex = L.z || 1;
}
function applyView() {
  const w = $('#world'); if (!w) return;
  w.style.transform = `translate(${CB.panX}px, ${CB.panY}px) scale(${CB.zoom})`;
  w.style.setProperty('--inv', 1 / CB.zoom); // keeps handles the same size on screen at any zoom
  const b = $('#board'); b.style.backgroundPosition = `${CB.panX}px ${CB.panY}px`;
  b.style.setProperty('--cork', `${CB.zoom}`);
  const pct = $('#zoomPct'); if (pct) pct.textContent = `${Math.round(CB.zoom * 100)}%`;
}
function fitBoard() {
  const r = $('#board').getBoundingClientRect(); if (!r.width) return false;
  CB.zoom = Math.min(r.width / WORLD.w, r.height / WORLD.h) * 0.94;
  CB.panX = (r.width - WORLD.w * CB.zoom) / 2; CB.panY = (r.height - WORLD.h * CB.zoom) / 2;
  applyView(); return true;
}
function zoomAt(f, cx, cy) {
  const z = Math.min(4, Math.max(0.15, CB.zoom * f)), k = z / CB.zoom;
  CB.panX = cx - (cx - CB.panX) * k; CB.panY = cy - (cy - CB.panY) * k; CB.zoom = z; applyView();
}
function selectPiece(k) { CB.sel = k; for (const [key, el] of CB.nodes) el.classList.toggle('sel', key === k); }

function renderBoard(items, force = false) {
  ensureBoard();
  const want = new Map();
  if (S.status.hasMe) want.set('face', null);
  for (const i of items) want.set(String(i.id), i);
  for (const [k, el] of CB.nodes) if (!want.has(k) || force) { el.remove(); CB.nodes.delete(k); }
  let acc = 0;
  for (const [k, it] of want) {
    let el = CB.nodes.get(k);
    if (!el) {
      el = document.createElement('div'); el.className = 'piece'; el.dataset.key = k;
      el.innerHTML = '<img class="ph" alt="" draggable="false"><img class="st" alt="" draggable="false" hidden><button type="button" class="setface" data-face>Set face</button><span class="pin"></span><span class="h h-rot" title="Rotate (Shift snaps to 15°)"></span><span class="h h-size" title="Resize"></span><span class="wait">cutting out…</span>';
      $('#world').append(el); CB.nodes.set(k, el);
    }
    const face = k === 'face';
    const src = face ? (S.status.hasFace ? `/api/me/face?style=sticker&v=${S.faceV}` : '') : `/api/cutout/${it.id}?style=sticker&v=${encodeURIComponent(it.image + ':' + it.category)}&r=${S.cutV[it.id] || 0}`;
    if (el.dataset.src !== src) {
      el.dataset.src = src;
      const st = el.querySelector('.st'), ph = el.querySelector('.ph');
      el.classList.toggle('noface', face && !src);
      st.alt = face ? 'You' : it.category; el.title = face ? 'You' : (it.title || it.category);
      if (src) {
        el.classList.add('loading'); ph.hidden = false; ph.src = face ? `/api/me/face?v=${S.faceV}` : it.imageUrl; st.hidden = true;
        st.onload = () => {
          st.hidden = false; ph.hidden = true; el.classList.remove('loading');
          const L = CB.layout[k];
          if (L?.auto && st.naturalWidth) { L.w = Math.min(L.bw, L.bh * st.naturalWidth / st.naturalHeight) * 0.97; placePiece(el, L); }
        };
        st.onerror = () => el.classList.remove('loading');
        st.src = src;
      }
    }
    const isAcc = !face && (slotOf(it.category) === 'accessory' || !BOARD[slotOf(it.category)]);
    if (!CB.layout[k]) CB.layout[k] = defaultPlace(k, it, isAcc ? acc : 0);
    if (isAcc) acc++;
    placePiece(el, CB.layout[k]);
    el.classList.toggle('sel', CB.sel === k);
  }
  if (!CB.fitted) CB.fitted = fitBoard();
}

function boardDown(e) {
  if (e.button !== 0 || e.target.closest('.zoombar') || e.target.closest('[data-face]')) return;
  const board = $('#board'), r = board.getBoundingClientRect(), pieceEl = e.target.closest('.piece');
  if (pieceEl) {
    const k = pieceEl.dataset.key, L = CB.layout[k];
    selectPiece(k); L.z = ++CB.z; L.auto = false; placePiece(pieceEl, L);
    const cx = r.left + CB.panX + L.x * CB.zoom, cy = r.top + CB.panY + L.y * CB.zoom;
    const mode = e.target.classList.contains('h-size') ? 'size' : e.target.classList.contains('h-rot') ? 'rot' : 'move';
    CB.drag = { mode, k, el: pieceEl, sx: e.clientX, sy: e.clientY, x0: L.x, y0: L.y, w0: L.w, r0: L.r, cx, cy,
      d0: Math.hypot(e.clientX - cx, e.clientY - cy) || 1, a0: Math.atan2(e.clientY - cy, e.clientX - cx), moved: false };
  } else {
    selectPiece(null);
    CB.drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, px: CB.panX, py: CB.panY, moved: false };
    board.classList.add('panning');
  }
  board.setPointerCapture(e.pointerId); e.preventDefault();
}
function boardMove(e) {
  const d = CB.drag; if (!d) return;
  const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
  if (Math.abs(dx) + Math.abs(dy) > 2) d.moved = true;
  if (d.mode === 'pan') { CB.panX = d.px + dx; CB.panY = d.py + dy; return applyView(); }
  const L = CB.layout[d.k];
  if (d.mode === 'move') { L.x = d.x0 + dx / CB.zoom; L.y = d.y0 + dy / CB.zoom; }
  if (d.mode === 'size') L.w = Math.min(2400, Math.max(40, d.w0 * Math.hypot(e.clientX - d.cx, e.clientY - d.cy) / d.d0));
  if (d.mode === 'rot') { let r = d.r0 + (Math.atan2(e.clientY - d.cy, e.clientX - d.cx) - d.a0) * 180 / Math.PI; if (e.shiftKey) r = Math.round(r / 15) * 15; L.r = r; }
  placePiece(d.el, L);
}
function boardUp() {
  const d = CB.drag; CB.drag = null; $('#board')?.classList.remove('panning');
  if (d && d.mode !== 'pan') layoutStore.set(CB.layout);
}
function boardWheel(e) {
  e.preventDefault();
  const r = $('#board').getBoundingClientRect();
  if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * (e.ctrlKey && !e.metaKey ? 0.01 : 0.0025)), e.clientX - r.left, e.clientY - r.top); // pinch sends ctrl
  else { CB.panX -= e.deltaX; CB.panY -= e.deltaY; applyView(); }
}
// Keys for the selected piece: arrows nudge (Shift = more), [ ] rotate, - = resize, Delete takes it off the outfit.
document.addEventListener('keydown', (e) => {
  if (S.view !== 'preview' || !CB.sel || e.target.closest?.('input, textarea, select, dialog')) return;
  const L = CB.layout[CB.sel], el = CB.nodes.get(CB.sel); if (!L || !el) return;
  const step = e.shiftKey ? 20 : 4;
  const act = { ArrowLeft: () => { L.x -= step; }, ArrowRight: () => { L.x += step; }, ArrowUp: () => { L.y -= step; }, ArrowDown: () => { L.y += step; },
    '[': () => { L.r -= 5; }, ']': () => { L.r += 5; }, '-': () => { L.w = Math.max(40, L.w / 1.1); }, '=': () => { L.w = Math.min(2400, L.w * 1.1); }, '+': () => { L.w = Math.min(2400, L.w * 1.1); },
    Escape: () => selectPiece(null),
    Delete: () => { if (CB.sel !== 'face') { const id = Number(CB.sel); selectPiece(null); toggle(id); } },
  }[e.key === 'Backspace' ? 'Delete' : e.key];
  if (!act) return;
  e.preventDefault(); act(); placePiece(el, L); layoutStore.set(CB.layout);
});

function renderRight() {
  const items = S.sel.map(byId).filter(Boolean);
  $('#current').innerHTML = items.map((i) => `<div class="chip" data-rm="${i.id}" title="Remove"><img src="${i.imageUrl}" alt="">${esc(i.category)} ✕</div>`).join('') || '<span class="why" style="color:var(--mute)">No items selected</span>';
  document.querySelectorAll('#viewTabs [data-view]').forEach((b) => { const on = b.dataset.view === S.view; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
  const photo = S.view === 'photo';
  $('#board').hidden = photo || !items.length;
  if (!photo && items.length) renderBoard(items);
  else if (!photo) selectPiece(null);
  const img = $('#result');
  img.hidden = !(photo && S.tryUrl); if (photo && S.tryUrl) img.src = S.tryUrl;
  $('#placeholder').hidden = photo ? !!S.tryUrl : items.length > 0;
  $('#phText').innerHTML = photo
    ? (items.length ? 'Press <strong>Dress me</strong> for a generated photo of you wearing these items.' : '<strong>Pick items on the left</strong>, then press <em>Dress me</em>.')
    : '<strong>Pick items on the left</strong> to see them together.';
  $('#noMe').hidden = S.status.hasMe;
  $('#dress').disabled = !items.length;
}

function toggle(id) {
  const it = byId(id); if (!it) return;
  if (S.sel.includes(id)) S.sel = S.sel.filter((x) => x !== id);
  else {
    const slot = slotOf(it.category);
    const clash = (o) => { const s = slotOf(byId(o).category); return s === slot && !['socks', 'accessory'].includes(slot) || (slot === 'full' && ['top', 'bottom'].includes(s)) || (s === 'full' && ['top', 'bottom'].includes(slot)); };
    S.sel = S.sel.filter((o) => !clash(o)); S.sel.push(id);
  }
  S.tryUrl = null; render();
}
const loadOutfit = (ids) => { S.sel = ids.filter(byId); S.tryUrl = null; render(); };

// ---------- actions
async function busy(on, text = 'Generating…') { $('#busy').hidden = !on; $('#busy span').textContent = text; }
async function dress() {
  msg($('#tryMsg'), '');
  if (!S.status.hasMe) return msg($('#tryMsg'), 'Upload your photo first (button "My photo").', true);
  $('#dress').disabled = true; busy(true, S.status.engines.tryon === 'mock' ? 'Composing preview…' : 'Generating image — this can take up to a minute…');
  S.view = 'photo'; renderRight();
  try { const r = await api('/api/tryon', { method: 'POST', body: { itemIds: S.sel } }); S.tryUrl = `${r.url}?t=${Date.now()}`; if (r.engine === 'mock') msg($('#tryMsg'), 'Preview only: choose Gemini or Ollama under "Try-on" to get a generated image of you wearing the outfit.'); }
  catch (e) { msg($('#tryMsg'), e.message, true); }
  busy(false); renderRight();
}

async function addByLink(e) {
  e.preventDefault(); const btn = $('#addBtn'); btn.disabled = true; btn.textContent = 'Adding…'; flash('');
  try {
    const owned = isOwned(); const r = await api('/api/items/import', { method: 'POST', body: { url: $('#addUrl').value, owned } });
    $('#addUrl').value = ''; await load(); S.tab = r.item.owned ? 'wardrobe' : 'wishlist'; render();
    flash(`Added ${r.item.title || r.item.category} to ${destName(r.item.owned)}${r.note ? ' — ' + r.note : ''}`); askMaterial(r.item);
  } catch (err) { flash(err.message, true); }
  btn.disabled = false; btn.textContent = 'Add link';
}
// ---------- shop links for items added from an image
function askLink(item, prefill = '') {
  const f = $('#linkAsk'); f.hidden = false; f.dataset.id = item.id;
  $('#linkAskImg').src = item.imageUrl || ''; $('#linkAskUrl').value = prefill;
  $('#linkAskUrl').focus();
}
const hideLinkAsk = () => { $('#linkAsk').hidden = true; delete $('#linkAsk').dataset.id; };
async function saveLink(id, url) {
  flash('Saving link and reading the shop page…');
  try { const r = await api(`/api/items/${id}/link`, { method: 'POST', body: { url } }); await load(); flash(`Shop link saved${r.note ? ' — ' + r.note : ''}`); askMaterial(r.item); return true; }
  catch (err) { flash(err.message, true); return false; }
}
// After an image is added: Considering items need a shop link, so use the one found on the page or ask for it.
async function afterImageAdd(item, hint) {
  if (item.owned) return;
  if (item.url) return saveLink(item.id, item.url);
  askLink(item, hint || '');
}
function linkFromHtml(html) {
  if (!html) return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const a = doc.querySelector('img')?.closest('a[href]') || doc.querySelector('a[href]');
  const href = a?.getAttribute('href');
  return href && /^https?:\/\//i.test(href) && !/\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(href) ? href : null;
}

async function addByFile(file, n = 1, total = 1, hint = null) {
  const owned = isOwned();
  const fd = new FormData(); fd.append('image', file); fd.append('owned', String(owned)); if (hint) fd.append('url', hint);
  flash(total > 1 ? `Adding image ${n} of ${total} to ${destName(owned)}…` : `Adding to ${destName(owned)}…`);
  try { const r = await api('/api/items/upload', { method: 'POST', body: fd }); await load(); S.tab = r.item.owned ? 'wardrobe' : 'wishlist'; render(); flash(`Added ${r.item.category} to ${destName(r.item.owned)}${r.note ? ' — ' + r.note : ''}`); askMaterial(r.item); return r.item; }
  catch (err) { flash(err.message, true); return null; }
}
async function addFiles(files, hint = null) {
  const imgs = [...files].filter((f) => f.type.startsWith('image/'));
  if (!imgs.length) return flash('That is not an image file.', true);
  let ok = 0, last = null;
  for (const [i, f] of imgs.entries()) { const it = await addByFile(f, i + 1, imgs.length, imgs.length === 1 ? hint : null); if (it) { ok++; last = it; } }
  if (imgs.length > 1) flash(`Added ${ok} of ${imgs.length} images to ${destName(isOwned())}.${last && !last.owned ? ' Use "+ Link" on each card to add its shop link.' : ''}`, ok < imgs.length);
  if (imgs.length > 1 && S.items.some((x) => !x.material)) $('#msg').append(' Items without a material show no material on the card: use ✎ to set it.');
  else if (last) await afterImageAdd(last, hint);
}

function openEditor(id, focusMaterial = false) {
  const i = byId(id), d = $('#editor');
  d.innerHTML = `<h3>Edit item</h3><label>Status</label><select id="eOwn"><option value="1" ${i.owned ? 'selected' : ''}>I own it (My wardrobe)</option><option value="0" ${i.owned ? '' : 'selected'}>Thinking about it (Considering)</option></select>
    <label>Shop link</label><input id="eUrl" type="url" value="${esc(i.url || '')}" placeholder="https://shop.example/product…">
    <label>Title</label><input id="eTitle" value="${esc(i.title)}">
    <label>Category</label><select id="eCat">${CATS.map((c) => `<option ${c === i.category ? 'selected' : ''}>${c}</option>`).join('')}</select>
    <label>Colours (comma separated)</label><input id="eCol" value="${esc(i.colors.join(', '))}">
    <label>Material ${i.material ? '' : '<small style="color:#8a5a1f">(not detected: type or pick one)</small>'}</label>
    <input id="eMat" list="matList" value="${esc(i.material || '')}" placeholder="e.g. cotton, wool, denim, leather">
    <datalist id="matList">${MATERIALS.map((m) => `<option value="${m}">`).join('')}</datalist>
    <label>Pattern</label><select id="ePat">${['solid', 'striped', 'checked', 'printed', 'textured'].map((c) => `<option ${c === i.pattern ? 'selected' : ''}>${c}</option>`).join('')}</select>
    <label>Style</label><select id="eSty">${['casual', 'smart-casual', 'formal', 'sporty', 'streetwear'].map((c) => `<option ${c === i.style ? 'selected' : ''}>${c}</option>`).join('')}</select>
    <label>Formality (1 casual – 5 formal)</label><input id="eFor" type="number" min="1" max="5" value="${i.formality}">
    <label>Seasons</label><div>${SEASONS.map((s) => `<label style="display:inline;margin-right:10px"><input type="checkbox" class="eSea" value="${s}" ${i.seasons.includes(s) ? 'checked' : ''} style="width:auto"> ${s}</label>`).join('')}</div>
    <div class="row"><button id="eRetag" class="ghost">Re-tag with AI</button><button id="eRecut" class="ghost" style="margin-right:auto" title="Cut the garment out of its photo again for Quick preview">Redo cut-out</button><button id="eCancel">Cancel</button><button id="eSave" class="primary">Save</button></div>`;
  $('#eRecut').onclick = async () => {
    $('#eRecut').disabled = true; $('#eRecut').textContent = 'Redoing…';
    await api(`/api/cutout/${id}`, { method: 'DELETE' }); S.cutV[id] = Date.now();
    d.close(); S.view = 'preview'; if (!S.sel.includes(id)) toggle(id); else renderRight();
    msg($('#tryMsg'), 'Cutting it out again… (the first AI cut-out of a session can take a little longer)');
  };
  d.showModal(); if (focusMaterial) $('#eMat').focus();
  $('#eCancel').onclick = () => d.close();
  $('#eRetag').onclick = async () => { $('#eRetag').textContent = '…'; try { await api(`/api/items/${id}/retag`, { method: 'POST', body: {} }); d.close(); await load(); } catch (e) { alert(e.message); } };
  $('#eSave').onclick = async () => {
    const url = $('#eUrl').value.trim();
    try { await api(`/api/items/${id}`, { method: 'PATCH', body: { url, title: $('#eTitle').value, category: $('#eCat').value, colors: $('#eCol').value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
      pattern: $('#ePat').value, material: $('#eMat').value.trim().toLowerCase(), style: $('#eSty').value, formality: Number($('#eFor').value) || 2, seasons: [...document.querySelectorAll('.eSea:checked')].map((c) => c.value), owned: $('#eOwn').value === '1' } }); }
    catch (e) { return alert(e.message); }
    d.close(); await load();
    if (url && url !== (i.url || '')) await saveLink(id, url); // fill empty name/brand/price from the page
  };
}

async function openLogs() {
  const d = $('#logs');
  d.innerHTML = `<h3>Logs</h3><p class="why">Newest at the bottom. Also saved in <code>data/logs/app.log</code> and printed in the Terminal running the app.</p>
    <pre id="logText">Loading…</pre>
    <div class="row"><button id="lCopy">Copy</button><button id="lRefresh">Refresh</button><button id="lClose" class="primary">Close</button></div>`;
  if (!d.open) d.showModal();
  const show = async () => {
    const txt = await (await fetch('/api/logs?n=400')).text();
    const pre = $('#logText');
    pre.innerHTML = txt ? txt.split('\n').map((l) => { const e = esc(l); return / ERROR /.test(l) ? `<span class="err">${e}</span>` : / WARN /.test(l) ? `<span class="warn">${e}</span>` : e; }).join('\n') : 'Nothing logged yet.';
    pre.scrollTop = pre.scrollHeight;
    return txt;
  };
  let txt = await show();
  $('#lRefresh').onclick = async () => { txt = await show(); };
  $('#lCopy').onclick = async () => { try { await navigator.clipboard.writeText(txt); $('#lCopy').textContent = 'Copied'; } catch { $('#lCopy').textContent = 'Copy failed'; } };
  $('#lClose').onclick = () => d.close();
}

function openFace() {
  if (!S.status.hasMe) return msg($('#tryMsg'), 'Add your photo first ("My photo"), then choose your face.', true);
  const d = $('#faceDlg');
  d.innerHTML = `<h3>Set your face</h3><p class="why">Drag a square around your face. It is used as the head in Quick preview.</p>
    <div class="facewrap" id="faceWrap"><img id="faceImg" src="/api/me?t=${Date.now()}" alt="Your photo" draggable="false"><div id="faceBox" hidden></div></div>
    <div class="row"><button id="fRemove" ${S.status.hasFace ? '' : 'hidden'}>Remove face</button><button id="fCancel">Cancel</button><button id="fSave" class="primary" disabled>Save</button></div>`;
  d.showModal();
  const wrap = $('#faceWrap'), box = $('#faceBox'), img = $('#faceImg');
  let start = null, sq = null;
  const pos = (e) => { const r = img.getBoundingClientRect(); return { x: Math.min(r.width, Math.max(0, e.clientX - r.left)), y: Math.min(r.height, Math.max(0, e.clientY - r.top)), r }; };
  wrap.onpointerdown = (e) => { start = pos(e); wrap.setPointerCapture(e.pointerId); };
  wrap.onpointermove = (e) => {
    if (!start) return;
    const p = pos(e), r = p.r;
    let side = Math.max(Math.abs(p.x - start.x), Math.abs(p.y - start.y));
    side = Math.min(side, p.x >= start.x ? r.width - start.x : start.x, p.y >= start.y ? r.height - start.y : start.y);
    const left = p.x >= start.x ? start.x : start.x - side, top = p.y >= start.y ? start.y : start.y - side;
    sq = { left, top, side, w: r.width, h: r.height };
    Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${side}px`, height: `${side}px` }); box.hidden = side < 4;
    $('#fSave').disabled = side < 12;
  };
  wrap.onpointerup = () => { start = null; };
  $('#fCancel').onclick = () => d.close();
  $('#fRemove').onclick = async () => { await api('/api/me/face', { method: 'DELETE' }); S.faceV = Date.now(); d.close(); await load(); };
  $('#fSave').onclick = async () => {
    try { await api('/api/me/face', { method: 'POST', body: { x: sq.left / sq.w, y: sq.top / sq.h, size: sq.side / sq.w } }); }
    catch (e) { return alert(e.message); }
    S.faceV = Date.now(); d.close(); await load();
  };
}

function openSettings() {
  const k = S.status.keys, d = $('#settings');
  d.innerHTML = `<h3>Settings</h3>
    <p class="why">API keys live in the <code>.env</code> file next to the app. Status: Gemini ${k.gemini ? '✅' : '❌ not set'} · Claude ${k.anthropic ? '✅' : '❌ not set'}</p>
    <label>Ollama vision model (tagging + stylist)</label><input id="sV" type="text" value="${esc(k.ollamaVisionModel)}" placeholder="qwen2.5vl:7b">
    <label>Ollama image model (try-on, experimental)</label><input id="sI" type="text" value="${esc(k.ollamaImageModel)}" placeholder="leave empty if you have none">
    <div class="row"><button id="sCancel">Close</button><button id="sSave" class="primary">Save</button></div>`;
  d.showModal(); $('#sCancel').onclick = () => d.close();
  $('#sSave').onclick = async () => { await api('/api/settings', { method: 'PUT', body: { ollama_vision_model: $('#sV').value, ollama_image_model: $('#sI').value } }); d.close(); await load(); };
}

async function suggestNow(pinnedIds = S.pinned ? [S.pinned] : []) {
  S.tab = 'suggest'; S.ideas = { engine: '…', outfits: [], note: 'Thinking…' }; render();
  try { S.ideas = await api('/api/suggest', { method: 'POST', body: { pinnedIds, season: S.season, occasion: S.occasion || undefined } }); }
  catch (e) { S.ideas = { engine: '', outfits: [], note: e.message }; }
  render();
}
async function evaluateNow(id) {
  S.evalRes = { verdict: 'Checking…', outfits: [], goodOutfitCount: 0 }; render();
  try { S.evalRes = await api('/api/evaluate', { method: 'POST', body: { itemId: id, season: S.season } }); S.evalRes.itemId = id; }
  catch (e) { S.evalRes = { verdict: e.message, outfits: [], goodOutfitCount: 0 }; }
  render();
}

// ---------- events
document.addEventListener('click', async (e) => {
  const t = e.target;
  const tab = t.closest('[data-tab]'); if (tab) { S.tab = tab.dataset.tab; if (S.tab === 'wardrobe') S.dest = 'owned'; if (S.tab === 'wishlist') S.dest = 'wish'; return render(); }
  const chip = t.closest('[data-chip]'); if (chip) { S.chip = chip.dataset.chip; return render(); }
  const rm = t.closest('[data-rm]'); if (rm) return toggle(Number(rm.dataset.rm));
  const act = t.closest('[data-act]'), card = t.closest('[data-item]');
  if (act && card) {
    e.stopPropagation(); const id = Number(card.dataset.item);
    if (act.dataset.act === 'edit') return openEditor(id);
    if (act.dataset.act === 'del') { if (confirm('Delete this item?')) { await api(`/api/items/${id}`, { method: 'DELETE' }); await load(); } return; }
    if (act.dataset.act === 'pin') { S.pinned = id; return suggestNow([id]); }
    if (act.dataset.act === 'eval') { S.sel = [id]; return evaluateNow(id); }
    if (act.dataset.act === 'shop') return; // let the link open in a new tab
    if (act.dataset.act === 'link') { const it = byId(id); return askLink(it, it.url || ''); }
    if (act.dataset.act === 'move') { const it = byId(id); await api(`/api/items/${id}`, { method: 'PATCH', body: { owned: !it.owned } }); await load(); flash(`Moved to ${destName(!it.owned)}.`); return; }
    if (act.dataset.act === 'own') { await api(`/api/items/${id}`, { method: 'PATCH', body: { owned: true } }); await load(); return; }
  }
  if (act?.dataset.act === 'delsaved') { e.stopPropagation(); const o = S.saved[Number(t.closest('[data-saved]').dataset.saved)]; await api(`/api/outfits/${o.id}`, { method: 'DELETE' }); await load(); return; }
  if (card) return toggle(Number(card.dataset.item));
  const of = t.closest('[data-outfit]');
  if (of) { const list = S.tab === 'wishlist' ? S.evalRes?.outfits : S.ideas?.outfits; const o = list?.[Number(of.dataset.outfit)]; if (o) loadOutfit([...o.itemIds, ...(o.sockId ? [o.sockId] : [])]); return; }
  const sv = t.closest('[data-saved]'); if (sv) return loadOutfit(S.saved[Number(sv.dataset.saved)].item_ids);
  if (t.id === 'goSuggest') { S.occasion = $('#occasion').value; S.season = $('#season').value; return suggestNow(); }
  if (t.id === 'unpin') { e.preventDefault(); S.pinned = null; return render(); }
});
$('#addForm').addEventListener('submit', addByLink);
$('#addFile').addEventListener('change', async (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) await addFiles(fs); });
document.querySelectorAll('#dest [data-dest]').forEach((b) => { b.onclick = () => { S.dest = b.dataset.dest; renderDest(); }; });

// Drop box: click to choose, drag and drop, or focus + ⌘V
const drop = $('#drop');
drop.addEventListener('click', (e) => { if (e.target.id !== 'addFile' && !e.target.closest('#pasteItem')) $('#addFile').click(); });
drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#addFile').click(); } });
const dropUrl = (dt) => {
  const uri = (dt.getData('text/uri-list') || '').split('\n').find((l) => /^https?:\/\//i.test(l.trim()));
  return imageUrlFromHtml(dt.getData('text/html')) || (uri && uri.trim()) || null;
};
function dropTarget(el, onFiles, onUrl) {
  let depth = 0;
  el.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; el.classList.add('over'); });
  el.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  el.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; el.classList.remove('over'); } });
  el.addEventListener('drop', (e) => {
    e.preventDefault(); depth = 0; el.classList.remove('over');
    const files = [...e.dataTransfer.files];
    const hint = linkFromHtml(e.dataTransfer.getData('text/html'));
    if (files.length) return onFiles(files, hint);
    const url = dropUrl(e.dataTransfer);
    if (url && onUrl) return onUrl(url, hint);
    (onUrl ? flash : (m) => msg($('#tryMsg'), m, true))('Could not read that. Drag an image file, or right-click the image, Copy Image, and paste.', true);
  });
}
dropTarget(drop, addFiles, addPastedUrl);
dropTarget($('#stage'), (files) => { const f = files.find((x) => x.type.startsWith('image/')); return f ? setMe(f, 'dropped') : msg($('#tryMsg'), 'That is not an image file.', true); });
// Stop the browser opening a file dropped anywhere else on the page
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());
// how: 'dropped' / 'pasted' onto the right side, where it is easy to do by accident, so confirm before replacing.
async function setMe(file, how = '') {
  if (how && S.status.hasMe && !confirm(`Replace your photo with the image you ${how} on the right side?\n\n(To add clothes, use the drop box on the left.)`)) return msg($('#tryMsg'), 'Kept your current photo.');
  const fd = new FormData(); fd.append('photo', file);
  msg($('#tryMsg'), 'Saving photo…');
  try { await api('/api/me', { method: 'POST', body: fd }); S.tryUrl = null; await load(); msg($('#tryMsg'), 'Photo saved. Press "Dress me".'); } catch (err) { msg($('#tryMsg'), err.message, true); }
}
$('#meFile').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) await setMe(f); e.target.value = ''; });

// ---------- paste images (⌘V / Ctrl+V, or the Paste buttons)
const asFile = (blob, type) => new File([blob], `pasted.${(type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type });
function imageFromPaste(dt) {
  for (const it of dt?.items || []) if (it.kind === 'file' && it.type.startsWith('image/')) { const f = it.getAsFile(); if (f) return asFile(f, it.type); }
  return null;
}
function imageUrlFromHtml(html) {
  const src = html && new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.getAttribute('src');
  return src && /^https?:\/\//i.test(src) ? src : null;
}
async function readClipboard() {
  if (!navigator.clipboard?.read) throw new Error('This browser cannot read images from a button. Click the page and press ⌘V instead.');
  const items = await navigator.clipboard.read();
  const htmlOf = async (it) => (it.types.includes('text/html') ? (await it.getType('text/html')).text() : '');
  for (const it of items) { const type = it.types.find((t) => t.startsWith('image/')); if (type) return { file: asFile(await it.getType(type), type), hint: linkFromHtml(await htmlOf(it)) }; }
  for (const it of items) if (it.types.includes('text/html')) { const url = imageUrlFromHtml(await (await it.getType('text/html')).text()); if (url) return { url }; }
  return {};
}
async function addPastedUrl(url, hint = null) {
  flash(`Adding to ${destName(isOwned())}…`);
  try {
    const r = await api('/api/items/import', { method: 'POST', body: { url, owned: isOwned(), pageUrl: hint || undefined } }); await load(); S.tab = r.item.owned ? 'wardrobe' : 'wishlist'; render();
    flash(`Added ${r.item.title || r.item.category} to ${destName(r.item.owned)}${r.note ? ' — ' + r.note : ''}`); askMaterial(r.item);
    if (!r.item.owned && (hint || !r.item.url)) await afterImageAdd(r.item, hint);
  } catch (err) { flash(err.message, true); }
}
async function pasteTo(target, got) {
  if (got.file) return target === 'me' ? setMe(got.file, got.how || '') : addFiles([got.file], got.hint);
  if (got.url && target === 'item') return addPastedUrl(got.url, got.hint);
  const m = 'No image on the clipboard. Right-click an image and choose "Copy Image" (or take a screenshot with ⌘⇧⌃4), then paste.';
  return target === 'me' ? msg($('#tryMsg'), m, true) : flash(m, true);
}
let overRight = false;
$('#right').addEventListener('mouseenter', () => { overRight = true; });
$('#right').addEventListener('mouseleave', () => { overRight = false; });
document.addEventListener('paste', (e) => {
  if (e.target.closest?.('dialog')) return;
  const file = imageFromPaste(e.clipboardData);
  const html = e.clipboardData?.getData('text/html');
  const url = !file && !e.target.closest?.('input, textarea') ? imageUrlFromHtml(html) : null;
  if (!file && !url) return; // plain text: normal paste (e.g. a shop link into the box)
  e.preventDefault();
  pasteTo(overRight ? 'me' : 'item', { file, url, hint: linkFromHtml(html), how: 'pasted' });
});
for (const [id, target] of [['#pasteItem', 'item'], ['#pasteMe', 'me']]) $(id).onclick = async (e) => {
  e.preventDefault(); e.stopPropagation();
  try { await pasteTo(target, await readClipboard()); }
  catch (err) { const m = err.name === 'NotAllowedError' ? 'Clipboard access was blocked. Press ⌘V instead.' : err.message; target === 'me' ? msg($('#tryMsg'), m, true) : flash(m, true); }
};
$('#linkAsk').addEventListener('submit', async (e) => {
  e.preventDefault(); const id = Number($('#linkAsk').dataset.id), url = $('#linkAskUrl').value.trim();
  if (await saveLink(id, url)) hideLinkAsk();
});
$('#linkAskSkip').onclick = hideLinkAsk;
$('#dress').onclick = dress;
$('#clearSel').onclick = () => { S.sel = []; S.tryUrl = null; render(); };
$('#saveOutfit').onclick = async () => { if (!S.sel.length) return; const name = prompt('Name this outfit', 'My outfit'); if (!name) return; await api('/api/outfits', { method: 'POST', body: { name, itemIds: S.sel } }); await load(); };
$('#settingsBtn').onclick = openSettings;
$('#logsBtn').onclick = openLogs;
$('#faceBtn').onclick = openFace;
document.querySelectorAll('#viewTabs [data-view]').forEach((b) => { b.onclick = () => { S.view = b.dataset.view; renderRight(); }; });
$('#board').addEventListener('click', (e) => { if (e.target.closest('[data-face]')) openFace(); });
for (const [id, kind] of [['#brain', 'brain'], ['#tryon', 'tryon']]) $(id).onchange = async (e) => { await api('/api/settings', { method: 'PUT', body: { [kind]: e.target.value } }); await load(); };

load().catch((e) => flash(e.message, true));
