// Run report: summary numbers, heatmap of the whole run, population chart, object table, exports.
import { S, endState, tallyRows, drawPopChart, heatBuckets, toast } from './app.js';
import { kx, ky } from './life.js';
import { TYPE_LABEL } from './objects.js';

const $ = (id) => document.getElementById(id);
let lastReport = null;

function buildReport() {
  const e = endState(), tr = S.tracker, rows = tallyRows();
  const byType = { still: 0, osc: 0, ship: 0 };
  const nowByType = { still: 0, osc: 0, ship: 0 };
  for (const r of rows) { byType[r.type] += r.seen; nowByType[r.type] += r.now; }
  const nowTotal = nowByType.still + nowByType.osc + nowByType.ship;
  return {
    generatedAt: new Date().toISOString(),
    rule: 'B3/S23',
    generation: S.gen,
    initialPopulation: S.pop.length ? S.pop[0] : S.cells.size,
    finalPopulation: S.cells.size,
    peakPopulation: S.peak.pop, peakGeneration: S.peak.gen,
    endType: e.label, endDetail: e.detail, settledAtGeneration: e.since, period: e.period ?? null,
    editedDuringRun: S.editedMidRun,
    objectsOnBoard: nowTotal,
    objectsEverSeen: tr.totalSeen,
    objectsDestroyed: tr.vanished,
    activeRegions: tr.objects.filter((o) => o.type === 'active').length,
    distinctObjectKinds: rows.length,
    seenByType: byType, nowByType,
    cellsEverAlive: S.heat.size,
    objects: rows.map((r) => ({ name: r.name, type: TYPE_LABEL[r.type], period: r.period ?? null, onBoard: r.now, everSeen: r.seen })),
    population: S.pop,
  };
}

function kpi(k, v, s = '') { return `<div class="kpi"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`; }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function drawHeat(canvas) {
  const x = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  x.fillStyle = '#0e110f'; x.fillRect(0, 0, w, h);
  if (!S.heat.size) { x.fillStyle = '#8d978f'; x.font = '14px IBM Plex Mono, monospace'; x.fillText('No run yet — press Play first', 20, 30); return; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of S.heat.keys()) { const a = kx(k), b = ky(k); if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b; }
  const pad = 10, cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const s = Math.min((w - pad * 2) / cw, (h - pad * 2) / ch);
  const ox = (w - cw * s) / 2, oy = (h - ch * s) / 2, sz = Math.max(s, 1);
  const hb = heatBuckets(S.heat);
  hb.buckets.forEach((arr, i) => {
    if (!arr.length) return; x.fillStyle = hb.colors[i];
    for (const k of arr) x.fillRect(ox + (kx(k) - x0) * s, oy + (ky(k) - y0) * s, sz, sz);
  });
  x.fillStyle = '#8d978f'; x.font = '11px IBM Plex Mono, monospace';
  x.fillText(`${cw}×${ch} cells · max ${hb.max} gens alive`, 8, h - 8);
}

export function openReport() {
  const r = buildReport(); lastReport = r;
  $('rep-kpis').innerHTML = [
    kpi('End type', esc(r.endType), esc(r.endDetail)),
    kpi('Generations', r.generation.toLocaleString(), r.settledAtGeneration != null ? `settled at gen ${r.settledAtGeneration}` : ''),
    kpi('Objects on board', r.objectsOnBoard, `${r.activeRegions} active region(s)`),
    kpi('Objects ever seen', r.objectsEverSeen, `${r.distinctObjectKinds} distinct kinds`),
    kpi('Destroyed', r.objectsDestroyed, 'objects that vanished or merged'),
    kpi('Population', `${r.initialPopulation} → ${r.finalPopulation}`, 'start → now'),
    kpi('Peak population', r.peakPopulation, `at gen ${r.peakGeneration}`),
    kpi('Cells ever alive', r.cellsEverAlive.toLocaleString(), 'heatmap footprint'),
  ].join('');
  const total = r.objectsEverSeen || 1;
  const col = { still: 'var(--still)', osc: 'var(--osc)', ship: 'var(--ship)' };
  $('rep-types').innerHTML = Object.entries(r.seenByType).map(([t, n]) =>
    `<div class="bar"><span><span class="dot t-${t}"></span>${TYPE_LABEL[t]}</span><div class="track"><div class="fill" style="width:${(n / total * 100).toFixed(1)}%;background:${col[t]}"></div></div><span class="n">${n} (${(n / total * 100).toFixed(0)}%)</span></div>`).join('');
  $('rep-body').innerHTML = r.objects.length ? tallyRows().map((o) =>
    `<tr><td><span class="dot t-${o.type}"></span>${esc(o.name)}</td><td>${TYPE_LABEL[o.type]}</td><td class="n">${o.period ?? '—'}</td><td class="n">${o.now}</td><td class="n">${o.seen}</td><td class="n">${(o.seen / total * 100).toFixed(1)}%</td></tr>`).join('')
    : '<tr><td colspan="6" class="hint">No objects detected yet.</td></tr>';
  $('report').hidden = false;
  drawHeat($('rep-heat'));
  const pc = $('rep-pop'), px = pc.getContext('2d');
  px.fillStyle = '#0e110f'; px.fillRect(0, 0, pc.width, pc.height);
  drawPopChart(px, pc.width, pc.height, S.pop, true);
  $('rep-close').focus();
}
export function closeReport() { $('report').hidden = true; }

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = typeof text === 'string' && text.startsWith('data:') ? text : URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

export function initReport() {
  $('rep-close').onclick = closeReport;
  $('report').addEventListener('click', (e) => { if (e.target.id === 'report') closeReport(); });
  $('rep-json').onclick = () => download(`life-report-${stamp()}.json`, JSON.stringify(lastReport, null, 2), 'application/json');
  $('rep-csv').onclick = () => {
    const r = lastReport;
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = ['section,key,value'];
    for (const k of ['generation', 'initialPopulation', 'finalPopulation', 'peakPopulation', 'peakGeneration', 'endType', 'endDetail', 'settledAtGeneration', 'period', 'objectsOnBoard', 'objectsEverSeen', 'objectsDestroyed', 'activeRegions', 'distinctObjectKinds', 'cellsEverAlive'])
      lines.push(['summary', k, q(r[k])].join(','));
    lines.push('', 'object,type,period,on_board,ever_seen');
    for (const o of r.objects) lines.push([q(o.name), q(o.type), q(o.period), o.onBoard, o.everSeen].join(','));
    lines.push('', 'generation,population');
    r.population.forEach((p, i) => lines.push(`${i},${p}`));
    download(`life-report-${stamp()}.csv`, lines.join('\n'), 'text/csv');
  };
  $('rep-png').onclick = () => {
    try { download(`life-heatmap-${stamp()}.png`, $('rep-heat').toDataURL('image/png')); }
    catch { toast('Could not export the image in this browser'); }
  };
  $('rep-print').onclick = () => window.print();
}
