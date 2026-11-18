// Scraper window: detects tables on the tab you opened it from, previews them, exports CSV, and (on 28Hse /
// Squarefoot / Spacious) sends listings to your Home Finder. "Next page" moves ONE page each time you press it.
const tabId = Number(new URLSearchParams(location.search).get('tabId'));
const $ = id => document.getElementById(id);
const RENTAL = /(^|\.)(28hse\.com|squarefoot\.com\.hk|spacious\.hk)$/;
const LISTING_COLS = ['title', 'rent', 'size (sq ft)', 'bedrooms', 'neighbourhood', 'posted', 'url'];

let tables = [];        // detected on the current page
let idx = 0;            // chosen table
let chosen = null;      // { kind: 'listings' | 'generic', selector, rowSig, columns }
let rows = [];          // accumulated rows across pages
let rowKeys = new Set();
let cardsAll = [];      // accumulated listing cards (for Send)
let sentIds = new Set();
let pages = 0, site = '', busy = false;

function status(msg, cls = '') { $('status').innerHTML = cls ? `<span class="${cls}">${msg}</span>` : msg; }

async function analyze() {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['collect.js', 'detect.js'] });
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const host = location.hostname.replace(/^www\./, '');
      const listings = /^(28hse\.com|squarefoot\.com\.hk|spacious\.hk)$/.test(host) ? hkhfCollect(document, location) : null;
      return { url: location.href, title: document.title, host, listings, tables: hkhfDetectTables(document, location), next: hkhfFindNext(document, location) };
    },
  });
  return result;
}

function listingTable(listings) {
  return { id: 'listings', name: `Listings for Home Finder`, kind: 'listings', columns: LISTING_COLS,
    rows: listings.cards.map(c => [c.title, c.rent, c.saleable, c.bedrooms, c.neighbourhood, c.posted, c.url]), cards: listings.cards, payload: listings };
}

function addRows(t) {
  let added = 0;
  for (const r of t.rows) {
    const k = r.join('\u0001');
    if (rowKeys.has(k)) continue;
    rowKeys.add(k); rows.push(r); added++;
  }
  if (t.kind === 'listings') for (const c of t.cards) if (!cardsAll.some(x => x.siteId === c.siteId)) cardsAll.push(c);
  return added;
}

function render() {
  const t = tables[idx];
  $('which').textContent = t ? `${t.name} · ${rows.length} rows · ${pages} page${pages === 1 ? '' : 's'}` : 'No tables found';
  const cols = chosen ? chosen.columns : [];
  const head = '<tr><th>#</th>' + cols.map(c => `<th>${esc(c)}</th>`).join('') + '</tr>';
  const body = rows.slice(0, 1000).map((r, i) => '<tr><td class="n">' + (i + 1) + '</td>' + r.map(v => `<td title="${esc(v)}">${esc(v)}</td>`).join('') + '</tr>').join('');
  $('grid').innerHTML = head + body;
  const isListings = chosen && chosen.kind === 'listings';
  $('send').style.display = isListings ? '' : 'none';
  $('autoWrap').style.display = isListings ? '' : 'none';
  $('csv').disabled = $('copy').disabled = !rows.length;
}
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function choose(i) {
  idx = i;
  const t = tables[idx];
  chosen = t ? { kind: t.kind || 'generic', selector: t.selector, rowSig: t.rowSig, columns: t.columns } : null;
  rows = []; rowKeys = new Set(); cardsAll = []; pages = t ? 1 : 0;
  if (t) addRows(t);
  render();
}

async function load(first) {
  const r = await analyze();
  site = r.host;
  $('page').textContent = r.title.slice(0, 80);
  tables = [];
  if (r.listings && r.listings.cards.length) tables.push(listingTable(r.listings));
  tables.push(...r.tables.map(t => ({ ...t, kind: 'generic' })));
  $('next').disabled = !r.next;
  $('next').title = r.next ? `Opens "${r.next.text || 'next'}" once and adds its rows` : 'No next-page link found on this page';
  if (first) { choose(0); return r; }
  // same table on the new page
  let t = chosen.kind === 'listings' ? tables.find(x => x.kind === 'listings')
    : tables.find(x => x.selector === chosen.selector && x.rowSig === chosen.rowSig) || tables.find(x => x.rowSig === chosen.rowSig);
  if (!t) { status('Could not find the same table on this page. Press "Try another table" or Clear.', 'err'); return r; }
  if (t.kind !== 'listings') t = { ...t, rows: t.rows.map(row => chosen.columns.map(c => row[t.columns.indexOf(c)] ?? '')) };
  const added = addRows(t); pages++;
  render();
  status(`Page ${pages}: added ${added} new rows.`, 'ok');
  return r;
}

async function sendListings(onlyNew) {
  const cards = cardsAll.filter(c => !onlyNew || !sentIds.has(c.siteId));
  if (!cards.length) { status('Nothing new to send.'); return; }
  status(`Sending ${cards.length} listings…`);
  const res = await chrome.runtime.sendMessage({ type: 'hkhf-send', payload: { v: 1, site, page: '', at: new Date().toISOString(), cards } });
  if (res && res.ok) {
    cards.forEach(c => sentIds.add(c.siteId));
    status(`Saved ${res.r.kept}: ${res.r.inserted} new, ${res.r.updated} already known${res.r.newIn24h ? `, ${res.r.newIn24h} posted in the last 24 h` : ''}.`, 'ok');
  } else status(`Send failed: ${(res && res.error) || 'no response'}`, 'err');
}

function waitForLoad() {
  return new Promise(resolve => {
    let done = false;
    const finish = () => { if (done) return; done = true; chrome.tabs.onUpdated.removeListener(on); setTimeout(resolve, 1500); };
    const on = (id, info) => { if (id === tabId && info.status === 'complete') finish(); };
    chrome.tabs.onUpdated.addListener(on);
    setTimeout(finish, 20000);
  });
}

$('another').onclick = () => { if (tables.length) choose((idx + 1) % tables.length); status(''); };
$('clear').onclick = () => choose(idx);
$('csv').onclick = () => {
  const q = v => /[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? '');
  const csv = [chosen.columns, ...rows].map(r => r.map(q).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
  a.download = `${site || 'data'}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
};
$('copy').onclick = async () => {
  await navigator.clipboard.writeText([chosen.columns, ...rows].map(r => r.map(v => String(v ?? '').replace(/\t|\n/g, ' ')).join('\t')).join('\n'));
  status('Copied. Paste into Google Sheets or Excel.', 'ok');
};
$('send').onclick = () => sendListings(false);
$('auto').onchange = e => chrome.storage.sync.set({ autoSendPages: e.target.checked });
$('next').onclick = async () => {
  if (busy) return;
  busy = true; $('next').disabled = true;
  try {
    status('Opening the next page…');
    await chrome.scripting.executeScript({ target: { tabId }, files: ['detect.js'] });
    const [{ result: moved }] = await chrome.scripting.executeScript({ target: { tabId }, func: () => hkhfGoNext(document, location) });
    if (!moved) { status('No next-page link found.', 'err'); return; }
    await waitForLoad();
    await load(false);
    if ($('auto').checked && chosen.kind === 'listings') await sendListings(true);
  } catch (e) { status(`Error: ${e.message}`, 'err'); }
  finally { busy = false; $('next').disabled = false; }
};

(async () => {
  try {
    const s = await chrome.storage.sync.get('autoSendPages');
    $('auto').checked = !!s.autoSendPages;
    await load(true);
    status(tables.length ? `Found ${tables.length} table${tables.length === 1 ? '' : 's'}. ${RENTAL.test(site) ? 'The first one is listings for Home Finder.' : ''}` : 'No repeated data found on this page.');
    if ($('auto').checked && chosen && chosen.kind === 'listings') await sendListings(true);
  } catch (e) { status(`Can't read this tab: ${e.message}`, 'err'); }
})();
