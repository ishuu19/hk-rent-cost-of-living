// Each function returns an HTML string for one section. Server text goes through esc().
import { esc, fmt, f1, sc1, pct, pfmt, safeUrl, cap, hhmm, LINE, CRIT } from './util.js';
import { lineChart, intervalPlot, strip, rolling, change } from './charts.js';

const legend = items => `<div class="legend">${items.map(([n, c]) => `<span><i style="background:${c}"></i>${esc(n)}</span>`).join('')}</div>`;
const chips = (a, cls = '') => `<div class="chips">${a.map(t => `<span class="chip ${cls}">${esc(t)}</span>`).join('')}</div>`;

export function summary(inp) {
  return [inp.name, inp.school, inp.work, inp.rentBudget ? `HK$${fmt(inp.rentBudget)}` : '', inp.vibe].filter(Boolean).map(t => `<span class="chip">${esc(t)}</span>`).join('');
}

export function hero(areas) {
  const W = 960, xs = [160, 480, 800], y = 74;
  const seg = (a, b, c) => `<line x1="${a}" y1="${y}" x2="${b}" y2="${y}" stroke="${c}" stroke-width="8" stroke-linecap="round"/>`;
  const stops = areas.map((a, i) => { const r = 20 + a.score / 100 * 22, c = LINE[i], x = xs[i];
    return `<g><circle class="stop" cx="${x}" cy="${y}" r="${r}" stroke="${c}"/><text x="${x}" y="${y + 7}" text-anchor="middle" font-size="20" font-weight="600" style="fill:${c}">${i + 1}</text>
      <text class="t-fg" x="${x}" y="${y + r + 34}" text-anchor="middle" font-size="22" font-weight="600">${esc(a.district)}</text>
      <text class="t-m" x="${x}" y="${y + r + 58}" text-anchor="middle" font-size="16">${sc1(a.score)}</text></g>`; }).join('');
  const list = areas.map((a, i) => `<li style="--c:${LINE[i]}"><b>${i + 1}</b><span><strong>${esc(a.district)}</strong><small>${sc1(a.score)}</small></span></li>`).join('');
  return `<div class="card line"><svg viewBox="0 0 ${W} 190" role="img" aria-label="Top areas: ${esc(areas.map(a => a.district).join(', '))}"><line x1="40" y1="${y}" x2="${W - 40}" y2="${y}" stroke="var(--border)" stroke-width="8" stroke-linecap="round"/>${seg(xs[0], xs[1], LINE[0])}${seg(xs[1], xs[2], LINE[1])}${stops}</svg><ol class="stack" aria-label="Top areas">${list}</ol></div>`;
}

export function areaCards(areas, income) {
  return `<div class="grid3">${areas.map((a, i) => `<article class="card area" style="--c:${LINE[i]}">
    <header><div><div class="rank">#${i + 1}</div><h3>${esc(a.district)}</h3></div><div class="score num">${sc1(a.score)}</div></header>
    <div class="meter" role="meter" aria-valuenow="${a.score}" aria-valuemin="0" aria-valuemax="100" aria-label="Match score"><i style="width:${Math.min(100, a.score)}%"></i></div>
    ${chips((a.why || '').split(';').map(s => cap(s.trim())).filter(Boolean))}
    <dl class="kv"><dt>Rent</dt><dd class="num">${a.typicalRent ? 'HK$' + fmt(a.typicalRent) : '–'}</dd><dt>Groceries</dt><dd class="num">${a.estGroceries ? 'HK$' + fmt(a.estGroceries) : '–'}</dd>
    <dt>To school</dt><dd class="num">${a.commuteSchool != null ? a.commuteSchool + ' min' : '–'}</dd><dt>To work</dt><dd class="num">${a.commuteWork != null ? a.commuteWork + ' min' : '–'}</dd>
    <dt>AQHI</dt><dd class="num">${a.aqhi != null ? f1(a.aqhi) : '–'}</dd>
    <dt>Listings</dt><dd class="num">${a.eligible}${a.stats && a.stats.inBudget != null ? ` <span class="sub">(${a.stats.inBudget} in budget)</span>` : ''}</dd>
    <dt>Cheapest</dt><dd class="num">${a.stats && a.stats.cheapest != null ? 'HK$' + fmt(a.stats.cheapest) : '–'}</dd>
    <dt>Rent + groceries</dt><dd class="num">${a.typicalRent && a.estGroceries ? 'HK$' + fmt(a.typicalRent + a.estGroceries) : '–'}</dd>
    ${income && a.typicalRent && a.estGroceries ? `<dt>Left from income</dt><dd class="num">HK$${fmt(income - a.typicalRent - a.estGroceries)}</dd>` : ''}</dl></article>`).join('')}</div>`;
}

export function scoreSection(d) {
  const w = d.weights.area, contenders = d.ranking.filter(r => r.enough).sort((a, b) => b.score - a.score), out = d.ranking.length - contenders.length;
  const top = d.areas.map(a => a.district), max = Math.max(...contenders.map(r => r.score)) * 1.04, ROW = 32, W = 720, L = 150, R = 48, H = contenders.length * ROW + 4;
  const bars = contenders.map((r, i) => { let x = L; const y = i * ROW + 2, ti = top.indexOf(r.district);
    const segs = Object.keys(CRIT).map(k => { const v = (w[k] ?? 0) * (r.components[k] ?? 0) * 100, wd = Math.max(0, v / max * (W - L - R)), s = `<rect x="${x}" y="${y}" width="${wd}" height="20" fill="${CRIT[k][1]}"><title>${esc(r.district)}: ${CRIT[k][0]} ${f1(v)}</title></rect>`; x += wd; return s; }).join('');
    return `<g><text class="lbl" x="${L - 12}" y="${y + 15}" text-anchor="end" ${ti >= 0 ? `style="fill:${LINE[ti]};font-weight:600"` : ''}>${esc(r.district)}</text>${segs}<text x="${x + 8}" y="${y + 15}" class="num">${sc1(r.score)}</text></g>`; }).join('');
  return `<section id="score"><div class="row"><h2>Score</h2>${out ? `<span class="chip">+${out} without listings</span>` : ''}</div>
    <div class="card">${legend(Object.keys(CRIT).map(k => [`${CRIT[k][0]} ${Math.round((w[k] ?? 0) * 100)}%`, CRIT[k][1]]))}<div style="height:16px"></div>
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Score by district">${bars}</svg></div></section>`;
}

export function listingsSection(d) {
  return `<section id="listings"><div class="row"><h2>Listings</h2><div class="tabs" role="tablist" aria-label="Area">${d.areas.map((a, i) => `<button type="button" role="tab" id="tab${i}" aria-controls="listpanel" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}" data-i="${i}">${esc(a.district)}</button>`).join('')}</div></div>
    <div class="toolbar" id="toolbar"><label>Sort<select id="sort"><option value="score">Best match</option><option value="rent">Lowest rent</option><option value="psf">Lowest HK$/sq ft</option><option value="size">Largest</option><option value="new">Newest</option></select></label>
    <label>Type<select id="ftype"><option value="">All types</option></select></label><label class="check"><input type="checkbox" id="fbudget">In budget only</label><span class="sub" id="fcount"></span></div>
    <div id="listpanel" role="tabpanel" aria-labelledby="tab0"></div></section>`;
}
const ago = iso => { const t = Date.parse(iso || ''); if (!Number.isFinite(t)) return ''; const d = Math.floor((Date.now() - t) / 864e5); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : ''; };
export const listingTypes = a => [...new Set(a.listings.map(l => l.type).filter(Boolean))];
export function sortFilter(list, ui, budget) {
  let v = list.filter(l => (!ui.type || l.type === ui.type) && (!ui.inBudget || !(l.over > 0)));
  const by = { rent: (x, y) => x.rent - y.rent, psf: (x, y) => (x.psf ?? 1e9) - (y.psf ?? 1e9), size: (x, y) => (y.sqft ?? 0) - (x.sqft ?? 0), new: (x, y) => (Date.parse(y.posted || '') || 0) - (Date.parse(x.posted || '') || 0), score: (x, y) => y.score - x.score }[ui.sort || 'score'];
  return v.sort(by);
}
export function listTable(a, ui = {}, saved = new Set()) {
  const rows = sortFilter(a.listings, ui);
  if (!rows.length) return `<div class="empty">${a.listings.length ? 'No listings match these filters' : 'No listings'}</div>`;
  return `<div class="table"><table><caption class="sr">Listings in ${esc(a.district)}</caption><thead><tr><th class="sv"><span class="sr">Save</span></th><th>Listing</th><th>Type</th><th class="r">Sq ft</th><th class="r">Beds</th><th class="r">HK$/sq ft</th><th class="r">Rent</th></tr></thead><tbody>${rows.map(l => {
    const u = safeUrl(l.url), t = esc(l.title || 'Listing'), on = saved.has(l.id), when = ago(l.posted);
    const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${l.title || ''} ${l.hood || ''} ${a.district} Hong Kong`)}`;
    const cm = [l.commuteSchool != null ? `school ~${l.commuteSchool} min` : '', l.commuteWork != null ? `work ~${l.commuteWork} min` : ''].filter(Boolean).join(' · ');
    return `<tr><td class="sv"><button type="button" class="heart${on ? ' on' : ''}" data-id="${esc(l.id)}" aria-pressed="${on}" aria-label="${on ? 'Remove from' : 'Add to'} shortlist">${on ? '♥' : '♡'}</button></td>
      <td>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t}</a>` : t}<div class="chips" style="margin-top:6px">${l.isNew ? '<span class="chip good">New</span>' : ''}${l.over > 0 ? `<span class="chip warn">+HK$${fmt(l.over)} over budget</span>` : ''}${l.vsArea != null && l.vsArea >= 10 ? `<span class="chip good">${l.vsArea}% below area price</span>` : l.vsArea != null && l.vsArea <= -15 ? `<span class="chip warn">${-l.vsArea}% above area price</span>` : ''}${l.furnished ? `<span class="chip">${esc(l.furnished)}</span>` : ''}</div>
      <div class="sub" style="margin-top:6px">${esc(l.hood || '')}${l.hood ? ' · ' : ''}${esc(l.source)}${when ? ' · listed ' + when : ''}${cm ? ' · ' + cm : ''} · <a href="${esc(map)}" target="_blank" rel="noopener noreferrer">Map</a></div></td>
      <td>${esc((l.type || '').replace('_', ' '))}</td><td class="r num">${fmt(l.sqft)}</td><td class="r num">${l.beds ?? '–'}</td><td class="r num">${l.psf ? f1(l.psf) : '–'}</td><td class="r num"><b>${fmt(l.rent)}</b></td></tr>`; }).join('')}</tbody></table></div>`;
}

export function shortlist(items, income) {
  if (!items.length) return '<div class="empty">Tap ♡ on a listing to save it here</div>';
  const total = items.reduce((s, l) => s + (l.rent || 0), 0);
  return `<div class="table"><table><caption class="sr">Saved listings</caption><thead><tr><th class="sv"></th><th>Listing</th><th>Area</th><th class="r">Sq ft</th><th class="r">Rent</th></tr></thead><tbody>${items.map(l => { const u = safeUrl(l.url); return `<tr><td class="sv"><button type="button" class="heart on" data-id="${esc(l.id)}" aria-label="Remove from shortlist">♥</button></td><td>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(l.title || 'Listing')}</a>` : esc(l.title || 'Listing')}</td><td>${esc(l.area)}</td><td class="r num">${fmt(l.sqft)}</td><td class="r num"><b>${fmt(l.rent)}</b></td></tr>`; }).join('')}</tbody></table></div>
  <div class="row"><span class="sub">${items.length} saved · cheapest HK$${fmt(Math.min(...items.map(l => l.rent)))} · total if all HK$${fmt(total)}${income ? ` · ${Math.round(100 * Math.min(...items.map(l => l.rent)) / income)}% of income at the cheapest` : ''}</span><button class="btn" type="button" id="copyshort">Copy list</button></div>`;
}

const trip = t => {
  if (!t) return '<span class="sub">–</span>';
  if (t.error) return '<span class="sub">No route</span>';
  if (t.none) return '<span class="sub">No transit</span>';
  return `<div class="big num" style="font-size:22px">${t.minutes}<span class="sub" style="font-weight:400"> min</span></div><div class="sub">${esc(t.departs)}–${esc(t.arrives)} · ${t.changes ? t.changes + ' change' + (t.changes > 1 ? 's' : '') : 'direct'}</div><div class="sub">${esc(t.text)}</div>`;
};
export function transitSection(d) {
  const c = d.commute;
  if (!c) return '';
  if (c.error) return `<section id="transit"><h2>Transit</h2><div class="empty">Unavailable</div></section>`;
  const rows = d.areas.map((a, i) => `<tr><td><span class="chip dot" style="--c:${LINE[i]}">${esc(a.district)}</span></td><td>${trip(c.w2h[i])}</td><td>${trip(c.s2h[i])}</td></tr>`).join('');
  return `<section id="transit"><div class="row"><h2>Transit</h2><div class="chips"><span class="chip">Work ${esc(hhmm(c.workDep))}</span><span class="chip">School ${esc(hhmm(c.schoolDep))}</span></div></div>
    <div class="table"><table><caption class="sr">Transit times to each area</caption><thead><tr><th>Area</th><th>Work to home</th><th>School to home</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="table"><table><caption class="sr">Work to school</caption><thead><tr><th>Work to school</th></tr></thead><tbody>${(c.w2s || []).map(t => `<tr><td>${trip(t)}</td></tr>`).join('')}</tbody></table></div></section>`;
}

export function trendsSection(d) {
  const t = d.trends, S = arr => arr.map((s, i) => ({ name: s.district, color: LINE[i], points: s.points })), top = d.areas.map(a => a.district);
  const aq = t.aqhi.map(s => ({ ...s, points: rolling(s.points) }));
  const by = key => d.city.map(c => ({ district: c.district, v: c[key] }));
  const cell = (title, svg) => `<div class="card"><h3>${esc(title)}</h3>${svg}</div>`;
  const delta = d.areas.map((a, i) => `<span class="chip dot" style="--c:${LINE[i]}">${esc(a.district)} ${(() => { const v = change(t.rent[i].points); return v == null ? '–' : `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))}%`; })()}</span>`).join('');
  return `<section id="trends"><div class="row"><h2>Trends</h2><div class="chips">${delta}</div></div>
    <div class="grid2 trends">${cell('Rent, HK$ per sq ft', lineChart(S(t.rent)))}${cell('Air quality, AQHI', lineChart(S(aq)))}${cell('Rent to income, %', lineChart(S(t.rentToIncome)))}
    <div class="card"><h3>Against all 18 districts</h3><div style="display:grid;gap:14px">${[
      ['Income', 'median_hh_income', fmt], ['Air quality', 'aqhi_12m', f1], ['Density', 'density_per_km2', fmt], ['Facilities', 'facilities_per_10k', f1], ['Rent to income', 'rent_to_income_pct', f1],
    ].map(([n, k, f]) => `<div style="display:grid;grid-template-columns:110px 1fr;align-items:center;gap:12px"><span class="sub">${n}</span>${strip(by(k), top, f)}</div>`).join('')}</div></div></div></section>`;
}

export function testsSection(d) {
  const e = d.evidence, st = e.stability, win = d.areas[0].district, wr = st.rows.find(r => r.district === win) || { pFirst: 0, pTop3: 0 }, few = st.rows.length <= 3;
  const keep = st.leaveOut.filter(l => l.top3[0] === win).length;
  const verdict = (p, hi, mid, lab) => `<span class="chip ${p >= hi ? 'good' : p >= mid ? 'warn' : 'bad'}">${p >= hi ? lab[0] : p >= mid ? lab[1] : lab[2]}</span>`;

  // 1. stability
  const rows = st.rows.slice(0, 6), W = 520, L = 120, RM = 90, ROW = 30;
  const bars = rows.map((r, i) => { const y = i * ROW + 2, ti = d.areas.findIndex(a => a.district === r.district), c = ti >= 0 ? LINE[ti] : 'var(--ring)';
    return `<text class="lbl" x="${L - 12}" y="${y + 14}" text-anchor="end" ${ti >= 0 ? `style="fill:${c};font-weight:600"` : ''}>${esc(r.district)}</text>${few ? '' : `<rect x="${L}" y="${y}" width="${(W - L - RM) * r.pTop3}" height="8" rx="4" fill="${c}" opacity=".3"/>`}<rect x="${L}" y="${y + (few ? 5 : 11)}" width="${Math.max(2, (W - L - RM) * r.pFirst)}" height="${few ? 12 : 8}" rx="4" fill="${c}"/><text x="${L + (W - L - RM) * r.pFirst + 8}" y="${y + (few ? 15 : 19)}" class="num">${pct(r.pFirst)}</text>`; }).join('');
  // 3. budget fit
  const fit = e.fit; let fitCard = '<div class="empty">Add a rent budget</div>';
  if (fit) {
    const mk = (name, color, w) => w && ({ name, color, lo: w.lo, hi: w.hi, mid: w.p, label: `${pct(w.p)} · ${w.k}/${w.n}`, title: `${pct(w.p)} (${w.k} of ${w.n})` });
    const rws = [...fit.perArea.map((r, i) => mk(r.district, LINE[i], r)), mk('Others', 'var(--mfg)', fit.rest)].filter(Boolean);
    fitCard = `<div class="stat"><div class="big num">${fit.top ? pct(fit.top.p) : '–'}</div><div class="sub">fit HK$${fmt(fit.budget)}</div></div>${intervalPlot(rws, { min: 0, max: Math.max(0.15, ...rws.map(r => r.hi)) * 1.05 })}${fit.test ? `<div class="chips"><span class="chip">${pfmt(fit.test.p)}</span></div>` : ''}`;
  }
  // 2. price
  const pr = e.price.rows.filter(r => r.ci), allv = pr.flatMap(r => [r.ci.lo, r.ci.hi]).concat(e.price.restMedian || []);
  const prows = pr.map(r => { const i = d.areas.findIndex(a => a.district === r.district); return { name: r.district, color: LINE[i], lo: r.ci.lo, hi: r.ci.hi, mid: r.ci.median, label: `HK$${f1(r.ci.median)}`, title: `n=${r.ci.n}` }; });
  const pchips = pr.map(r => { const i = d.areas.findIndex(a => a.district === r.district), m = r.vsRest; return `<span class="chip dot" style="--c:${LINE[i]}">${esc(r.district)} ${m ? `${m.effect < 0 ? 'cheaper' : 'dearer'} · ${pfmt(m.p)}` : ''}</span>`; }).join('');
  return `<section id="tests"><h2>Tests</h2>
    <div class="grid3 tests">
    <div class="card"><h3>Weights ${verdict(few ? wr.pFirst : wr.pTop3, 0.8, 0.5, ['Stable', 'Mostly stable', 'Fragile'])}</h3><div class="stat"><div class="big num">${pct(wr.pFirst)}</div><div class="sub">${esc(win)} first · ${fmt(st.draws)} re-weightings · ${keep}/${st.leaveOut.length} without one criterion</div></div><div style="height:16px"></div><svg class="chart" viewBox="0 0 ${W} ${rows.length * ROW + 4}" role="img" aria-label="How often each district ranks first">${bars}</svg></div>
    <div class="card"><h3>Budget ${fit && fit.top ? verdict(fit.top.p, 0.6, 0.25, ['Plenty', 'Some', 'Few']) : ''}</h3>${fitCard}</div>
    <div class="card"><h3>Price per sq ft</h3>${prows.length ? intervalPlot(prows, { min: Math.min(...allv) * 0.9, max: Math.max(...allv) * 1.08, ref: e.price.restMedian, refLabel: `Others HK$${f1(e.price.restMedian)}`, left: 130 }) : ''}<div style="height:12px"></div><div class="chips">${pchips}</div></div></div></section>`;
}
