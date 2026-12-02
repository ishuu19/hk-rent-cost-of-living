// Renders the Google Sheet's Finder results exactly as the sheet shows them. Every server string goes through esc().
import { esc, fmt, f1, safeUrl, LINE } from './util.js';

const chips = a => `<div class="chips">${a.filter(Boolean).map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div>`;
const money = v => (typeof v === 'number' ? 'HK$' + fmt(v) : esc(v || '–'));
const mins = (v, live) => (v != null ? `${v} min${live ? '' : ' <span class="sub">est.</span>'}` : '<span class="sub">–</span>');

const pc = v => (v == null ? '–' : `${Math.round(v * 100)}%`);
const pc1 = v => (v == null ? '–' : `${v > 0 ? '+' : ''}${(Math.round(v * 1000) / 10).toString()}%`);
const SCORE_LABELS = [['vibe', 'Vibe'], ['qol', 'Quality of life'], ['rent', 'Rent'], ['groceries', 'Groceries'], ['commute', 'Commute']];

/** The sheet's own inputs, as read from Finder!B4:B18 (so the page and the sheet visibly agree). */
export function inputsStrip(d) {
  const L = d.labels || {}, I = d.inputs || {};
  const hhmm = x => { const t = String(x).match(/(\d{1,2}):(\d{2})/); if (t) return `${t[1].padStart(2, '0')}:${t[2]}`; const n = Number(x); if (!Number.isFinite(n) || n > 1) return String(x); const m = Math.round(n * 1440); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  const NAMES = { school: 'School', work: 'Work', rentBudget: 'Rent budget', groceryBudget: 'Grocery budget', minBeds: 'Min bedrooms', minSize: 'Min size', priority: 'Priority', mode: 'Travel by', vibe: 'Vibe', qol: 'Quality of life' };
  const keys = ['school', 'work', 'rentBudget', 'groceryBudget', 'minBeds', 'minSize', 'priority', 'mode', 'vibe', 'qol'];
  const fmtv = (k, v) => (/Budget$/.test(k) ? money(Number(String(v).replace(/[^\d.]/g, ''))) : v);
  return `<div class="inputs" aria-label="Inputs in the sheet">${keys.filter(k => I[k] !== '' && I[k] != null).map(k => `<span class="inp"><b>${esc(NAMES[k] || k)}</b> ${esc(fmtv(k, I[k]))}</span>`).join('')}<span class="inp"><b>Leave for work</b> ${esc(hhmm(I.workTime))}</span><span class="inp"><b>Leave school</b> ${esc(hhmm(I.schoolTime))}</span></div>`;
}

const firstRoute = t => String(t || '').replace(/^[^:]*:\s*/, '');
const fact = (k, v, sub) => `<div class="fact"><dt>${k}</dt><dd class="num">${v}${sub ? `<small>${sub}</small>` : ''}</dd></div>`;

export function areaCards(areas) {
  if (!areas.length) return '<div class="empty">The sheet has no area that fits these details. Try a higher rent budget or fewer minimums.</div>';
  return `<div class="podium">${areas.map((a, i) => `<article class="area${i === 0 ? ' first' : ''}" style="--c:${LINE[i]}">
    <header class="sign"><span class="rank" aria-label="Rank ${a.rank ?? i + 1}">${a.rank ?? i + 1}</span><div class="name"><h3>${esc(a.label)}</h3>${a.district ? `<span>${esc(a.district)}</span>` : ''}</div><div class="match"><b class="num">${a.score ?? '–'}</b><span>match</span></div></header>
    <div class="body">
      ${chips([...(a.why || '').split(/,\s+(?=weakest|budget|money)/i), a.stable])}
      <div class="cols">
        <div class="bars" aria-label="Score by factor">${SCORE_LABELS.map(([k, t]) => { const v = a.scores?.[k]; return `<div class="bar"><span>${t}</span><span class="track"><i style="width:${Math.max(0, Math.min(100, v ?? 0))}%"></i></span><b class="num">${v ?? '–'}</b></div>`; }).join('')}</div>
        <dl class="facts">
          ${fact('Listings that match', a.matching ?? '–')}
          ${fact('Typical rent', esc(String(a.rentText || '–').replace(/\s*\(.*$/, '')), [String(a.rentText || '').match(/\((.*)\)/)?.[1], a.matching === 0 ? 'district estimate, no live listing' : a.rentBasis].filter(Boolean).map(esc).join(' · '))}
          ${fact('To school', mins(a.commuteSchool, a.liveSchool))}${fact('To work', mins(a.commuteWork, a.liveWork))}
          ${fact('Groceries', money(a.groceries))}${fact('Air quality (AQHI)', a.aqhi != null ? f1(a.aqhi) : '–')}
          ${fact('Cost against income', pc(a.costIncome), esc(a.budget || ''))}${fact('Local median income', a.medianIncome != null ? 'HK$' + fmt(a.medianIncome) : '–')}
          ${fact('Local rent to income', a.rentToIncome != null ? f1(a.rentToIncome) + '%' : '–')}${fact('Households renting', pc(a.renting))}
          ${fact('Listings per 1,000 homes', a.listingsPer1000 != null ? f1(a.listingsPer1000) : '–')}${fact('Rent, last 12 months', pc1(a.rentChange))}
        </dl>
      </div>
      ${a.liveSchool || a.liveWork || a.routeSchool || a.routeWork ? `<div class="routes">${a.liveSchool || a.routeSchool ? `<p><b>To school</b> ${esc(firstRoute(a.liveSchool || a.routeSchool))}</p>` : ''}${a.liveWork || a.routeWork ? `<p><b>To work</b> ${esc(firstRoute(a.liveWork || a.routeWork))}</p>` : ''}</div>` : ''}
    </div></article>`).join('')}</div>`;
}

export const areaNames = d => [...new Set(d.listings.map(l => l.area))];
export const sortRows = (rows, sort) => {
  const by = { rent: (x, y) => rentNum(x) - rentNum(y), psf: (x, y) => (x.psf ?? 1e9) - (y.psf ?? 1e9), size: (x, y) => (y.sqft ?? 0) - (x.sqft ?? 0), new: (x, y) => String(y.posted).localeCompare(String(x.posted)) }[sort];
  return by ? [...rows].sort(by) : rows;       // default: the sheet's own order
};
export const rentNum = l => Number(String(l.rent).replace(/[^\d.]/g, '')) || 0;

export function listings(d, area, ui = {}, saved = new Set()) {
  const all = d.listings.filter(l => l.area === area), real = all.filter(l => !l.none);
  const rows = sortRows(real.filter(l => !ui.type || l.type === ui.type), ui.sort);
  if (!real.length) return '<div class="empty">The sheet has no matching listings in this area</div>';
  const body = rows.map(l => {
    const u = safeUrl(l.url), id = l.url || l.title, on = saved.has(id);
    const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${l.title} ${l.hood} ${l.district} Hong Kong`)}`;
    return `<tr><td class="sv"><button type="button" class="heart${on ? ' on' : ''}" data-id="${esc(id)}" data-area="${esc(area)}" aria-pressed="${on}" aria-label="${on ? 'Remove from' : 'Add to'} shortlist">${on ? '♥' : '♡'}</button></td>
      <td>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(l.title || 'Listing')}</a>` : esc(l.title || 'Listing')}
      <div class="chips" style="margin-top:6px">${l.pick ? `<span class="chip ${/Recommended/.test(l.pick) ? 'good' : ''}">${esc(l.pick)}</span>` : ''}${l.cheaper != null && l.cheaper > 0.05 ? `<span class="chip good">${Math.round(l.cheaper * 100)}% cheaper than area</span>` : l.cheaper != null && l.cheaper < -0.1 ? `<span class="chip warn">${Math.round(-l.cheaper * 100)}% dearer than area</span>` : ''}${l.score != null ? `<span class="chip">Score ${f1(l.score)}</span>` : ''}</div>
      <div class="sub" style="margin-top:6px">${esc(l.hood)}${l.hood ? ' · ' : ''}${esc(l.district)}${l.posted ? ' · posted ' + esc(l.posted) : ''} · <a href="${esc(map)}" target="_blank" rel="noopener noreferrer">Map</a></div></td>
      <td>${esc((l.type || '').replace('_', ' '))}</td><td class="r num">${fmt(l.sqft)}</td><td class="r num">${l.beds ?? '–'}</td><td class="r num">${l.psf != null ? f1(l.psf) : '–'}</td><td class="r num"><b>${esc(l.rent)}</b></td></tr>`;
  }).join('');
  return `<div class="table"><table><caption class="sr">Listings in ${esc(area)}</caption><thead><tr><th class="sv"></th><th>Listing</th><th>Type</th><th class="r">Sq ft</th><th class="r">Beds</th><th class="r">HK$/sq ft</th><th class="r">Rent (HK$)</th></tr></thead><tbody>${body || '<tr><td colspan="7" class="sub">No listings match this filter</td></tr>'}</tbody></table></div>`;
}
export const typesIn = (d, area) => [...new Set(d.listings.filter(l => l.area === area && !l.none).map(l => l.type).filter(Boolean))];

export function commute(d) {
  const rows = d.commute || [];
  const block = (title, rs) => {
    rs = rs.filter(r => r && r[1]);
    if (!rs.length) return '';
    return `<h3 class="sub-h">${title}</h3><div class="table"><table><caption class="sr">${title}</caption><thead><tr><th>#</th><th>Route</th><th class="r">Min</th></tr></thead><tbody>${rs.map(r => { const m = [...r].slice(2).reverse().find(c => c !== '' && c != null && !isNaN(Number(c))); return `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td class="r num">${m != null ? esc(m) : '<span class="sub">…</span>'}</td></tr>`; }).join('')}</tbody></table></div>`;
  };
  const html = block('Commute to work', rows.slice(1, 4)) + block('Commute to school', rows.slice(6, 9));
  return html ? `<section id="transit"><h2>Commute from the sheet</h2>${html}</section>` : '';
}

export function removed(d) {
  const rows = d.removed;
  if (rows.length < 3) return '';
  return `<section id="removed"><details class="card"><summary>${esc(rows[0].slice(1).find(Boolean) || 'Areas removed')}</summary><div class="table" style="margin-top:12px"><table><tbody>${rows.slice(1).map((r, i) => `<tr>${r.slice(0, 6).map(c => i === 0 ? `<th>${esc(c)}</th>` : `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details></section>`;
}

export function shortlist(items) {
  if (!items.length) return '<div class="empty">Tap ♡ on a listing to save it here</div>';
  return `<div class="table"><table><caption class="sr">Saved listings</caption><tbody>${items.map(l => { const u = safeUrl(l.url); return `<tr><td class="sv"><button type="button" class="heart on" data-id="${esc(l.id)}" aria-label="Remove from shortlist">♥</button></td><td>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(l.title || 'Listing')}</a>` : esc(l.title || 'Listing')}</td><td>${esc(l.area)}</td><td class="r num"><b>${esc(l.rent)}</b></td></tr>`; }).join('')}</tbody></table></div><div class="row"><span class="sub">${items.length} saved</span><button class="btn" type="button" id="copyshort">Copy list</button></div>`;
}
