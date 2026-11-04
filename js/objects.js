// Object detection: segment the board, classify each piece in isolation, name it, and track it over time.
import { key, kx, ky, step, SH } from './life.js';
import { PATTERNS } from './patterns.js';
import { parseRLE } from './life.js';

// ---- Tunable settings ----
export const CONFIG = {
  MERGE_DIST: 2,        // live cells within this Chebyshev distance belong to the same object (2 = one empty cell gap)
  CLASSIFY_GENS: 120,   // how many generations to simulate a piece alone before calling it "active"
  MAX_OBJ_CELLS: 400,   // pieces bigger than this are "active" without simulating
  MAX_OBJ_SPAN: 90,     // pieces whose bounding box grows past this are "active"
  MAX_TRACK_POP: 25000, // skip object analysis above this population (too slow)
  CACHE_LIMIT: 20000,
  CONFIRM_GENS: 12,     // an object must survive this many generations before it is added to the tally
};

const NB = [];
for (let dx = -CONFIG.MERGE_DIST; dx <= CONFIG.MERGE_DIST; dx++)
  for (let dy = -CONFIG.MERGE_DIST; dy <= CONFIG.MERGE_DIST; dy++)
    if (dx || dy) NB.push(dx * SH + dy);

export function components(cells) {
  const seen = new Set();
  const comps = [];
  for (const k of cells) {
    if (seen.has(k)) continue;
    const comp = [k];
    seen.add(k);
    for (let i = 0; i < comp.length; i++) {
      const c = comp[i];
      for (const d of NB) {
        const n = c + d;
        if (!seen.has(n) && cells.has(n)) { seen.add(n); comp.push(n); }
      }
    }
    comps.push(comp);
  }
  return comps;
}

function norm(pts) {
  let mx = Infinity, my = Infinity, Mx = -Infinity, My = -Infinity;
  for (const [x, y] of pts) { if (x < mx) mx = x; if (y < my) my = y; if (x > Mx) Mx = x; if (y > My) My = y; }
  const arr = pts.map(([x, y]) => (y - my) * 4096 + (x - mx)).sort((a, b) => a - b);
  return { str: (Mx - mx + 1) + 'x' + (My - my + 1) + ':' + arr.join(','), minx: mx, miny: my, w: Mx - mx + 1, h: My - my + 1 };
}

const T8 = [
  ([x, y]) => [x, y], ([x, y]) => [-x, y], ([x, y]) => [x, -y], ([x, y]) => [-x, -y],
  ([x, y]) => [y, x], ([x, y]) => [-y, x], ([x, y]) => [y, -x], ([x, y]) => [-y, -x],
];
function canonOf(pts) {
  let best = null;
  for (const t of T8) {
    const s = norm(pts.map(t)).str;
    if (best === null || s < best) best = s;
  }
  return best;
}

function shortHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36).slice(0, 4);
}

// Simulate a piece alone. Detect still life / oscillator / spaceship with period and displacement.
function simulate(pts) {
  let set = new Set(pts.map(([x, y]) => key(x, y)));
  const seen = new Map();
  const frames = [];
  for (let g = 0; g <= CONFIG.CLASSIFY_GENS; g++) {
    if (set.size === 0) return { type: 'active', transient: 'dies' };
    if (set.size > CONFIG.MAX_OBJ_CELLS) return { type: 'active' };
    const p = Array.from(set, (k) => [kx(k), ky(k)]);
    const n = norm(p);
    if (n.w > CONFIG.MAX_OBJ_SPAN || n.h > CONFIG.MAX_OBJ_SPAN) return { type: 'active' };
    if (seen.has(n.str)) {
      const [g0, mx, my] = seen.get(n.str);
      if (g0 !== 0) return { type: 'active', transient: 'settles' }; // it changes before settling
      const period = g - g0, dx = n.minx - mx, dy = n.miny - my;
      const cycle = frames.slice(g0);
      let canon = null;
      for (const f of cycle) { const c = canonOf(f); if (canon === null || c < canon) canon = c; }
      const type = dx === 0 && dy === 0 ? (period === 1 ? 'still' : 'osc') : 'ship';
      const pops = cycle.map((f) => f.length);
      return { type, period, dx, dy, canon, pop: Math.min(...pops) };
    }
    seen.set(n.str, [g, n.minx, n.miny]);
    frames.push(p);
    set = step(set);
  }
  return { type: 'active' };
}

// Build the naming catalog from known patterns.
const CATALOG = new Map();
for (const p of PATTERNS) {
  if (!p.catalog) continue;
  const r = simulate(parseRLE(p.rle));
  if (r.canon) CATALOG.set(r.canon, p.name);
}

function gcd(a, b) { return b ? gcd(b, a % b) : a; }
function nameFor(r) {
  if (r.type === 'active') return 'Active region';
  const known = CATALOG.get(r.canon);
  if (known) return known;
  const h = shortHash(r.canon);
  if (r.type === 'still') return `Still life ${r.pop}c #${h}`;
  if (r.type === 'osc') return `P${r.period} oscillator ${r.pop}c #${h}`;
  const m = Math.max(Math.abs(r.dx), Math.abs(r.dy));
  const g = gcd(m, r.period);
  const diag = r.dx !== 0 && r.dy !== 0 ? 'd' : '';
  return `Spaceship ${m / g === 1 ? '' : m / g}c/${r.period / g}${diag} #${h}`;
}

const cache = new Map();
export function classify(pts) {
  const n = norm(pts);
  let r = cache.get(n.str);
  if (!r) {
    r = simulate(pts);
    r.name = nameFor(r);
    if (cache.size > CONFIG.CACHE_LIMIT) cache.clear();
    cache.set(n.str, r);
  }
  return { ...r, x0: n.minx, y0: n.miny, w: n.w, h: n.h, cells: pts.length };
}

export const TYPE_LABEL = { still: 'Still life', osc: 'Oscillator', ship: 'Spaceship', active: 'Active' };

// Tracks objects between analyses so each one has a persistent ID and gets counted once.
export class Tracker {
  constructor() { this.reset(); }
  reset() {
    this.objects = [];         // current objects
    this.nextId = 1;
    this.tally = new Map();    // name -> { name, type, period, seen }
    this.totalSeen = 0;
    this.vanished = 0;
    this.lastGen = null;
    this.owner = new Map();    // cell key -> object index
    this.skipped = false;
    this.allClassifiedSince = null;
    this.life = new Map();     // id -> { born, last, name }
  }
  snapshot() {
    return {
      objects: this.objects, nextId: this.nextId, tally: new Map([...this.tally].map(([k, v]) => [k, { ...v }])),
      totalSeen: this.totalSeen, vanished: this.vanished, lastGen: this.lastGen, owner: this.owner,
      skipped: this.skipped, allClassifiedSince: this.allClassifiedSince,
    };
  }
  restore(s) { Object.assign(this, s); }

  update(cells, gen) {
    if (cells.size > CONFIG.MAX_TRACK_POP) {
      this.skipped = true; this.objects = []; this.owner = new Map(); this.lastGen = gen; this.allClassifiedSince = null;
      return;
    }
    this.skipped = false;
    const delta = this.lastGen === null ? 1 : Math.max(1, Math.abs(gen - this.lastGen));
    const comps = components(cells);
    const objs = comps.map((keys) => {
      const o = classify(keys.map((k) => [kx(k), ky(k)]));
      o.keys = keys;
      o.cx = o.x0 + o.w / 2; o.cy = o.y0 + o.h / 2;
      return o;
    });
    // match to previous objects
    const used = new Set();
    const prev = this.objects;
    for (const o of objs) {
      let best = null, bestD = Infinity;
      const tol = o.type === 'active' ? 4 + delta + Math.max(o.w, o.h) / 2 : 2 + delta * 0.5;
      for (const p of prev) {
        if (used.has(p.id)) continue;
        const same = o.type === 'active' ? p.type === 'active' : p.canon === o.canon;
        if (!same) continue;
        const d = Math.max(Math.abs(p.cx - o.cx), Math.abs(p.cy - o.cy));
        if (d <= tol && d < bestD) { best = p; bestD = d; }
      }
      if (best) { o.id = best.id; o.born = best.born; o.counted = best.counted; used.add(best.id); }
      else { o.id = this.nextId++; o.born = gen; o.counted = false; }
      if (!o.counted && o.type !== 'active' && gen - o.born >= CONFIG.CONFIRM_GENS) {
        o.counted = true;
        this.totalSeen++;
        const t = this.tally.get(o.name) || { name: o.name, type: o.type, period: o.period, seen: 0 };
        t.seen++;
        this.tally.set(o.name, t);
      }
    }
    for (const p of prev) if (!used.has(p.id) && p.counted) this.vanished++;
    this.objects = objs;
    this.owner = new Map();
    objs.forEach((o, i) => { for (const k of o.keys) this.owner.set(k, i); });
    this.lastGen = gen;
    const all = objs.length > 0 && objs.every((o) => o.type !== 'active');
    if (all) { if (this.allClassifiedSince === null) this.allClassifiedSince = gen; }
    else this.allClassifiedSince = null;
  }

  // counts of objects currently on the board, by name
  liveCounts() {
    const m = new Map();
    for (const o of this.objects) {
      if (o.type === 'active') continue;
      m.set(o.name, (m.get(o.name) || 0) + 1);
    }
    return m;
  }
}
