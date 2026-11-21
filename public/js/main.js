import { $, esc, LINE } from './util.js';
import * as v from './views.js';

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
  out.innerHTML = `<section id="areas" style="gap:20px">${warn}${v.hero(d.areas)}${v.areaCards(d.areas)}</section>${v.scoreSection(d)}${v.listingsSection(d)}${v.transitSection(d)}${v.trendsSection(d)}${v.testsSection(d)}`;
  const panel = $('#listpanel'), tabs = [...out.querySelectorAll('[role=tab]')];
  const show = i => { tabs.forEach((b, j) => { b.setAttribute('aria-selected', String(i === j)); b.tabIndex = i === j ? 0 : -1; }); panel.setAttribute('aria-labelledby', `tab${i}`); panel.innerHTML = v.listTable(d.areas[i]); };
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => show(i));
    b.addEventListener('keydown', e => { const n = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length : null; if (n != null) { e.preventDefault(); show(n); tabs[n].focus(); } });
  });
  show(0);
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
