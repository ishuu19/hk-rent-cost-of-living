import { $, esc } from './util.js';
import * as v from './sheetview.js';
import { sheetTables, csvOf } from './tables.js';

let D = null, ui = { sort: '', type: '' }, cur = '', saved = new Map(), view = 'cards';
try { view = localStorage.getItem('view') === 'tables' || location.hash === '#tables' ? 'tables' : 'cards'; } catch { /* ignore */ }
try { saved = new Map(JSON.parse(localStorage.getItem('shortlist') || '[]')); } catch { /* ignore */ }
const persist = () => { try { localStorage.setItem('shortlist', JSON.stringify([...saved])); } catch { /* ignore */ } };
const form = $('#form'), out = $('#out'), search = $('#search'), go = $('#go');

/* sheet value <-> form field */
const hhmm = x => { const t = String(x).match(/(\d{1,2}):(\d{2})/); if (t) return `${t[1].padStart(2, '0')}:${t[2]}`; const n = Number(x); if (!Number.isFinite(n)) return String(x || ''); const m = Math.round(n * 1440); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const read = () => Object.fromEntries(new FormData(form));
const write = o => { for (const [k, val] of Object.entries(o)) { const el = form.elements[k]; if (!el) continue; const x = k.endsWith('Time') ? hhmm(val) : val; if (el instanceof RadioNodeList) el.value = x; else el.value = x; } };

const skeleton = () => { out.innerHTML = '<div class="sk" style="height:220px"></div><div class="grid3"><div class="sk" style="height:300px"></div><div class="sk" style="height:300px"></div><div class="sk" style="height:300px"></div></div>'; };

function drawList() {
  const panel = $('#listpanel'); if (!panel) return;
  panel.innerHTML = v.listings(D, cur, ui, new Set(saved.keys()));
  const t = $('#ftype'); const types = v.typesIn(D, cur); t.innerHTML = '<option value="">All types</option>' + types.map(x => `<option value="${esc(x)}">${esc(x.replace('_', ' '))}</option>`).join(''); t.value = types.includes(ui.type) ? ui.type : (ui.type = '');
}
const drawShort = () => { const el = $('#shortbody'); if (el) el.innerHTML = v.shortlist([...saved.values()]); };

function drawView() {
  const el = $('#view'); if (!el || !D) return;
  const names = v.areaNames(D);
  if (view === 'tables') { el.innerHTML = `<p class="sub lead">These are the blocks of your Finder tab, cell for cell.</p>${sheetTables(D)}`; return; }
  el.innerHTML = `${v.inputsStrip(D)}<section id="areas">${v.areaCards(D.areas)}</section>
    <section id="listings"><div class="row"><h2>Listings in these areas</h2><div class="tabs" role="tablist" aria-label="Area">${names.map((n, i) => `<button type="button" role="tab" id="tab${i}" aria-selected="${n === cur}" data-area="${esc(n)}">${esc(n)}</button>`).join('')}</div></div>
    <div class="toolbar"><label>Sort by<select id="sort"><option value="">Sheet order</option><option value="rent">Lowest rent</option><option value="psf">Lowest HK$ per sq ft</option><option value="size">Largest</option><option value="new">Newest</option></select></label><label>Type<select id="ftype"></select></label></div>
    <div id="listpanel" role="tabpanel"></div></section>
    <section id="shortlist"><div class="row"><h2>Your shortlist</h2></div><div id="shortbody"></div></section>${v.commute(D)}${v.removed(D)}`;
  $('#sort').value = ui.sort; drawList(); drawShort();
}

function render(d) {
  D = d;
  const names = v.areaNames(d); cur = names.includes(cur) ? cur : names[0] || '';
  const warn = d.status ? `<div class="alert"><span class="chip warn">${esc(d.status)}</span></div>` : '';
  const top = d.areas[0];
  out.innerHTML = `<div class="resulthead"><div><h1>${top ? `${esc(top.label)} fits you best` : 'Where to live'}</h1><p class="sub">${d.areas.length ? `Top ${d.areas.length} of the areas in your sheet, ${esc(d.removedCount || '')}.` : 'No area fits yet.'}</p></div>
    <div class="seg view" role="group" aria-label="How to show the results"><input type="radio" name="viewmode" id="vw1" value="cards"${view === 'cards' ? ' checked' : ''}><label for="vw1">Cards</label><input type="radio" name="viewmode" id="vw2" value="tables"${view === 'tables' ? ' checked' : ''}><label for="vw2">Sheet tables</label></div></div>${warn}<div id="view"></div>`;
  drawView();
  $('#stamp').textContent = `Sheet read ${new Date(d.readAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  if (top) document.title = `${top.label} · HK Home Finder`;
}

const collapse = on => { const det = $('#inputs'); const narrow = matchMedia('(max-width:900px)').matches; if (on && narrow) det.open = false; if (!on) det.open = true; $('#summaryChips').textContent = on ? [form.elements.school.value, form.elements.rentBudget.value && `HK$${Number(form.elements.rentBudget.value).toLocaleString('en-HK')}`].filter(Boolean).join(' · ') : ''; };

const setSchoolOption = val => { const sel = $('#school'); if (val && ![...sel.options].some(o => o.value === val)) sel.insertAdjacentHTML('afterbegin', `<option value="${esc(val)}">${esc(val)}</option>`); };
let routing = false;
/** Areas without live routes: ask the server to fetch them from Google Maps into the sheet, then show the sheet again. */
async function liveRoutes(d) {
  if (routing || !d.areas.some(a => !a.liveSchool || !a.liveWork)) return;
  routing = true;
  const note = $('#areas'); note?.insertAdjacentHTML('afterbegin', '<div class="alert" id="routing"><span class="chip">Fetching live routes from Google Maps…</span></div>');
  try {
    const r = await fetch('/api/finder?sheet=1&commute=1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const n = await r.json();
    if (r.ok) { render(n); if (n.commuteNote) $('#areas')?.insertAdjacentHTML('afterbegin', `<div class="alert"><span class="chip warn">${esc(/GOOGLE_MAPS_API_KEY/.test(n.commuteNote) ? 'Live routes are off here, showing the sheet\u2019s own estimates' : n.commuteNote)}</span></div>`); }
    else $('#routing')?.replaceChildren(Object.assign(document.createElement('span'), { className: 'chip warn', textContent: n.error || 'Live routes unavailable' }));
  } catch { $('#routing')?.remove(); }
  finally { routing = false; }
}
let busy = false;
async function call(body) {
  const r = await fetch('/api/finder?sheet=1', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || 'Failed');
  return d;
}
async function run(ev) {
  ev?.preventDefault();
  if (busy) return; busy = true;
  go.disabled = true; go.textContent = 'Updating your sheet…'; out.setAttribute('aria-busy', 'true'); skeleton();
  try { const d = await call(read()); setSchoolOption(d.inputs.school); write(d.inputs); render(d); collapse(true); out.scrollIntoView({ block: 'start' }); liveRoutes(d); }
  catch (e) { out.innerHTML = `<div class="empty" role="alert">${esc(e.message)}<div style="margin-top:12px"><button class="btn" type="button" id="retry">Try again</button></div></div>`; $('#retry')?.addEventListener('click', () => run()); }
  finally { busy = false; go.disabled = false; go.textContent = 'Find my areas'; out.setAttribute('aria-busy', 'false'); }
}

async function init() {
  $('#theme').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('theme', document.documentElement.dataset.theme); } catch { /* ignore */ }
  });
  $('#share').addEventListener('click', e => { navigator.clipboard?.writeText(location.origin + '/').then(() => { e.target.textContent = 'Link copied'; setTimeout(() => { e.target.textContent = 'Copy link'; }, 2000); }); });
  form.addEventListener('submit', run);
  out.addEventListener('click', e => {
    const tab = e.target.closest('[role=tab]');
    if (tab && D) { cur = tab.dataset.area; out.querySelectorAll('[role=tab]').forEach(b => b.setAttribute('aria-selected', String(b === tab))); drawList(); return; }
    const h = e.target.closest('.heart');
    if (h && D) {
      const id = h.dataset.id;
      if (saved.has(id)) saved.delete(id);
      else { const l = D.listings.find(x => (x.url || x.title) === id); if (l) saved.set(id, { id, title: l.title, url: l.url, rent: l.rent, area: l.area }); }
      persist(); drawList(); drawShort(); return;
    }
    const csv = e.target.closest('[data-csv]');
    if (csv && D?.tables?.[csv.dataset.csv]) { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csvOf(D.tables[csv.dataset.csv])], { type: 'text/csv' })), download: `finder-${csv.dataset.csv}.csv` }); a.click(); URL.revokeObjectURL(a.href); return; }
    if (e.target.id === 'copyshort') navigator.clipboard?.writeText([...saved.values()].map(l => `${l.title} | ${l.area} | HK$${l.rent} | ${l.url}`).join('\n')).then(() => { e.target.textContent = 'Copied'; });
  });
  out.addEventListener('change', e => {
    if (e.target.name === 'viewmode') { view = e.target.value; try { localStorage.setItem('view', view); history.replaceState(null, '', view === 'tables' ? '#tables' : location.pathname); } catch { /* ignore */ } drawView(); return; } if (e.target.id === 'sort') { ui.sort = e.target.value; drawList(); } if (e.target.id === 'ftype') { ui.type = e.target.value; drawList(); } });
  skeleton();
  const loadMeta = fetch('/api/finder').then(r => r.json()).then(m => {            // the lists load in the background; the sheet results do not wait for them
    const keepS = form.elements.school.value, keepW = form.elements.work.value;
    const opts = m.schools.map(x => x.short); if (keepS && !opts.includes(keepS)) opts.unshift(keepS);
    $('#school').innerHTML = opts.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('') + '<option value="">None</option>'; $('#school').value = keepS;
    $('#workplaces').innerHTML = m.workplaces.map(w => `<option value="${esc(w)}">`).join(''); form.elements.work.value = keepW;
  }).catch(() => {});
  try { const d = await call(); setSchoolOption(d.inputs.school); write(d.inputs); render(d); collapse(true); liveRoutes(d); }       // first view: exactly what the sheet shows now, nothing written
  catch (e) { out.innerHTML = `<div class="empty" role="alert">${esc(e.message)}</div>`; }
  await loadMeta;
}
init();
