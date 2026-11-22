import { $, esc, LINE } from './util.js';
import * as v from './views.js';

let hooks = null, DATA = null, ui = { sort: 'score', type: '', inBudget: false }, saved = new Map();
try { saved = new Map(JSON.parse(localStorage.getItem('shortlist') || '[]')); } catch { /* ignore */ }
const persist = () => { try { localStorage.setItem('shortlist', JSON.stringify([...saved])); } catch { /* ignore */ } };
const form = $('#form'), out = $('#out'), search = $('#search'), go = $('#go');
const EXAMPLE = { name: '', income: '15000', household: '1', school: 'HKBU', work: 'Mong Kok', workTime: '08:30', schoolTime: '08:00', mode: 'Both (fastest)', priority: 'School', rentBudget: '8000', groceryBudget: '3000', minBeds: '0', minSize: '250', vibe: 'Quiet', qol: 'High', commute: true };

/* ---- form state (shareable through the URL hash) ---- */
const read = () => { const o = Object.fromEntries(new FormData(form)); o.commute = form.elements.commute.checked; return o; };
const write = o => { for (const [k, val] of Object.entries(o)) { const el = form.elements[k]; if (!el) continue; if (el instanceof RadioNodeList) el.value = val; else if (el.type === 'checkbox') el.checked = !!val; else el.value = val; } };
const saveHash = o => { try { history.replaceState(null, '', '#' + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(o)))))); } catch { /* ignore */ } };
const loadHash = () => { try { return JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(location.hash.slice(1)))))); } catch { return null; } };

/* ---- rendering ---- */
const skeleton = () => { out.innerHTML = '<div class="sk" style="height:220px"></div><div class="grid3"><div class="sk" style="height:300px"></div><div class="sk" style="height:300px"></div><div class="sk" style="height:300px"></div></div>'; };

function render(d) {
  if (!d.areas.length) { out.innerHTML = '<div class="empty">No matching areas</div>'; return; }
  const warn = d.warnings.length ? `<div class="alert">${d.warnings.map(w => `<span class="chip warn">${esc(w)}</span>`).join('')}</div>` : '';
  out.innerHTML = `<section id="areas" style="gap:20px">${warn}${v.hero(d.areas)}${v.areaCards(d.areas, d.inputs.income)}</section>${v.scoreSection(d)}${v.listingsSection(d)}<section id="shortlist"><div class="row"><h2>Shortlist</h2></div><div id="shortbody"></div></section>${v.transitSection(d)}${v.trendsSection(d)}${v.testsSection(d)}`;
  DATA = d; let cur = 0;
  const panel = $('#listpanel'), tabs = [...out.querySelectorAll('[role=tab]')], ftype = $('#ftype');
  const drawShort = () => { $('#shortbody').innerHTML = v.shortlist([...saved.values()], d.inputs.income); };
  const drawList = () => { const a = d.areas[cur]; panel.innerHTML = v.listTable(a, ui, new Set(saved.keys())); $('#fcount').textContent = `${v.sortFilter(a.listings, ui).length} of ${a.listings.length}`; };
  const show = i => { cur = i; tabs.forEach((b, j) => { b.setAttribute('aria-selected', String(i === j)); b.tabIndex = i === j ? 0 : -1; }); panel.setAttribute('aria-labelledby', `tab${i}`);
    ftype.innerHTML = '<option value="">All types</option>' + v.listingTypes(d.areas[i]).map(t => `<option value="${esc(t)}">${esc(t.replace('_', ' '))}</option>`).join(''); ftype.value = ui.type = v.listingTypes(d.areas[i]).includes(ui.type) ? ui.type : ''; drawList(); };
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => show(i));
    b.addEventListener('keydown', e => { const n = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length : null; if (n != null) { e.preventDefault(); show(n); tabs[n].focus(); } });
  });
  $('#sort').value = ui.sort; $('#fbudget').checked = ui.inBudget;
  $('#sort').addEventListener('change', e => { ui.sort = e.target.value; drawList(); });
  ftype.addEventListener('change', e => { ui.type = e.target.value; drawList(); });
  $('#fbudget').addEventListener('change', e => { ui.inBudget = e.target.checked; drawList(); });
  hooks = { drawList, drawShort, d };
  drawShort(); show(0);
  $('#stamp').textContent = `${d.listingsTotal.toLocaleString('en-HK')} listings · ${new Date(d.dataAsOf).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
  document.title = `${d.areas[0].district} · HK Home Finder`;
}

const collapse = on => { search.classList.toggle('collapsed', on); if (on) $('#summaryChips').innerHTML = v.summary({ name: form.elements.name.value, school: form.elements.school.value, work: form.elements.work.value, rentBudget: form.elements.rentBudget.value, vibe: form.elements.vibe.value }); };

/* ---- run ---- */
let busy = false;
async function run(ev) {
  ev?.preventDefault();
  if (busy) return; busy = true;
  const body = read(); saveHash(body);
  go.disabled = true; go.textContent = 'Finding…'; out.setAttribute('aria-busy', 'true'); skeleton();
  try {
    const r = await fetch('/api/finder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Failed');
    render(d); collapse(true);
    $('#areas')?.scrollIntoView({ block: 'start' });
  } catch (e) {
    out.innerHTML = `<div class="empty" role="alert">${esc(e.message)}<div style="margin-top:12px"><button class="btn" type="button" id="retry">Try again</button></div></div>`;
    $('#retry')?.addEventListener('click', () => run());
  } finally { busy = false; go.disabled = false; go.textContent = 'Find areas'; out.setAttribute('aria-busy', 'false'); }
}

async function init() {
  $('#theme').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('theme', document.documentElement.dataset.theme); } catch { /* ignore */ }
  });
  $('#edit').addEventListener('click', () => { collapse(false); form.elements.income.focus(); });
  form.addEventListener('submit', run);
  out.addEventListener('click', e => {                          // one delegated handler for the shortlist hearts and the copy button
    if (!hooks) return;
    const h = e.target.closest('.heart');
    if (h) {
      const id = h.dataset.id;
      if (saved.has(id)) saved.delete(id);
      else for (const a of hooks.d.areas) { const l = a.listings.find(x => x.id === id); if (l) saved.set(id, { id, title: l.title, url: l.url, rent: l.rent, sqft: l.sqft, area: a.district }); }
      persist(); hooks.drawList(); hooks.drawShort(); return;
    }
    if (e.target.id === 'copyshort') navigator.clipboard?.writeText([...saved.values()].map(l => `${l.title} | ${l.area} | HK$${l.rent} | ${l.url}`).join('\n')).then(() => { e.target.textContent = 'Copied'; });
  });
  $('#share').addEventListener('click', e => { navigator.clipboard?.writeText(location.href).then(() => { e.target.textContent = 'Link copied'; setTimeout(() => { e.target.textContent = 'Copy link'; }, 2000); }); });
  skeleton();
  try {
    const m = await (await fetch('/api/finder')).json();
    $('#school').innerHTML = m.schools.map(s => `<option value="${esc(s.short)}">${esc(s.short)}</option>`).join('') + '<option value="">None</option>';
    $('#workplaces').innerHTML = m.workplaces.map(w => `<option value="${esc(w)}">`).join('');
  } catch { $('#school').innerHTML = '<option value="HKBU">HKBU</option>'; }
  write({ ...EXAMPLE, ...(loadHash() || {}) });
  run();
}
init();
