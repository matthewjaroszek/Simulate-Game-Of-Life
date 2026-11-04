// Core Game of Life engine on an (effectively) infinite board.
// Cells are stored in a Set of numeric keys. x and y can each range over about ±2 million.
export const OFF = 2097152;      // 2^21
export const SH = 4194304;       // 2^22
export const key = (x, y) => (x + OFF) * SH + (y + OFF);
export const kx = (k) => Math.floor(k / SH) - OFF;
export const ky = (k) => (k % SH) - OFF;

// Neighbor offsets in key space (no decoding needed).
const N8 = [-SH - 1, -SH, -SH + 1, -1, 1, SH - 1, SH, SH + 1];

// Conway's rule B3/S23.
export function step(cells) {
  const counts = new Map();
  for (const k of cells) {
    for (let i = 0; i < 8; i++) {
      const n = k + N8[i];
      counts.set(n, (counts.get(n) || 0) + 1);
    }
  }
  const next = new Set();
  for (const [k, c] of counts) {
    if (c === 3 || (c === 2 && cells.has(k))) next.add(k);
  }
  return next;
}

// Order-independent hash of the whole board, used for exact cycle detection.
export function hashCells(cells) {
  let a = 0, b = 0;
  for (const k of cells) {
    const lo = k % SH, hi = Math.floor(k / SH);
    let h = Math.imul(lo ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(hi + 0x27d4eb2f, 0xc2b2ae35);
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
    a = (a + h) | 0;
    b ^= (Math.imul(h, 0x165667b1) + (h >>> 7)) | 0;
  }
  return cells.size + ':' + (a >>> 0) + ':' + (b >>> 0);
}

export function bbox(cells) {
  if (cells.size === 0) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of cells) {
    const x = kx(k), y = ky(k);
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

// Parse RLE (LifeWiki format) into [[x, y], ...]. Also accepts plaintext (.cells) with "O" and ".".
export function parseRLE(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const isPlain = !lines.some((l) => /^\s*x\s*=/.test(l)) && lines.some((l) => /^[.O*o]+\s*$/.test(l)) && !text.includes('$');
  const pts = [];
  if (isPlain) {
    let y = 0;
    for (const l of lines) {
      if (l.startsWith('!')) continue;
      for (let x = 0; x < l.length; x++) if (l[x] === 'O' || l[x] === '*' || l[x] === 'o') pts.push([x, y]);
      y++;
    }
    return pts;
  }
  const body = lines.filter((l) => !l.startsWith('#') && !/^\s*x\s*=/.test(l)).join('');
  let x = 0, y = 0, num = '';
  for (const ch of body) {
    if (ch >= '0' && ch <= '9') { num += ch; continue; }
    const n = num === '' ? 1 : parseInt(num, 10);
    num = '';
    if (ch === 'b' || ch === '.') x += n;
    else if (ch === '$') { y += n; x = 0; }
    else if (ch === '!') break;
    else if (/[a-zA-Z]/.test(ch)) { for (let i = 0; i < n; i++) pts.push([x + i, y]); x += n; }
  }
  return pts;
}

export function toRLE(cells) {
  const bb = bbox(cells);
  if (!bb) return 'x = 0, y = 0, rule = B3/S23\n!';
  const w = bb.x1 - bb.x0 + 1, h = bb.y1 - bb.y0 + 1;
  const rows = [];
  for (let y = bb.y0; y <= bb.y1; y++) {
    let row = '', run = 0, cur = null;
    const flush = () => { if (cur !== null && run > 0) row += (run > 1 ? run : '') + cur; };
    for (let x = bb.x0; x <= bb.x1; x++) {
      const c = cells.has(key(x, y)) ? 'o' : 'b';
      if (c === cur) run++; else { flush(); cur = c; run = 1; }
    }
    if (cur === 'o') flush();
    rows.push(row);
  }
  // merge empty rows into $ counts
  let out = '', blank = 0;
  rows.forEach((r, i) => {
    if (i === 0) { out += r; return; }
    if (r === '') { blank++; return; }
    out += (blank + 1 > 1 ? blank + 1 : '') + '$' + r;
    blank = 0;
  });
  out += '!';
  const wrapped = out.match(/.{1,70}/g).join('\n');
  return `x = ${w}, y = ${h}, rule = B3/S23\n${wrapped}`;
}
