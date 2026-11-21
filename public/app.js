'use strict';
// HK Home Finder front end. No libraries. Every string that came from the server goes through esc().
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => (n == null || Number.isNaN(Number(n)) ? '–' : Math.round(Number(n)).toLocaleString('en-HK'));
const f1 = n => (n == null ? '–' : (Math.round(n * 10) / 10).toString());
const sc1 = n => (n == null ? '–' : Number(n).toFixed(1));
const pct = n => `${Math.round(n * 100)}%`;
const pfmt = p => (p == null ? '–' : p < 0.001 ? 'p < 0.001' : `p = ${p < 0.01 ? p.toFixed(3) : p.toFixed(2)}`);
const safeUrl = u => (/^https?:\/\//i.test(u || '') ? u : null);
const LINE = ['#0E7C86', '#5B4FD6', '#C98100'];                 // one colour per ranked area, everywhere
const CRIT = { A: ['Rent fit', '#2D6A8F'], C: ['Commute', '#0E7C86'], S: ['Listing supply', '#8A6FD1'], V: ['Vibe match', '#C98100'], Q: ['Quality of life', '#4C9F70'], G: ['Grocery fit', '#B5527A'] };
const CRIT_HELP = { A: 'Is the typical rent for what you need within your budget?', C: 'Estimated door-to-door time to school and work.', S: 'How many listings match your needs.', V: 'Does the area feel as quiet or busy as you want?', Q: 'Air quality, parks and facilities, safety, education.', G: 'Is the typical grocery bill within your budget?' };

const EXAMPLE = { name: '', income: '15000', household: '1', school: 'HKBU', work: 'Mong Kok', workTime: '08:30', schoolTime: '08:00', mode: 'Both (fastest)', priority: 'School',
  rentBudget: '8000', groceryBudget: '3000', minBeds: '0', minSize: '250', vibe: 'Quiet', qol: 'High', commute: true };
const form = $('#form'), out = $('#out'), main = $('#results');

/* ---------- form <-> state ---------- */
function readForm() {
  const d = new FormData(form), o = {};
  for (const [k, v] of d.entries()) o[k] = v;
  o.commute = form.elements.commute.checked;
  return o;
}
function fillForm(o) {
  for (const [k, v] of Object.entries(o)) {
    const el = form.elements[k]; if (!el) continue;
    if (el instanceof RadioNodeList) el.value = v; else if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
  }
}
const saveHash = o => { try { history.replaceState(null, '', '#' + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(o)))))); } catch { /* ignore */ } };
const loadHash = () => { try { return JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(location.hash.slice(1)))))); } catch { return null; } };

/* ---------- small chart helpers (inline SVG) ---------- */
const rolling = (pts, w = 12) => pts.map((p, i) => { const win = pts.slice(Math.max(0, i - w + 1), i + 1); return win.length < Math.min(6, w) ? null : { x: p.x, y: win.reduce((a, q) => a + q.y, 0) / win.length }; }).filter(Boolean);
const change = pts => (pts.length > 1 && pts[0].y ? (pts[pts.length - 1].y - pts[0].y) / pts[0].y : null);
const signed = v => (v == null ? '–' : `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))}%`);
function niceTicks(lo, hi, n = 4) {
  const span = hi - lo || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(s => s * mag).find(s => s >= raw);
  const a = Math.floor(lo / step) * step, t = []; for (let v = a; v <= hi + step * 0.5; v += step) t.push(Math.round(v * 1e6) / 1e6);
  return t;
}
function lineChart(series, { unit = '', height = 230, zeroBase = false } = {}) {
  const W = 520, H = height, L = 44, R = 14, T = 12, B = 28;
  const pts = series.flatMap(s => s.points).filter(p => Number.isFinite(p.y));
  if (!pts.length) return '<p class="small">No data for this series.</p>';
  const xs = [...new Set(series.flatMap(s => s.points.map(p => p.x)))].sort(), xi = new Map(xs.map((x, i) => [x, i]));
  let lo = Math.min(...pts.map(p => p.y)), hi = Math.max(...pts.map(p => p.y)); if (zeroBase) lo = Math.min(0, lo);
  const pad = (hi - lo) * 0.08 || 1, ticks = niceTicks(lo - (zeroBase ? 0 : pad), hi + pad), yl = ticks[0], yh = ticks[ticks.length - 1];
  const X = x => L + (xs.length < 2 ? 0 : xi.get(x) / (xs.length - 1)) * (W - L - R), Y = y => T + (1 - (y - yl) / (yh - yl || 1)) * (H - T - B);
  const labels = xs.length > 8 ? [0, 0.25, 0.5, 0.75, 1].map(f => xs[Math.round(f * (xs.length - 1))]) : xs;
  let g = ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="#E3E9EA"/><text x="${L - 6}" y="${Y(t) + 4}" text-anchor="end" font-size="11">${esc(f1(t))}</text>`).join('');
  g += labels.map(x => `<text x="${X(x)}" y="${H - 8}" text-anchor="middle" font-size="11">${esc(String(x).replace(/^(\d{4})-(\d{2})$/, (m, y, mo) => `${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+mo - 1]} ${y.slice(2)}`))}</text>`).join('');
  g += series.map(s => {
    const p = s.points.filter(q => Number.isFinite(q.y)); if (!p.length) return '';
    const d = p.map((q, i) => `${i ? 'L' : 'M'}${X(q.x).toFixed(1)} ${Y(q.y).toFixed(1)}`).join(' '), last = p[p.length - 1];
    return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" class="draw" style="--len:2000"/><circle cx="${X(last.x)}" cy="${Y(last.y)}" r="4" fill="${s.color}"><title>${esc(s.name)}: ${esc(f1(last.y))}${esc(unit)} (${esc(last.x)})</title></circle>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map(s => s.name).join(', '))} over time">${g}</svg>`;
}
const legend = items => `<p class="legend">${items.map(([n, c]) => `<span><i style="background:${c}"></i>${esc(n)}</span>`).join('')}</p>`;

/* ---------- sections ---------- */
function lineMap(areas) {
  const W = 900, H = 210, xs = [150, 450, 750], y = 92;
  const seg = (a, b, c) => `<line x1="${a}" y1="${y}" x2="${b}" y2="${y}" stroke="${c}" stroke-width="12" stroke-linecap="round"/>`;
  let s = `<line x1="40" y1="${y}" x2="${W - 40}" y2="${y}" stroke="#DDE5E7" stroke-width="12" stroke-linecap="round"/>`;
  s += seg(xs[0], xs[1], LINE[0]) + seg(xs[1], xs[2], LINE[1]);
  s += areas.map((a, i) => {
    const r = 16 + a.score / 100 * 30, c = LINE[i], x = xs[i];
    return `<g><circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="${c}" stroke-width="8"/>
      <text x="${x}" y="${y + 7}" text-anchor="middle" font-size="${r > 26 ? 22 : 18}" font-weight="800" fill="${c}">${i + 1}</text>
      <text x="${x}" y="${y + r + 32}" text-anchor="middle" font-size="22" font-weight="700" fill="#10222C">${esc(a.district)}</text>
      <text x="${x}" y="${y + r + 54}" text-anchor="middle" font-size="15" fill="#3C505B">${sc1(a.score)} out of 100</text></g>`;
  }).join('');
  const v = areas.map((a, i) => `<li style="--c:${LINE[i]}"><b>${i + 1}</b><span><strong>${esc(a.district)}</strong><small>${sc1(a.score)} out of 100</small></span></li>`).join('');
  return `<div class="map"><svg class="mapwide" viewBox="0 0 ${W} ${H + 30}" role="img" aria-label="Your top three areas in order: ${esc(areas.map(a => a.district).join(', '))}">${s}</svg><ol class="mapv" aria-label="Your top three areas in order">${v}</ol></div>`;
}

function areaCards(areas, inp) {
  return `<div class="areas">${areas.map((a, i) => {
    const c = LINE[i];
    const facts = `<dl class="facts">
      <dt>Typical rent for you</dt><dd class="num">${a.typicalRent ? 'HK$' + fmt(a.typicalRent) : '–'}</dd>
      <dt>Groceries per month</dt><dd class="num">${a.estGroceries ? 'HK$' + fmt(a.estGroceries) : '–'}</dd>
      <dt>Trip to school (est.)</dt><dd class="num">${a.commuteSchool != null ? a.commuteSchool + ' min' : '–'}</dd>
      <dt>Trip to work (est.)</dt><dd class="num">${a.commuteWork != null ? a.commuteWork + ' min' : '–'}</dd>
      <dt>Air quality (AQHI, lower is better)</dt><dd class="num">${a.aqhi != null ? f1(a.aqhi) : '–'}</dd>
      <dt>Listings that match</dt><dd class="num">${a.eligible}</dd></dl>`;
    const head = `<div><div class="rank">Pick ${i + 1}</div><h3>${esc(a.district)}</h3></div>`;
    const sc = `<div><div class="score num">${sc1(a.score)}<small> / 100</small></div><div class="bar" style="margin-top:8px"><i style="width:${Math.min(100, a.score)}%"></i></div></div>`;
    const why = `<p class="why">${esc(cap(a.why))}.</p>`;
    return i === 0
      ? `<article class="area first" style="--c:${c}"><div style="display:grid;gap:12px;align-content:start">${head}${sc}${why}</div>${facts}</article>`
      : `<article class="area" style="--c:${c}">${head}${sc}${why}${facts}</article>`;
  }).join('')}</div>`;
}
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

function whySection(d) {
  const w = d.weights.area, rows = [...d.ranking].sort((a, b) => (b.enough - a.enough) || b.score - a.score), max = Math.max(...rows.map(r => r.score)) * 1.04;
  const top = d.areas.map(a => a.district), ROW = 28, W = 760, L = 150, R = 52, H = rows.length * ROW + 8;
  const bars = rows.map((r, i) => {
    let x = L; const y = i * ROW + 4, ti = top.indexOf(r.district), dim = !r.enough;
    const segs = Object.keys(CRIT).map(k => { const wv = (w[k] ?? 0) * (r.components[k] ?? 0) * 100, wd = wv / max * (W - L - R); const s = `<rect x="${x}" y="${y}" width="${Math.max(0, wd)}" height="18" fill="${CRIT[k][1]}"><title>${esc(r.district)} – ${CRIT[k][0]}: ${f1(wv)} points</title></rect>`; x += wd; return s; }).join('');
    return `<g opacity="${dim ? 0.38 : 1}"><text x="${L - 10}" y="${y + 14}" text-anchor="end" font-size="13.5" font-weight="${ti >= 0 ? 700 : 400}" ${ti >= 0 ? `fill="${LINE[ti]}"` : ''}>${esc(r.district)}</text>${segs}<text x="${x + 6}" y="${y + 14}" font-size="13" class="num">${sc1(r.score)}</text></g>`;
  }).join('');
  const weightsLine = Object.keys(CRIT).map(k => `${CRIT[k][0]} ${pct(w[k] ?? 0)}`).join(', ');
  return `<section id="why"><h2>Why these three</h2>
    <p class="lede">Every district gets points on six things. Bar length is the total score. Each colour is how many points came from that thing, after weighting. Faded rows at the bottom have too few matching listings to be a fair pick.</p>
    <div class="card chart">${legend(Object.keys(CRIT).map(k => [`${CRIT[k][0]}`, CRIT[k][1]]))}
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Score of every district, split by criterion">${bars}</svg>
      <p class="cap">Your weights: <b>${esc(weightsLine)}</b>. Commute is split ${pct(d.weights.commute.ws)} school and ${pct(d.weights.commute.ww)} work.</p></div>
    <details><summary>What each criterion means</summary><ul class="small" style="line-height:1.8">${Object.keys(CRIT).map(k => `<li><b style="color:${CRIT[k][1]}">${CRIT[k][0]}</b>: ${CRIT_HELP[k]}</li>`).join('')}</ul></details></section>`;
}

function listingsSection(d) {
  const tabs = d.areas.map((a, i) => `<button type="button" role="tab" aria-selected="${i === 0}" data-i="${i}" style="--c:${LINE[i]}">${esc(a.district)}</button>`).join('');
  return `<section id="listings"><h2>Real listings in those areas</h2>
    <p class="lede">Up to five per area, best match first. Listings come from the agency sites we check every day.</p>
    <div class="tabs" role="tablist">${tabs}</div><div id="listpanel"></div></section>`;
}
function listTable(a) {
  if (!a.listings.length) return '<div class="empty">No listings match here right now. Try a higher budget or a smaller minimum size.</div>';
  return `<div class="tablewrap"><table><thead><tr><th>Listing</th><th>Type</th><th class="r">Size (sq ft)</th><th class="r">Beds</th><th class="r">HK$ per sq ft</th><th class="r">Rent (HK$/mo)</th></tr></thead><tbody>${a.listings.map(l => {
    const u = safeUrl(l.url), title = esc(l.title || 'Listing');
    return `<tr><td>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${title}</a>` : title}${l.isNew ? '<span class="tag new">new today</span>' : ''}${l.over > 0 ? `<span class="tag over">HK$${fmt(l.over)} over budget</span>` : ''}<div class="small">${esc(l.hood || '')}${l.hood ? ' · ' : ''}${esc(l.source)}</div></td>
      <td>${esc((l.type || '').replace('_', ' '))}</td><td class="r num">${fmt(l.sqft)}</td><td class="r num">${l.beds ?? '–'}</td><td class="r num">${l.psf ? f1(l.psf) : '–'}</td><td class="r num"><b>${fmt(l.rent)}</b></td></tr>`;
  }).join('')}</tbody></table></div>`;
}

function tripCell(t) {
  if (!t) return '<span class="small">–</span>';
  if (t.error) return '<span class="small">Could not get a route for this trip.</span>';
  if (t.none) return '<span class="small">No transit route found</span>';
  return `<b class="num" style="font-size:18px">${t.minutes} min</b><div class="small">${esc(t.departs)} → ${esc(t.arrives)} · ${t.changes ? t.changes + ' change' + (t.changes > 1 ? 's' : '') : 'direct'}</div><div class="small">${esc(t.text)}</div>`;
}
function commuteSection(d) {
  const c = d.commute;
  if (!c) return `<section id="commute"><h2>Real transit times</h2><p class="lede">Tick “Include live transit times” and search again to see Google Maps routes for each area.</p></section>`;
  if (c.error) return `<section id="commute"><h2>Real transit times</h2><div class="note">${esc(c.error)}</div></section>`;
  const rows = d.areas.map((a, i) => `<tr><td><b style="color:${LINE[i]}">${esc(a.district)}</b></td><td>${tripCell(c.w2h[i])}</td><td>${tripCell(c.s2h[i])}</td></tr>`).join('');
  const w2s = (c.w2s || []).map(t => `<tr><td>${tripCell(t)}</td></tr>`).join('');
  return `<section id="commute"><h2>Real transit times</h2>
    <p class="lede">Google Maps transit routes for the next weekday: leaving work at ${esc(c.workDep ? hk(c.workDep) : '')}, leaving school at ${esc(c.schoolDep ? hk(c.schoolDep) : '')} (Hong Kong time). Mode: ${esc(c.mode || 'any transit')}.</p>
    <div class="tablewrap"><table><thead><tr><th>Home area</th><th>From work to home</th><th>From school to home</th></tr></thead><tbody>${rows}</tbody></table></div>
    <h3 style="font-size:18px;margin:22px 0 10px">Work to school, fastest routes</h3>
    <div class="tablewrap"><table><tbody>${w2s}</tbody></table></div>
    ${c.failures && c.failures.length ? `<p class="note">${c.failures.length} trip(s) could not be routed.</p>` : ''}</section>`;
}
const hk = iso => new Date(new Date(iso).getTime() + 8 * 3600e3).toISOString().slice(11, 16);

function peerStrip(label, key, city, top, { better = '', fmtv = fmt } = {}) {
  const vals = city.map(c => c[key]).filter(v => v != null); if (vals.length < 3) return '';
  const lo = Math.min(...vals), hi = Math.max(...vals), W = 360, L = 8, R = 8, X = v => L + (v - lo) / (hi - lo || 1) * (W - L - R);
  const sorted = [...vals].sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
  const dots = city.filter(c => c[key] != null).map(c => { const i = top.indexOf(c.district); return `<circle cx="${X(c[key])}" cy="28" r="${i >= 0 ? 8 : 4}" fill="${i >= 0 ? LINE[i] : '#B9C6CA'}" ${i >= 0 ? 'stroke="#fff" stroke-width="2"' : ''}><title>${esc(c.district)}: ${esc(fmtv(c[key]))}</title></circle>`; }).join('');
  return `<div class="card chart"><div style="font-weight:600">${esc(label)}</div><div class="small">${esc(better)}</div>
    <svg viewBox="0 0 ${W} 48" role="img" aria-label="${esc(label)} for all 18 districts"><line x1="${L}" x2="${W - R}" y1="28" y2="28" stroke="#DDE5E7" stroke-width="2"/><line x1="${X(med)}" x2="${X(med)}" y1="14" y2="42" stroke="#68798A" stroke-dasharray="3 3"/>${dots}
    <text x="${L}" y="46" font-size="11">${esc(fmtv(lo))}</text><text x="${W - R}" y="46" font-size="11" text-anchor="end">${esc(fmtv(hi))}</text></svg></div>`;
}
function trendsSection(d) {
  const t = d.trends, S = arr => arr.map((s, i) => ({ name: s.district, color: LINE[i], points: s.points }));
  const lg = legend(d.areas.map((a, i) => [a.district, LINE[i]]));
  const top = d.areas.map(a => a.district);
  const aq = t.aqhi.map(s => ({ ...s, points: rolling(s.points) }));
  const short = d.areas.map((a, i) => { const r = t.rent[i].points, q = t.aqhi[i].points, ri = t.rentToIncome[i].points, last = ri[ri.length - 1];
    return `<tr><td><b style="color:${LINE[i]}">${esc(a.district)}</b></td><td class="r num">${signed(change(r.slice(-60)))}</td><td class="r num">${q.length > 12 ? f1(q.slice(-12).reduce((x, y) => x + y.y, 0) / 12) : '–'}</td><td class="r num">${last ? f1(last.y) + '%' : '–'}</td></tr>`; }).join('');
  return `<section id="trends"><h2>How these areas compare and change</h2>
    <p class="lede">Government data, not listings. Lines show the last five years. Dots further down place each pick among all 18 districts: your picks in colour, the grey dashed line marks the middle district.</p>${lg}
    <div class="grid2"><div class="card chart"><div style="font-weight:600">Average rent, HK$ per sq ft per month</div><div class="small">Rating and Valuation Department, class ${esc(t.rentClass)} flats, by region</div>${lineChart(S(t.rent), { unit: ' HK$/sq ft' })}</div>
    <div class="card chart"><div style="font-weight:600">Air quality (AQHI, lower is better)</div><div class="small">12-month moving average at the district’s station</div>${lineChart(S(aq), { unit: '' })}</div></div>
    <div class="grid2" style="margin-top:16px"><div class="card chart"><div style="font-weight:600">Median rent as a share of household income (%)</div><div class="small">Census and survey figures by district</div>${lineChart(S(t.rentToIncome), { unit: '%' })}</div>
    <div class="card"><div style="font-weight:600;margin-bottom:6px">In short</div><div class="tablewrap" style="border:0"><table><thead><tr><th>Area</th><th class="r">Rent, 5 yrs</th><th class="r">AQHI, last 12 mo</th><th class="r">Rent / income</th></tr></thead><tbody>${short}</tbody></table></div>
      <p class="cap">Rent change uses the regional government index, so areas in the same region move together.</p></div></div>
    <h3 style="font-size:18px;margin:26px 0 12px">Against the other districts</h3>
    <div class="grid3">${[
      peerStrip('Median household income (HK$/month)', 'median_hh_income', d.city, top, { better: 'Higher means a better-off area' }),
      peerStrip('Air quality (AQHI)', 'aqhi_12m', d.city, top, { better: 'Lower is better', fmtv: f1 }),
      peerStrip('People per km²', 'density_per_km2', d.city, top, { better: 'Lower is quieter' }),
      peerStrip('Facilities per 10,000 people', 'facilities_per_10k', d.city, top, { better: 'Higher means more parks and sports grounds', fmtv: f1 }),
      peerStrip('Rent as a share of income (%)', 'rent_to_income_pct', d.city, top, { better: 'Lower is more affordable', fmtv: f1 }),
      peerStrip('Adults with a degree (%)', 'degree_share_pct', d.city, top, { better: 'Context, not a score', fmtv: f1 }),
    ].join('')}</div></section>`;
}

function evidenceSection(d) {
  const e = d.evidence, st = e.stability, win = d.areas[0].district;
  const wr = st.rows.find(r => r.district === win) || { pFirst: 0, pTop3: 0 }, few = st.rows.length <= 3;
  const keepWinner = st.leaveOut.filter(l => l.top3[0] === win).length, keepTop = st.leaveOut.filter(l => d.areas.every(a => l.top3.includes(a.district))).length;
  const pill = (p, hi = 0.8, mid = 0.5, lab = ['Holds up', 'Fairly stable', 'Fragile']) => `<b class="pill ${p >= hi ? '' : p >= mid ? 'mid' : 'low'}">${p >= hi ? lab[0] : p >= mid ? lab[1] : lab[2]}</b>`;
  // 1. stability bars
  const W = 520, L = 130, RM = 96, rowsS = st.rows.slice(0, 6), H = rowsS.length * 30 + 6;
  const stab = rowsS.map((r, i) => { const y = i * 30 + 2, ti = d.areas.findIndex(a => a.district === r.district), c = ti >= 0 ? LINE[ti] : '#9FB0B6';
    return `<text x="${L - 8}" y="${y + 15}" text-anchor="end" font-size="13.5" ${ti >= 0 ? `font-weight="700" fill="${c}"` : ''}>${esc(r.district)}</text>
      ${few ? '' : `<rect x="${L}" y="${y}" width="${(W - L - RM) * r.pTop3}" height="9" fill="${c}" opacity=".35"/>`}<rect x="${L}" y="${y + (few ? 4 : 11)}" width="${(W - L - RM) * r.pFirst}" height="9" fill="${c}"/>
      ${few ? '' : `<text x="${L + (W - L - RM) * r.pTop3 + 5}" y="${y + 9}" font-size="11.5" class="num">${pct(r.pTop3)} top 3</text>`}<text x="${L + (W - L - RM) * r.pFirst + 5}" y="${y + (few ? 14 : 21)}" font-size="11.5" class="num" font-weight="600">${pct(r.pFirst)} first</text>`; }).join('');
  // 2. price forest
  const pr = e.price.rows.filter(r => r.ci), allv = pr.flatMap(r => [r.ci.lo, r.ci.hi]).concat(e.price.restMedian || []);
  const plo = Math.min(...allv) * 0.9, phi = Math.max(...allv) * 1.06, PW = 520, PL = 130, PX = v => PL + (v - plo) / (phi - plo || 1) * (PW - PL - 20);
  const forest = pr.map((r, i) => { const ti = d.areas.findIndex(a => a.district === r.district), c = LINE[ti], y = i * 34 + 14;
    return `<text x="${PL - 8}" y="${y + 4}" text-anchor="end" font-size="13.5" font-weight="700" fill="${c}">${esc(r.district)}</text><line x1="${PX(r.ci.lo)}" x2="${PX(r.ci.hi)}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="4" stroke-linecap="round"/><circle cx="${PX(r.ci.median)}" cy="${y}" r="6" fill="${c}"><title>Median HK$${f1(r.ci.median)} per sq ft, 95% CI ${f1(r.ci.lo)} to ${f1(r.ci.hi)}, n=${r.ci.n}</title></circle>`; }).join('')
    + (e.price.restMedian ? `<line x1="${PX(e.price.restMedian)}" x2="${PX(e.price.restMedian)}" y1="0" y2="${pr.length * 34}" stroke="#68798A" stroke-dasharray="4 4"/><text x="${PX(e.price.restMedian)}" y="${pr.length * 34 + 14}" font-size="11.5" text-anchor="middle">Other districts: HK$${f1(e.price.restMedian)}</text>` : '');
  const priceText = pr.map(r => {
    const m = r.vsRest, lower = m && m.effect < 0, chance = m ? Math.round((lower ? (1 - m.effect) / 2 : (1 + m.effect) / 2) * 100) : null;
    return `<li><b>${esc(r.district)}</b>: median HK$${f1(r.ci.median)} per sq ft (95% interval ${f1(r.ci.lo)} to ${f1(r.ci.hi)}, ${r.ci.n} flats)${m ? `. ${lower ? 'Cheaper' : 'Dearer'} per sq ft than the other districts in ${chance}% of random pairings (${pfmt(m.p)}).` : '.'}</li>`; }).join('');
  // 3. budget fit
  const fit = e.fit;
  let fitBlock = '<p class="small">Add a rent budget to see how many listings fit it.</p>';
  if (fit) {
    const FW = 520, FL = 130, FX = v => FL + v * (FW - FL - 20);
    const row = (name, c, w, y, bold) => w ? `<text x="${FL - 8}" y="${y + 4}" text-anchor="end" font-size="13.5" ${bold ? `font-weight="700" fill="${c}"` : ''}>${esc(name)}</text><line x1="${FX(w.lo)}" x2="${FX(w.hi)}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="4" stroke-linecap="round"/><circle cx="${FX(w.p)}" cy="${y}" r="6" fill="${c}"><title>${pct(w.p)} (${w.k} of ${w.n}), 95% interval ${pct(w.lo)} to ${pct(w.hi)}</title></circle><text x="${FX(w.hi) + 8}" y="${y + 4}" font-size="11.5" class="num">${pct(w.p)} (${w.k}/${w.n})</text>` : '';
    const rows = fit.perArea.map((r, i) => row(r.district, LINE[i], r, i * 30 + 14, true)).join('') + row('Other areas', '#68798A', fit.rest, fit.perArea.length * 30 + 14, false);
    const t = fit.test, better = fit.top && fit.rest && fit.top.p > fit.rest.p, scarce = fit.top && fit.rest && fit.top.p < 0.1 && fit.rest.p < 0.1;
    fitBlock = `<svg viewBox="0 0 ${FW} ${(fit.perArea.length + 1) * 30 + 8}" role="img" aria-label="Share of matching listings within budget">${rows}</svg>
      <p class="cap">Share of listings that fit your size and bedroom needs <b>and</b> cost HK$${fmt(fit.budget)} or less. Top three together: <b>${fit.top ? pct(fit.top.p) : '–'}</b>; everywhere else: <b>${fit.rest ? pct(fit.rest.p) : '–'}</b>${t ? ` (${pfmt(t.p)}, two-proportion z-test)` : ''}.${scarce ? ' Your budget is tight for this market: very few matching listings fit anywhere, so expect to stretch it, share, or look at rooms.' : t && t.p < 0.05 ? (better ? ' Your picks are noticeably easier on the budget than the rest.' : ' Your picks cost more than average. They win on other things.') : ' The difference is within normal sampling noise.'}</p>`;
  }
  return `<section id="evidence"><h2>Does the ranking hold up?</h2>
    <p class="lede">A ranking you cannot test is just an opinion. Three checks, in plain words, with the numbers behind them.</p>
    <div class="grid2" style="align-items:start">
    <div class="card chart"><div class="verdict">${pill(few ? wr.pFirst : wr.pTop3)}<div><b>Would different weights change the answer?</b></div></div>
      <p class="cap">We re-scored every district ${fmt(st.draws)} times, nudging how much each criterion counts by a random amount (typically ±50%). ${few
        ? `Only ${st.rows.length} area${st.rows.length > 1 ? 's have' : ' has'} enough matching listings, so the question is the order. <b>${esc(win)}</b> came first ${pct(wr.pFirst)} of the time. Dropping any one criterion completely kept it first in ${keepWinner} of ${st.leaveOut.length} cases.`
        : `<b>${esc(win)}</b> came first ${pct(wr.pFirst)} of the time and made the top 3 ${pct(wr.pTop3)} of the time. Dropping any one criterion completely kept ${esc(win)} first in ${keepWinner} of ${st.leaveOut.length} cases, and kept all three picks in the top 3 in ${keepTop} of ${st.leaveOut.length}.`}</p>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="How often each district ranks first or in the top three">${stab}</svg></div>
    <div class="card chart"><div class="verdict">${pill(fit && fit.top ? fit.top.p : 0.5, 0.6, 0.25, ['Plenty fit', 'Some fit', 'Few fit'])}<div><b>Do real listings fit your budget?</b></div></div>${fitBlock}</div></div>
    <div class="card chart" style="margin-top:16px"><div class="verdict"><b class="pill mid">Price check</b><div><b>Are these areas good value per square foot?</b></div></div>
      <div class="grid2" style="margin-top:12px;align-items:center"><svg viewBox="0 0 ${PW} ${pr.length * 34 + 24}" role="img" aria-label="Median price per square foot with 95% intervals">${forest}</svg>
      <div><ul class="small" style="line-height:1.7;padding-left:18px;margin:0">${priceText}</ul>
      <p class="cap">Dots are the median HK$ per sq ft of whole flats listed. Bars are 95% bootstrap intervals (1,000 resamples). The test is a Mann-Whitney U test against all flats in the other districts (${fmt(e.price.restN)} flats).</p></div></div></div>
    <details><summary>What these tests can and cannot show</summary><div class="prose"><p>They show the ranking is not an accident of one number or one weight. They do not prove the areas are best for everyone, or that living there will be better. Listings are a snapshot of what is advertised today. Rents asked are not always rents paid. The six criteria and their starting weights are our judgment, which is why we test them.</p></div></details></section>`;
}

function methodSection(d) {
  return `<section id="method"><h2>How this works</h2><div class="prose">
    <p>Your answers decide the weights. Each district is scored from 0 to 1 on six things, multiplied by those weights, and added up to a score out of 100. The three highest scores with enough matching listings become your picks.</p>
    <p>Rent and size come from ${fmt(d.listingsTotal)} de-duplicated listings from Ricacorp, Spacious, 28Hse, Squarefoot and others. Air quality, income, facilities, population and rent trends come from Hong Kong government data. Trip times in the cards are quick straight-line estimates. The Real transit times section uses Google Maps.</p>
    <p>If too few listings match, the search widens step by step: first fewer matches per area, then up to 10%, 20% and more over budget. Anything over budget is tagged. ${d.ladderStep ? `This search widened ${d.ladderStep} step${d.ladderStep > 1 ? 's' : ''}.` : 'This search did not need to widen.'}</p></div></section>`;
}

/* ---------- render ---------- */
function render(d) {
  const top = d.areas[0], who = d.inputs.name ? `${esc(d.inputs.name)}, ` : '';
  const warn = d.warnings.length ? `<div class="note"><b>Worth knowing:</b> ${d.warnings.map(esc).join(' ')}</div>` : '';
  if (!d.areas.length) { out.innerHTML = `<div class="empty"><h2>No areas to show yet</h2><p>Nothing matched those needs. Try a higher rent budget or a smaller minimum size.</p></div>`; return; }
  out.innerHTML = `
    <div class="top"><h1>${who}${esc(top.district)} fits you best.</h1><span class="stamp">${fmt(d.eligibleTotal)} matching listings · data from ${esc(new Date(d.dataAsOf).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}</span></div>
    <p class="sub">Out of 18 districts, ${esc(d.areas.map(a => a.district).join(', '))} score highest for your school, work, budget and the kind of area you want.</p>${warn}
    ${lineMap(d.areas)}${areaCards(d.areas, d.inputs)}
    <nav class="jump" aria-label="Sections"><a href="#why">Why these three</a><a href="#listings">Listings</a><a href="#commute">Transit times</a><a href="#trends">Trends</a><a href="#evidence">Evidence</a><a href="#method">Method</a></nav>
    ${whySection(d)}${listingsSection(d)}${commuteSection(d)}${trendsSection(d)}${evidenceSection(d)}${methodSection(d)}
    <footer><span>HK Home Finder</span><span>Estimates, not offers. Check every listing with the agent.</span><a href="/ops.html">Operations</a></footer>`;
  const panel = $('#listpanel'), tabs = [...out.querySelectorAll('[role=tab]')];
  const show = i => { tabs.forEach((b, j) => b.setAttribute('aria-selected', String(i === j))); panel.style.setProperty('--c', LINE[i]); panel.innerHTML = listTable(d.areas[i]); };
  tabs.forEach(b => b.addEventListener('click', () => show(+b.dataset.i))); show(0);
  document.title = `${top.district} fits you best · HK Home Finder`;
}

/* ---------- run ---------- */
let busy = false;
async function run(ev) {
  if (ev) ev.preventDefault();
  if (busy) return; busy = true;
  const body = readForm(); saveHash(body);
  const go = $('#go'); go.disabled = true; go.textContent = body.commute ? 'Finding areas and routes…' : 'Finding areas…'; main.setAttribute('aria-busy', 'true');
  out.innerHTML = '<div class="skeleton" style="height:220px"></div><div class="skeleton"></div><div class="skeleton"></div>';
  try {
    const r = await fetch('/api/finder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'The finder could not run.');
    render(d);
    if (window.matchMedia('(max-width:1040px)').matches) { form.classList.add('collapsed'); $('#formtoggle').setAttribute('aria-expanded', 'false'); main.scrollIntoView(); }
  } catch (e) {
    out.innerHTML = `<div class="err" role="alert"><b>Could not find your areas.</b><p>${esc(e.message)}</p><p>Check your connection and press Find my area again.</p></div>`;
  } finally { busy = false; go.disabled = false; go.textContent = 'Find my area'; main.setAttribute('aria-busy', 'false'); }
}

async function init() {
  $('#formtoggle').addEventListener('click', e => { const c = form.classList.toggle('collapsed'); e.currentTarget.setAttribute('aria-expanded', String(!c)); });
  form.addEventListener('submit', run);
  try {
    const m = await (await fetch('/api/finder')).json();
    $('#school').innerHTML = m.schools.map(s => `<option value="${esc(s.short)}">${esc(s.short)}: ${esc(s.name)}</option>`).join('') + '<option value="">Other / not studying</option>';
    $('#workplaces').innerHTML = m.workplaces.map(w => `<option value="${esc(w)}">`).join('');
  } catch { $('#school').innerHTML = '<option value="HKBU">HKBU</option>'; }
  fillForm({ ...EXAMPLE, ...(loadHash() || {}) });
  run();
}
init();
