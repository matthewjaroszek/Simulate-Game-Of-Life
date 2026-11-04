import { key, kx, ky, step, hashCells, bbox, parseRLE, toRLE } from './life.js';
import { Tracker, TYPE_LABEL } from './objects.js';
import { PATTERNS } from './patterns.js';
import { openReport, closeReport, initReport } from './report.js';

// ---- Tunable settings ----
const HISTORY_LIMIT = 500;      // how many generations "step back" can undo
const HASH_WINDOW = 5000;       // generations kept for exact cycle detection
const UNTIL_STABLE_CAP = 100000;
const SHIP_STABLE_GENS = 200;   // all objects classified for this long (with spaceships) = settled
const FRAME_BUDGET_MS = 28;

const $ = (id) => document.getElementById(id);
const COLORS = { cell: '#e4e8e1', still: '#7cc7ff', osc: '#ffb35c', ship: '#ff6f91', active: '#e4e8e1', bg: '#0e110f', grid: '#1a201c', focus: '#c8f26b' };

// ---------------- State ----------------
export const S = {
  cells: new Set(), gen: 0, hist: [], hashes: new Map(), hashQ: [], heat: new Map(), pop: [],
  peak: { pop: 0, gen: 0 }, start: null, began: false, cycle: null, editedMidRun: false,
  tracker: new Tracker(),
};
let playing = false, untilStable = false, runTarget = null, gps = 10, acc = 0;
let tool = 'draw', heatMode = false, colorTypes = false, showGrid = true;
let focusId = null, focusDim = true, focusFollow = true;
let stamp = { pts: parseRLE(PATTERNS[0].rle), name: PATTERNS[0].name };

// ---------------- Canvas / camera ----------------
const cv = $('board'), ctx = cv.getContext('2d');
const mm = $('minimap'), mctx = mm.getContext('2d');
const cam = { x: 0, y: 0, z: 12 };
let W = 0, H = 0, dpr = 1;
function resize() {
  dpr = window.devicePixelRatio || 1;
  const r = cv.getBoundingClientRect();
  W = r.width; H = r.height;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const m = mm.getBoundingClientRect();
  mm.width = Math.round(m.width * dpr); mm.height = Math.round(m.height * dpr);
}
window.addEventListener('resize', resize);
const toCell = (sx, sy) => [Math.floor((sx - W / 2) / cam.z + cam.x), Math.floor((sy - H / 2) / cam.z + cam.y)];
function zoomAt(sx, sy, f) {
  const wx = (sx - W / 2) / cam.z + cam.x, wy = (sy - H / 2) / cam.z + cam.y;
  cam.z = Math.min(64, Math.max(0.05, cam.z * f));
  cam.x = wx - (sx - W / 2) / cam.z; cam.y = wy - (sy - H / 2) / cam.z;
}
function fitTo(bb, pad = 4) {
  if (!bb) { cam.x = 0; cam.y = 0; cam.z = 12; return; }
  const w = bb.x1 - bb.x0 + 1 + pad * 2, h = bb.y1 - bb.y0 + 1 + pad * 2;
  cam.z = Math.min(48, Math.max(0.05, Math.min(W / w, H / h)));
  cam.x = (bb.x0 + bb.x1 + 1) / 2; cam.y = (bb.y0 + bb.y1 + 1) / 2;
}
function heatBBox() {
  let bb = null;
  for (const k of S.heat.keys()) {
    const x = kx(k), y = ky(k);
    if (!bb) bb = { x0: x, x1: x, y0: y, y1: y };
    else { if (x < bb.x0) bb.x0 = x; if (x > bb.x1) bb.x1 = x; if (y < bb.y0) bb.y0 = y; if (y > bb.y1) bb.y1 = y; }
  }
  return bb;
}
function fitAll() {
  let bb = bbox(S.cells);
  if (heatMode) { const hb = heatBBox(); if (hb) bb = bb ? { x0: Math.min(bb.x0, hb.x0), y0: Math.min(bb.y0, hb.y0), x1: Math.max(bb.x1, hb.x1), y1: Math.max(bb.y1, hb.y1) } : hb; }
  fitTo(bb);
}

// heat color ramp (0..1)
const RAMP = [[29, 43, 58], [47, 111, 143], [127, 211, 168], [233, 242, 122], [255, 246, 216]];
export function heatColor(t) {
  t = Math.max(0, Math.min(1, t)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(t)), f = t - i, a = RAMP[i], b = RAMP[i + 1];
  return `rgb(${a[0] + (b[0] - a[0]) * f | 0},${a[1] + (b[1] - a[1]) * f | 0},${a[2] + (b[2] - a[2]) * f | 0})`;
}
// Bucketed heat colors so we only switch fillStyle a few dozen times per frame.
const HEAT_BUCKETS = 48;
const HEAT_COLORS = Array.from({ length: HEAT_BUCKETS }, (_, i) => heatColor(i / (HEAT_BUCKETS - 1)));
export function heatBuckets(heat) {
  let max = 1;
  for (const v of heat.values()) if (v > max) max = v;
  const lmax = Math.log(max + 1);
  const buckets = Array.from({ length: HEAT_BUCKETS }, () => []);
  for (const [k, v] of heat) buckets[Math.min(HEAT_BUCKETS - 1, Math.floor(Math.log(v + 1) / lmax * (HEAT_BUCKETS - 1)))].push(k);
  return { buckets, colors: HEAT_COLORS, max };
}

function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = COLORS.bg; ctx.fillRect(0, 0, W, H);
  const z = cam.z;
  const vx0 = cam.x - W / 2 / z - 1, vx1 = cam.x + W / 2 / z + 1, vy0 = cam.y - H / 2 / z - 1, vy1 = cam.y + H / 2 / z + 1;
  const sx = (x) => (x - cam.x) * z + W / 2, sy = (y) => (y - cam.y) * z + H / 2;
  if (showGrid && z >= 8) {
    ctx.strokeStyle = COLORS.grid; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = Math.floor(vx0); x <= vx1; x++) { const p = Math.round(sx(x)) + .5; ctx.moveTo(p, 0); ctx.lineTo(p, H); }
    for (let y = Math.floor(vy0); y <= vy1; y++) { const p = Math.round(sy(y)) + .5; ctx.moveTo(0, p); ctx.lineTo(W, p); }
    ctx.stroke();
  }
  const gap = z >= 6 ? 1 : 0, sz = Math.max(z - gap, 0.6);
  const rect = (k) => { const x = kx(k), y = ky(k); if (x < vx0 || x > vx1 || y < vy0 || y > vy1) return; ctx.fillRect(sx(x) + gap, sy(y) + gap, sz, sz); };

  if (heatMode && S.heat.size) {
    const hb = heatBuckets(S.heat);
    hb.buckets.forEach((arr, i) => { if (!arr.length) return; ctx.fillStyle = hb.colors[i]; arr.forEach(rect); });
    // live cells as outlines on top
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1;
    if (z >= 4) for (const k of S.cells) { const x = kx(k), y = ky(k); if (x < vx0 || x > vx1 || y < vy0 || y > vy1) continue; ctx.strokeRect(sx(x) + gap + .5, sy(y) + gap + .5, sz - 1, sz - 1); }
  } else {
    const tr = S.tracker, objs = tr.objects;
    const focusIdx = focusId == null ? -1 : objs.findIndex((o) => o.id === focusId);
    const groups = {};
    for (const k of S.cells) {
      const oi = tr.owner.get(k);
      let c = COLORS.cell;
      if (colorTypes && oi !== undefined) c = COLORS[objs[oi].type];
      if (focusIdx >= 0 && focusDim && oi !== focusIdx) c += '|dim';
      (groups[c] || (groups[c] = [])).push(k);
    }
    for (const [c, arr] of Object.entries(groups)) {
      const [col, dim] = c.split('|');
      ctx.globalAlpha = dim ? 0.18 : 1; ctx.fillStyle = col; arr.forEach(rect);
    }
    ctx.globalAlpha = 1;
    if (focusIdx >= 0) {
      const o = objs[focusIdx];
      ctx.strokeStyle = COLORS.focus; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
      ctx.strokeRect(sx(o.x0 - 1), sy(o.y0 - 1), (o.w + 2) * z, (o.h + 2) * z); ctx.setLineDash([]);
    }
  }
  // stamp ghost
  if (tool === 'stamp' && hover) {
    const [cx, cy] = toCell(hover[0], hover[1]);
    ctx.fillStyle = 'rgba(200,242,107,.45)';
    for (const [x, y] of stampCells(cx, cy)) ctx.fillRect(sx(x) + gap, sy(y) + gap, sz, sz);
  }
  drawMinimap();
}

let mmView = null;
function drawMinimap() {
  const w = mm.width / dpr, h = mm.height / dpr;
  mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  mctx.clearRect(0, 0, w, h);
  const vb = { x0: cam.x - W / 2 / cam.z, x1: cam.x + W / 2 / cam.z, y0: cam.y - H / 2 / cam.z, y1: cam.y + H / 2 / cam.z };
  const cb = bbox(S.cells);
  const bb = cb ? { x0: Math.min(cb.x0, vb.x0), x1: Math.max(cb.x1 + 1, vb.x1), y0: Math.min(cb.y0, vb.y0), y1: Math.max(cb.y1 + 1, vb.y1) } : vb;
  const pad = 6, s = Math.min((w - pad * 2) / (bb.x1 - bb.x0), (h - pad * 2) / (bb.y1 - bb.y0));
  const ox = pad + ((w - pad * 2) - (bb.x1 - bb.x0) * s) / 2, oy = pad + ((h - pad * 2) - (bb.y1 - bb.y0) * s) / 2;
  mmView = { bb, s, ox, oy };
  mctx.fillStyle = COLORS.cell;
  let i = 0; const stride = Math.max(1, Math.floor(S.cells.size / 6000));
  for (const k of S.cells) { if (i++ % stride) continue; mctx.fillRect(ox + (kx(k) - bb.x0) * s, oy + (ky(k) - bb.y0) * s, Math.max(1, s), Math.max(1, s)); }
  mctx.strokeStyle = COLORS.focus; mctx.lineWidth = 1;
  mctx.strokeRect(ox + (vb.x0 - bb.x0) * s, oy + (vb.y0 - bb.y0) * s, (vb.x1 - vb.x0) * s, (vb.y1 - vb.y0) * s);
}
mm.addEventListener('click', (e) => {
  if (!mmView) return;
  const r = mm.getBoundingClientRect();
  cam.x = (e.clientX - r.left - mmView.ox) / mmView.s + mmView.bb.x0;
  cam.y = (e.clientY - r.top - mmView.oy) / mmView.s + mmView.bb.y0;
  focusFollowOff();
});

// ---------------- Simulation ----------------
function addHeat(cells) { for (const k of cells) S.heat.set(k, (S.heat.get(k) || 0) + 1); }
function recordHash() {
  const h = hashCells(S.cells);
  if (S.hashes.has(h)) {
    if (!S.cycle) { const g0 = S.hashes.get(h); S.cycle = { start: g0, period: S.gen - g0 }; }
  } else {
    S.hashes.set(h, S.gen); S.hashQ.push(h);
    if (S.hashQ.length > HASH_WINDOW) S.hashes.delete(S.hashQ.shift());
  }
}
function begin() {
  if (S.began) return;
  S.began = true;
  if (S.gen === 0) S.start = Array.from(S.cells);
  addHeat(S.cells); S.pop = [S.cells.size]; S.peak = { pop: S.cells.size, gen: S.gen };
  S.hashes.clear(); S.hashQ = []; S.cycle = null; recordHash();
}
function doStep() {
  begin();
  S.hist.push({ cells: S.cells, gen: S.gen, tracker: S.tracker.snapshot(), cycle: S.cycle });
  if (S.hist.length > HISTORY_LIMIT) S.hist.shift();
  S.cells = step(S.cells);
  S.gen++;
  addHeat(S.cells);
  S.pop.push(S.cells.size);
  if (S.cells.size > S.peak.pop) S.peak = { pop: S.cells.size, gen: S.gen };
  recordHash();
}
function stepBack() {
  const h = S.hist.pop();
  if (!h) { toast('No more history to step back through'); return; }
  for (const k of S.cells) { const v = S.heat.get(k) - 1; if (v > 0) S.heat.set(k, v); else S.heat.delete(k); }
  const hs = hashCells(S.cells);
  if (S.hashes.get(hs) === S.gen) { S.hashes.delete(hs); const i = S.hashQ.lastIndexOf(hs); if (i >= 0) S.hashQ.splice(i, 1); }
  S.pop.pop();
  S.cells = h.cells; S.gen = h.gen; S.cycle = h.cycle;
  S.tracker.restore(h.tracker);
  if (S.peak.gen > S.gen) { let m = 0, g = 0; S.pop.forEach((p, i) => { if (p > m) { m = p; g = i; } }); S.peak = { pop: m, gen: g }; }
}
function analyze() { S.tracker.update(S.cells, S.gen); }

// After the user changes cells.
function edited() {
  if (S.gen === 0) { S.began = false; S.start = null; S.heat.clear(); S.tracker.reset(); }
  else { S.editedMidRun = true; S.hashes.clear(); S.hashQ = []; S.cycle = null; S.hist = []; }
  analyze(); updateUI(true);
}
function resetRun() {
  S.gen = 0; S.hist = []; S.hashes.clear(); S.hashQ = []; S.heat.clear(); S.pop = []; S.cycle = null;
  S.peak = { pop: 0, gen: 0 }; S.began = false; S.editedMidRun = false; S.tracker.reset(); focusId = null;
}

export function endState() {
  if (S.cells.size === 0) return { kind: 'extinct', label: S.began ? 'Extinct' : 'Empty', detail: S.began ? `Died out by generation ${S.gen}` : 'Draw or load a pattern', since: S.gen };
  if (S.cycle) {
    const { start, period } = S.cycle;
    return period === 1
      ? { kind: 'still', label: 'Stable', detail: `Only still lifes since gen ${start}`, since: start, period }
      : { kind: 'periodic', label: `Periodic (P${period})`, detail: `Board repeats every ${period} gens since gen ${start}`, since: start, period };
  }
  const tr = S.tracker;
  if (tr.allClassifiedSince !== null && tr.objects.some((o) => o.type === 'ship')) {
    const settled = S.gen - tr.allClassifiedSince >= SHIP_STABLE_GENS;
    return { kind: settled ? 'ships' : 'evolving', label: settled ? 'Stable + spaceships' : 'Settling', detail: `Every object classified since gen ${tr.allClassifiedSince}; spaceships still moving`, since: tr.allClassifiedSince };
  }
  return { kind: 'evolving', label: S.began ? 'Evolving' : 'Ready', detail: 'Not settled yet', since: null };
}

// ---------------- Main loop ----------------
let last = performance.now(), lastUI = 0;
function frame(t) {
  const dt = Math.min(100, t - last); last = t;
  if (playing) {
    let n;
    if (untilStable) n = Infinity;
    else { acc += dt * gps / 1000; n = Math.floor(acc); acc -= n; }
    if (runTarget !== null) n = Math.min(n, runTarget - S.gen);
    const t0 = performance.now();
    let did = 0;
    while (did < n && performance.now() - t0 < FRAME_BUDGET_MS) {
      doStep(); did++;
      if (untilStable && (did % 8 === 0)) { analyze(); if (endState().kind !== 'evolving' || S.gen >= UNTIL_STABLE_CAP) break; }
      if (runTarget !== null && S.gen >= runTarget) break;
    }
    if (did) analyze();
    if (untilStable) {
      const e = endState();
      if (e.kind !== 'evolving' || S.gen >= UNTIL_STABLE_CAP) { pause(); toast(e.kind === 'evolving' ? `Stopped at the ${UNTIL_STABLE_CAP} generation cap` : `${e.label}: ${e.detail}`); }
    }
    if (runTarget !== null && S.gen >= runTarget) { pause(); }
    if (!untilStable && S.cells.size === 0) { pause(); toast(`Extinct at generation ${S.gen}`); }
  }
  followFocus();
  draw();
  if (t - lastUI > 100) { updateUI(); lastUI = t; }
  requestAnimationFrame(frame);
}

function play() { playing = true; acc = 0; $('btn-play').textContent = 'Pause'; }
function pause() { playing = false; untilStable = false; runTarget = null; $('btn-play').textContent = 'Play'; updateUI(true); }

// ---------------- Focus ----------------
function setFocus(id) {
  focusId = id; $('focus-card').hidden = id == null;
  if (id != null) { focusFollow = true; $('fc-follow').checked = true; }
  updateFocusCard();
}
function focusFollowOff() { if (focusId != null && focusFollow) { focusFollow = false; $('fc-follow').checked = false; } }
function followFocus() {
  if (focusId == null || !focusFollow) return;
  const o = S.tracker.objects.find((q) => q.id === focusId);
  if (!o) return;
  const tz = Math.min(48, Math.max(0.5, Math.min(W, H) / (Math.max(o.w, o.h) + 12)));
  const k = 0.18;
  cam.x += (o.cx - cam.x) * k; cam.y += (o.cy - cam.y) * k; cam.z += (tz - cam.z) * k;
}
function velocity(o) {
  if (o.type !== 'ship') return '0';
  return `(${o.dx}, ${o.dy}) / ${o.period} gens`;
}
function updateFocusCard() {
  if (focusId == null) return;
  const o = S.tracker.objects.find((q) => q.id === focusId);
  if (!o) { $('fc-name').textContent = 'Object lost'; $('fc-body').innerHTML = '<dt>Status</dt><dd>destroyed, merged or changed</dd>'; return; }
  $('fc-name').textContent = o.name;
  const rows = [['ID', '#' + o.id], ['Type', TYPE_LABEL[o.type]], ['Period', o.period ?? '—'], ['Velocity', velocity(o)],
    ['Cells', o.cells], ['Size', `${o.w}×${o.h}`], ['Position', `${o.x0}, ${o.y0}`], ['First seen', 'gen ' + o.born], ['Age', S.gen - o.born + ' gens']];
  $('fc-body').innerHTML = rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
}
$('fc-close').onclick = () => setFocus(null);
$('fc-dim').onchange = (e) => { focusDim = e.target.checked; };
$('fc-follow').onchange = (e) => { focusFollow = e.target.checked; };

function objectAt(x, y) {
  const tr = S.tracker;
  for (let r = 0; r <= 3; r++)
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      const i = tr.owner.get(key(x + dx, y + dy));
      if (i !== undefined) return tr.objects[i];
    }
  return null;
}

// ---------------- Input ----------------
let hover = null, drag = null;
const pointers = new Map();
function stampCells(cx, cy) {
  const pts = stamp.pts;
  let mx = 0, my = 0; for (const [x, y] of pts) { if (x > mx) mx = x; if (y > my) my = y; }
  const ox = Math.floor(mx / 2), oy = Math.floor(my / 2);
  return pts.map(([x, y]) => [cx + x - ox, cy + y - oy]);
}
function paintLine(a, b, val) {
  let [x0, y0] = a; const [x1, y1] = b;
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    const k = key(x0, y0); if (val) S.cells.add(k); else S.cells.delete(k);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId);
  const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  pointers.set(e.pointerId, [px, py]);
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; drag = { mode: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]) }; return; }
  if (e.button === 1 || e.button === 2 || tool === 'pan' || spaceHeld) { drag = { mode: 'pan', px, py }; focusFollowOff(); return; }
  const c = toCell(px, py);
  if (tool === 'draw') {
    const val = !S.cells.has(key(c[0], c[1]));
    paintLine(c, c, val); drag = { mode: 'draw', val, last: c }; edited();
  } else if (tool === 'select') {
    const o = objectAt(c[0], c[1]);
    setFocus(o ? o.id : null);
    if (!o) toast('No object there');
  } else if (tool === 'stamp') {
    for (const [x, y] of stampCells(c[0], c[1])) S.cells.add(key(x, y));
    edited();
  }
});
cv.addEventListener('pointermove', (e) => {
  const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  hover = [px, py];
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [px, py]);
  if (!drag) return;
  if (drag.mode === 'pinch' && pointers.size === 2) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / drag.d); drag.d = d; focusFollowOff();
  } else if (drag.mode === 'pan') {
    cam.x -= (px - drag.px) / cam.z; cam.y -= (py - drag.py) / cam.z; drag.px = px; drag.py = py;
  } else if (drag.mode === 'draw') {
    const c = toCell(px, py);
    if (c[0] !== drag.last[0] || c[1] !== drag.last[1]) { paintLine(drag.last, c, drag.val); drag.last = c; edited(); }
  }
});
const endPointer = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2 && drag?.mode === 'pinch') drag = null; if (pointers.size === 0) drag = null; };
cv.addEventListener('pointerup', endPointer); cv.addEventListener('pointercancel', endPointer);
cv.addEventListener('pointerleave', () => { hover = null; });
cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = cv.getBoundingClientRect();
  zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
  focusFollowOff();
}, { passive: false });

let spaceHeld = false;
function setTool(t) {
  tool = t;
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  cv.className = t === 'pan' ? 'pan' : t === 'select' ? 'select' : '';
  $('hud-tool').textContent = t === 'stamp' ? `Stamp: ${stamp.name} (R to rotate)` : t[0].toUpperCase() + t.slice(1);
}
document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));

// ---------------- Speed ----------------
function sliderToGps(v) { return Math.max(1, Math.round(Math.pow(1000, v / 100))); }
function gpsToSlider(g) { return Math.round(Math.log(g) / Math.log(1000) * 100); }
function setGps(g) { gps = Math.max(1, Math.min(1000, g)); $('speed').value = gpsToSlider(gps); $('gps-val').textContent = gps; $('r-gps').textContent = gps + '/s'; }
$('speed').oninput = (e) => setGps(sliderToGps(+e.target.value));

// ---------------- Buttons ----------------
$('btn-play').onclick = () => (playing ? pause() : play());
$('btn-step').onclick = () => { pause(); doStep(); analyze(); updateUI(true); };
$('btn-back').onclick = () => { pause(); stepBack(); updateUI(true); };
$('btn-run-n').onclick = () => { const n = Math.max(1, parseInt($('run-n').value, 10) || 1); runTarget = S.gen + n; untilStable = false; play(); };
$('btn-stable').onclick = () => { untilStable = true; runTarget = null; play(); };
$('btn-reset').onclick = () => {
  pause();
  if (!S.start) { toast('Already at the starting position'); return; }
  const st = S.start; resetRun(); S.cells = new Set(st); S.start = st; setFocus(null); analyze(); updateUI(true);
};
$('btn-clear').onclick = () => { pause(); resetRun(); S.cells = new Set(); S.start = null; setFocus(null); analyze(); updateUI(true); };
$('btn-fit').onclick = () => { focusFollowOff(); fitAll(); };
$('btn-heat').onclick = () => { heatMode = !heatMode; $('btn-heat').classList.toggle('on', heatMode); if (heatMode) { focusFollowOff(); fitAll(); } };
$('btn-color').onclick = () => { colorTypes = !colorTypes; $('btn-color').classList.toggle('on', colorTypes); };
$('btn-grid').onclick = () => { showGrid = !showGrid; $('btn-grid').classList.toggle('on', showGrid); };

$('btn-soup').onclick = () => {
  const n = Math.max(1, Math.min(1000, parseInt($('soup-size').value, 10) || 64));
  const d = Math.max(0, Math.min(1, parseFloat($('soup-density').value) || 0.35));
  pause(); resetRun(); S.cells = new Set(); S.start = null; setFocus(null);
  const ox = -Math.floor(n / 2), oy = -Math.floor(n / 2);
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) if (Math.random() < d) S.cells.add(key(ox + x, oy + y));
  fitTo({ x0: ox, y0: oy, x1: ox + n - 1, y1: oy + n - 1 }, 8);
  edited();
};

const sel = $('pattern-select');
const groups = {};
PATTERNS.forEach((p, i) => { (groups[p.group] ||= []).push([p, i]); });
for (const [g, list] of Object.entries(groups)) {
  const og = document.createElement('optgroup'); og.label = g;
  for (const [p, i] of list) { const o = document.createElement('option'); o.value = i; o.textContent = p.name; og.appendChild(o); }
  sel.appendChild(og);
}
sel.onchange = () => { const p = PATTERNS[+sel.value]; stamp = { pts: parseRLE(p.rle), name: p.name }; setTool('stamp'); };
function rotateStamp() { stamp.pts = stamp.pts.map(([x, y]) => [-y, x]); const mx = Math.min(...stamp.pts.map((p) => p[0])), my = Math.min(...stamp.pts.map((p) => p[1])); stamp.pts = stamp.pts.map(([x, y]) => [x - mx, y - my]); }
$('btn-rotate').onclick = rotateStamp;

function loadPoints(pts, name) {
  pause(); resetRun(); S.cells = new Set(); S.start = null; setFocus(null);
  let mx = 0, my = 0; for (const [x, y] of pts) { if (x > mx) mx = x; if (y > my) my = y; }
  const ox = -Math.floor(mx / 2), oy = -Math.floor(my / 2);
  for (const [x, y] of pts) S.cells.add(key(x + ox, y + oy));
  fitAll(); edited();
  if (name) toast(`Loaded ${name}`);
}
$('btn-import').onclick = () => {
  const pts = parseRLE($('rle').value);
  if (!pts.length) { toast('No live cells found in that text'); return; }
  loadPoints(pts, `${pts.length} cells`);
};
$('btn-export').onclick = () => { $('rle').value = toRLE(S.cells); $('rle').select(); };
$('btn-share').onclick = async () => {
  const src = S.gen === 0 || !S.start ? S.cells : new Set(S.start);
  const url = location.href.split('#')[0] + '#rle=' + encodeURIComponent(toRLE(src).split('\n').slice(1).join(''));
  try { await navigator.clipboard.writeText(url); toast('Link to the starting position copied'); }
  catch { $('rle').value = url; toast('Copy the link from the text box'); }
};

// snapshots (localStorage)
const SNAP_KEY = 'lifelab.snapshots';
const getSnaps = () => { try { return JSON.parse(localStorage.getItem(SNAP_KEY)) || []; } catch { return []; } };
function renderSnaps() {
  const list = getSnaps();
  $('snap-list').innerHTML = list.length ? '' : '<li class="hint">No saved snapshots yet.</li>';
  list.forEach((s, i) => {
    const li = document.createElement('li');
    const a = document.createElement('button'); a.className = 'load'; a.textContent = s.name; a.onclick = () => loadPoints(parseRLE(s.rle), s.name);
    const d = document.createElement('button'); d.textContent = '×'; d.title = 'Delete'; d.onclick = () => { const l = getSnaps(); l.splice(i, 1); localStorage.setItem(SNAP_KEY, JSON.stringify(l)); renderSnaps(); };
    li.append(a, d); $('snap-list').appendChild(li);
  });
}
$('btn-snap').onclick = () => {
  if (!S.cells.size) { toast('The board is empty'); return; }
  const name = $('snap-name').value.trim() || `Snapshot ${new Date().toLocaleString()}`;
  const l = getSnaps(); l.unshift({ name, rle: toRLE(S.cells) });
  try { localStorage.setItem(SNAP_KEY, JSON.stringify(l.slice(0, 50))); } catch { toast('Could not save (storage full or blocked)'); }
  $('snap-name').value = ''; renderSnaps();
};

// ---------------- Keyboard ----------------
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select')) return;
  if (!$('report').hidden) { if (e.key === 'Escape') closeReport(); return; }
  const k = e.key;
  if (k === ' ') { e.preventDefault(); if (e.repeat) return; playing ? pause() : play(); }
  else if (k === 'ArrowRight' || k === '.') { e.preventDefault(); $('btn-step').click(); }
  else if (k === 'ArrowLeft' || k === ',') { e.preventDefault(); $('btn-back').click(); }
  else if (k === ']') setGps(Math.ceil(gps * 1.5));
  else if (k === '[') setGps(Math.floor(gps / 1.5));
  else if (k === 'd' || k === 'D') setTool('draw');
  else if (k === 'p' || k === 'P') setTool('pan');
  else if (k === 's' || k === 'S') setTool('select');
  else if (k === 'f' || k === 'F') $('btn-fit').click();
  else if (k === 'h' || k === 'H') $('btn-heat').click();
  else if (k === 'c' || k === 'C') $('btn-color').click();
  else if (k === 'g' || k === 'G') $('btn-grid').click();
  else if (k === 'r' || k === 'R') rotateStamp();
  else if (k === 'Escape') { setFocus(null); if (tool === 'stamp') setTool('draw'); }
});
window.addEventListener('keyup', (e) => { if (e.key === ' ') spaceHeld = false; });

// ---------------- UI refresh ----------------
let toastT;
export function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2600); }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function tallyRows() {
  const tr = S.tracker, live = tr.liveCounts();
  const rows = [...tr.tally.values()].map((t) => ({ ...t, now: live.get(t.name) || 0 }));
  rows.sort((a, b) => b.seen - a.seen || b.now - a.now || a.name.localeCompare(b.name));
  return rows;
}
let lastTallyKey = '';
function updateUI(force) {
  const tr = S.tracker, e = endState();
  $('r-gen').textContent = S.gen.toLocaleString();
  $('r-pop').textContent = S.cells.size.toLocaleString();
  const liveObj = tr.objects.filter((o) => o.type !== 'active').length;
  $('r-obj').textContent = tr.skipped ? 'paused' : liveObj.toLocaleString();
  const chip = $('r-state'); chip.textContent = e.label; chip.title = e.detail;
  chip.className = 'chip ' + (e.kind === 'evolving' ? (S.began ? 'live' : '') : 'done');
  $('hud-zoom').textContent = `${cam.z >= 1 ? cam.z.toFixed(1) : cam.z.toFixed(2)} px/cell`;
  const active = tr.objects.filter((o) => o.type === 'active').length;
  $('tally-sum').innerHTML = tr.skipped
    ? 'Population too large for object analysis.'
    : `<b>${liveObj}</b> on board · <b>${tr.totalSeen}</b> ever seen · <b>${active}</b> active region${active === 1 ? '' : 's'} · <b>${tr.vanished}</b> destroyed`;
  const rows = tallyRows();
  const tk = rows.map((r) => r.name + r.now + ':' + r.seen).join('|');
  if (force || tk !== lastTallyKey) {
    lastTallyKey = tk;
    $('tally-body').innerHTML = rows.length ? rows.map((r) =>
      `<tr data-name="${esc(r.name)}"><td><span class="dot t-${r.type}"></span>${esc(r.name)}</td><td>${TYPE_LABEL[r.type]}</td><td class="n">${r.now}</td><td class="n">${r.seen}</td></tr>`).join('')
      : '<tr><td colspan="4" class="hint">Run a pattern to see objects here.</td></tr>';
  }
  updateFocusCard();
  drawSpark();
}
$('tally-body').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-name]'); if (!tr) return;
  const name = tr.dataset.name;
  const cands = S.tracker.objects.filter((o) => o.name === name);
  if (!cands.length) { toast(`No ${name} on the board right now`); return; }
  cands.sort((a, b) => Math.hypot(a.cx - cam.x, a.cy - cam.y) - Math.hypot(b.cx - cam.x, b.cy - cam.y));
  setFocus(cands[0].id);
});
function drawSpark() {
  const c = $('spark'), x = c.getContext('2d');
  const w = c.clientWidth || 300, h = c.clientHeight || 70;
  if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  drawPopChart(x, w, h, S.pop, false);
}
export function drawPopChart(x, w, h, pop, axes) {
  if (pop.length < 2) { x.fillStyle = '#8d978f'; x.font = '12px IBM Plex Mono, monospace'; x.fillText('No run yet', 8, h / 2); return; }
  const pad = axes ? 36 : 4, max = Math.max(...pop) || 1, n = pop.length;
  const px = (i) => pad + (i / (n - 1)) * (w - pad - 6), py = (v) => h - (axes ? 20 : 4) - (v / max) * (h - (axes ? 30 : 8));
  if (axes) {
    x.strokeStyle = '#2a312d'; x.beginPath(); x.moveTo(pad, 6); x.lineTo(pad, h - 20); x.lineTo(w - 6, h - 20); x.stroke();
    x.fillStyle = '#8d978f'; x.font = '11px IBM Plex Mono, monospace';
    x.fillText(max, 4, 14); x.fillText('0', 4, h - 22); x.fillText('gen 0', pad, h - 6); const lbl = 'gen ' + (n - 1); x.fillText(lbl, w - 6 - x.measureText(lbl).width, h - 6);
  }
  x.strokeStyle = '#c8f26b'; x.lineWidth = 1.5; x.beginPath();
  const stride = Math.max(1, Math.floor(n / 1500));
  for (let i = 0; i < n; i += stride) { i === 0 ? x.moveTo(px(i), py(pop[i])) : x.lineTo(px(i), py(pop[i])); }
  x.lineTo(px(n - 1), py(pop[n - 1])); x.stroke();
}

// ---------------- Boot ----------------
$('btn-report').onclick = () => { pause(); analyze(); openReport(); };
initReport();
resize();
setGps(10);
renderSnaps();
const m = location.hash.match(/rle=([^&]+)/);
if (m) { try { const pts = parseRLE(decodeURIComponent(m[1])); if (pts.length) loadPoints(pts, 'shared pattern'); } catch {} }
else { loadPoints(parseRLE(PATTERNS.find((p) => p.name === 'R-pentomino').rle)); cam.z = 14; }
updateUI(true);
requestAnimationFrame(frame);
window.lifelab = { S, endState }; // handy for debugging in the console
