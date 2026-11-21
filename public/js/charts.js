// Small SVG chart builders. They return strings; every dynamic value is escaped by the caller or numeric.
import { esc, f1 } from './util.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const rolling = (pts, w = 12) => pts.map((p, i) => { const win = pts.slice(Math.max(0, i - w + 1), i + 1); return win.length < Math.min(6, w) ? null : { x: p.x, y: win.reduce((a, q) => a + q.y, 0) / win.length }; }).filter(Boolean);
export const change = pts => (pts.length > 1 && pts[0].y ? (pts[pts.length - 1].y - pts[0].y) / pts[0].y : null);

function niceTicks(lo, hi, n = 4) {
  const span = hi - lo || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(s => s * mag).find(s => s >= raw);
  const t = []; for (let v = Math.floor(lo / step) * step; v <= hi + step * 0.5; v += step) t.push(Math.round(v * 1e6) / 1e6);
  return t;
}
const xLabel = x => String(x).replace(/^(\d{4})-(\d{2})$/, (m, y, mo) => `${MONTHS[+mo - 1]} ${y.slice(2)}`);

export function lineChart(series, { unit = '', height = 220, zeroBase = false } = {}) {
  const W = 520, H = height, L = 40, R = 12, T = 10, B = 26;
  const pts = series.flatMap(s => s.points).filter(p => Number.isFinite(p.y));
  if (!pts.length) return '';
  const xs = [...new Set(series.flatMap(s => s.points.map(p => p.x)))].sort(), xi = new Map(xs.map((x, i) => [x, i]));
  let lo = Math.min(...pts.map(p => p.y)), hi = Math.max(...pts.map(p => p.y)); if (zeroBase) lo = Math.min(0, lo);
  const pad = (hi - lo) * 0.08 || 1, ticks = niceTicks(lo - (zeroBase ? 0 : pad), hi + pad), yl = ticks[0], yh = ticks[ticks.length - 1];
  const X = x => L + (xs.length < 2 ? 0 : xi.get(x) / (xs.length - 1)) * (W - L - R), Y = y => T + (1 - (y - yl) / (yh - yl || 1)) * (H - T - B);
  const labels = xs.length > 8 ? [0, 0.25, 0.5, 0.75, 1].map(f => xs[Math.round(f * (xs.length - 1))]) : xs;
  let g = ticks.map(t => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end">${esc(f1(t))}</text>`).join('');
  g += labels.map((x, i) => `<text x="${X(x)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle'}">${esc(xLabel(x))}</text>`).join('');
  g += series.map(s => {
    const p = s.points.filter(q => Number.isFinite(q.y)); if (!p.length) return '';
    const d = p.map((q, i) => `${i ? 'L' : 'M'}${X(q.x).toFixed(1)} ${Y(q.y).toFixed(1)}`).join(' '), last = p[p.length - 1];
    return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round" class="draw" style="--len:2000"/><circle cx="${X(last.x)}" cy="${Y(last.y)}" r="3.5" fill="${s.color}"><title>${esc(s.name)}: ${esc(f1(last.y))}${esc(unit)}, ${esc(xLabel(last.x))}</title></circle>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map(s => s.name).join(', '))}">${g}</svg>`;
}

/** Interval plot: rows of { name, color, lo, hi, mid, label }. `ref` draws a dashed reference line. */
export function intervalPlot(rows, { min, max, ref = null, refLabel = '', fmtv = f1, width = 520, left = 120, right = 90 } = {}) {
  const rowH = 36, H = rows.length * rowH + (ref != null ? 26 : 10), X = v => left + (v - min) / (max - min || 1) * (width - left - right);
  const body = rows.map((r, i) => { const y = i * rowH + 18;
    return `<text class="lbl" x="${left - 12}" y="${y + 4}" text-anchor="end" style="fill:${r.color}">${esc(r.name)}</text><line x1="${X(r.lo)}" x2="${X(r.hi)}" y1="${y}" y2="${y}" stroke="${r.color}" stroke-width="4" stroke-linecap="round"/><circle cx="${X(r.mid)}" cy="${y}" r="6" fill="${r.color}" stroke="var(--card)" stroke-width="2"><title>${esc(r.title || '')}</title></circle>${r.label ? `<text x="${X(r.hi) + 10}" y="${y + 4}">${esc(r.label)}</text>` : ''}`; }).join('');
  const refEl = ref != null ? `<line x1="${X(ref)}" x2="${X(ref)}" y1="2" y2="${rows.length * rowH}" stroke="var(--mfg)" stroke-dasharray="4 4"/><text x="${X(ref)}" y="${rows.length * rowH + 16}" text-anchor="middle">${esc(refLabel)}</text>` : '';
  return `<svg class="chart" viewBox="0 0 ${width} ${H}" role="img" aria-label="${esc(rows.map(r => `${r.name} ${r.label || ''}`).join('; '))}">${body}${refEl}</svg>`;
}

/** One dot per district on a line; picks coloured. */
export function strip(values, top, fmtv) {
  const v = values.filter(d => d.v != null); if (v.length < 3) return '';
  const nums = v.map(d => d.v), lo = Math.min(...nums), hi = Math.max(...nums), W = 320, L = 6, X = n => L + (n - lo) / (hi - lo || 1) * (W - 2 * L);
  const sorted = [...nums].sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
  const dots = v.map(d => { const i = top.indexOf(d.district); return `<circle cx="${X(d.v)}" cy="22" r="${i >= 0 ? 7 : 3.5}" fill="${i >= 0 ? `var(--l${i + 1})` : 'var(--border)'}" ${i >= 0 ? 'stroke="var(--card)" stroke-width="2"' : ''}><title>${esc(d.district)}: ${esc(fmtv(d.v))}</title></circle>`; });
  const picks = dots.filter((_, i) => top.includes(v[i].district)), rest = dots.filter((_, i) => !top.includes(v[i].district));
  return `<svg class="chart" viewBox="0 0 ${W} 44" role="img" aria-label="All 18 districts"><line x1="${L}" x2="${W - L}" y1="22" y2="22" stroke="var(--border)" stroke-width="2"/><line x1="${X(med)}" x2="${X(med)}" y1="10" y2="34" stroke="var(--mfg)" stroke-dasharray="3 3"/>${rest.join('')}${picks.join('')}<text x="${L}" y="42">${esc(fmtv(lo))}</text><text x="${W - L}" y="42" text-anchor="end">${esc(fmtv(hi))}</text></svg>`;
}
