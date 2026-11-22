// Renders the Google Sheet's Finder results exactly as the sheet shows them. Every server string goes through esc().
import { esc, fmt, f1, safeUrl, LINE } from './util.js';

const chips = a => `<div class="chips">${a.filter(Boolean).map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div>`;
const money = v => (typeof v === 'number' ? 'HK$' + fmt(v) : esc(v || '–'));
const mins = (v, live) => (v != null ? `${v} min${live ? '' : ' <span class="sub">est.</span>'}` : '<span class="sub">–</span>');

export function areaCards(areas) {
  if (!areas.length) return '<div class="empty">The sheet shows no matching areas</div>';
  return `<div class="grid3">${areas.map((a, i) => `<article class="card area" style="--c:${LINE[i]}">
    <header><div><div class="rank">#${a.rank ?? i + 1}</div><h3>${esc(a.label)}</h3></div><div class="score num">${a.score ?? '–'}</div></header>
    <div class="meter" role="meter" aria-valuenow="${a.score ?? 0}" aria-valuemin="0" aria-valuemax="100" aria-label="Match score"><i style="width:${Math.min(100, a.score ?? 0)}%"></i></div>
    ${chips((a.why || '').split(/,\s+(?=weakest|budget|money)/i))}
    <dl class="kv"><dt>Matching listings</dt><dd class="num">${a.matching ?? '–'}</dd><dt>Typical rent</dt><dd class="num">${esc(a.rentText || '–')}${a.matching === 0 ? '<span class="sub" style="display:block">district estimate, no live listing</span>' : ''}</dd><dt>Groceries</dt><dd class="num">${money(a.groceries)}</dd>
    <dt>To school</dt><dd class="num">${mins(a.commuteSchool, a.liveSchool)}</dd><dt>To work</dt><dd class="num">${mins(a.commuteWork, a.liveWork)}</dd><dt>AQHI</dt><dd class="num">${a.aqhi != null ? f1(a.aqhi) : '–'}</dd></dl>
    ${a.liveSchool || a.liveWork ? `<div class="sub">${a.liveSchool ? '<b>School</b> ' + esc(a.liveSchool.replace(/^[^:]*:\s*/, '')) : ''}${a.liveSchool && a.liveWork ? '<br><br>' : ''}${a.liveWork ? '<b>Work</b> ' + esc(a.liveWork.replace(/^[^:]*:\s*/, '')) : ''}</div>` : ''}</article>`).join('')}</div>`;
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
