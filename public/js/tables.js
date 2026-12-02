// "Tables" view: the Finder tab's own blocks, cell for cell, with the sheet's own headings.
import { esc, safeUrl } from './util.js';

const cell = (v, h = '') => {
  const t = String(v ?? '');
  const u = safeUrl(t);
  if (u) return `<td><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">Open listing</a></td>`;
  const numeric = /^-?[\d,.]+%?$/.test(t) || /^HK\$[\d,.]+/.test(t);
  return `<td class="${numeric ? 'r num' : ''}${/why|title|route/i.test(h) ? ' wide' : ''}">${esc(t)}</td>`;
};

const sentence = x => { const t = String(x).toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
function one(id, t, note) {
  if (!t || (!t.rows.length && !t.title)) return '';
  const head = t.header.some(Boolean) ? `<thead><tr>${t.header.map(h => `<th scope="col" class="${/^(rent|size|match|bedrooms|hk\$|cheaper|listing score|no\.|rank|avg)/i.test(h) ? 'r' : ''}">${esc(h)}</th>`).join('')}</tr></thead>` : '';
  const body = t.rows.map(r => `<tr>${r.map((v, i) => cell(v, t.header[i])).join('')}</tr>`).join('');
  return `<section class="sheetblock" id="t-${id}"><div class="row"><div><h2>${esc(sentence(t.title || id))}</h2>${note ? `<p class="sub">${esc(note)}</p>` : ''}</div><button class="btn small" type="button" data-csv="${id}">Download CSV</button></div>
    <div class="table"><table><caption class="sr">${esc(t.title || id)}</caption>${head}<tbody>${body || `<tr><td class="sub" colspan="${Math.max(1, t.header.length)}">The sheet has no rows here</td></tr>`}</tbody></table></div></section>`;
}

export function sheetTables(d) {
  const T = d.tables;
  if (!T) return '<div class="empty">The sheet tables are not available</div>';
  return one('top', T.top, 'Finder, rows 22 to 26') + one('listings', T.listings, 'Finder, rows 29 to 39') + one('removed', T.removed, 'Finder, rows 42 to 48') + one('commute', T.commute, 'Finder, rows 50 to 59');
}

export function csvOf(t) {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [t.header.length ? t.header : null, ...t.rows].filter(Boolean).map(r => r.map(q).join(',')).join('\n');
}
