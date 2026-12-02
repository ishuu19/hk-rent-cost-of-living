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
let picked = null;      // { css, text } chosen with "Select next button"
let crawling = false, stopReq = false;
// Sites that block automated browsing: Next stays one click per page there (no auto-crawl).
const NO_AUTO = /(?!)/;   // auto-crawl allowed on every site (the person chose this); crawl delay and max pages still apply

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
  $('next').disabled = !r.next && !picked;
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
  const tot = { kept: 0, inserted: 0, updated: 0, newIn24h: 0 };
  for (let i = 0; i < cards.length; i += 100) {          // 100 per request, so a big crawl is never cut off
    const part = cards.slice(i, i + 100);
    status(`Sending ${Math.min(i + 100, cards.length)} of ${cards.length} listings…`);
    const res = await chrome.runtime.sendMessage({ type: 'hkhf-send', payload: { v: 1, site, page: '', at: new Date().toISOString(), cards: part } });
    if (!(res && res.ok)) { status(`Send failed after ${i} of ${cards.length}: ${(res && res.error) || 'no response'}`, 'err'); return; }
    part.forEach(c => sentIds.add(c.siteId));
    for (const k of Object.keys(tot)) tot[k] += res.r[k] || 0;
  }
  status(`Saved ${tot.kept} of ${cards.length}: ${tot.inserted} new, ${tot.updated} already known${tot.newIn24h ? `, ${tot.newIn24h} posted in the last 24 h` : ''}. The sheet and Finder update about 1 minute after your last send (or press Update sheet now).`, 'ok');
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
// One step: click Next once, wait for the new rows, add them. Returns false when there is no next page or nothing new.
async function step() {
  const before = rows.length;
  const urlBefore = (await chrome.tabs.get(tabId)).url;
  await chrome.scripting.executeScript({ target: { tabId }, files: ['collect.js', 'detect.js'] });
  const [{ result: moved }] = await chrome.scripting.executeScript({ target: { tabId }, args: [picked], func: p => hkhfClickNext(document, location, p) });
  if (!moved) { status(picked ? 'The selected Next button is not on this page (last page?).' : 'No next-page link found. Use "Select next button".', 'err'); return false; }
  await waitForChange(urlBefore);
  await load(false);
  if ($('auto').checked && chosen.kind === 'listings') await sendListings(true);
  return rows.length > before;
}

// Waits for a page load (URL change) or, for pages that update in place, for the table to change.
async function waitForChange(urlBefore) {
  const t0 = Date.now();
  await new Promise(r => setTimeout(r, 1200));
  while (Date.now() - t0 < 20000) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.url !== urlBefore) { if (tab.status === 'complete') { await new Promise(r => setTimeout(r, 1500)); return; } }
    else {
      try {
        await chrome.scripting.executeScript({ target: { tabId }, files: ['collect.js', 'detect.js'] });
        const [{ result: sig }] = await chrome.scripting.executeScript({ target: { tabId }, args: [chosen],
          func: c => { const t = c && c.kind === 'listings' ? hkhfCollect(document, location).cards.map(x => x.siteId) : (hkhfFindTableAgain(document, location, c.selector, c.rowSig) || { rows: [] }).rows.slice(0, 3); return JSON.stringify(t).slice(0, 2000); } });
        if (step.lastSig !== undefined && sig !== step.lastSig) { step.lastSig = sig; return; }
        step.lastSig = sig;
      } catch { /* page is navigating */ }
    }
    await new Promise(r => setTimeout(r, 800));
  }
}

$('pick').onclick = async () => {
  status('Now click the Next button on the page (Esc cancels)…');
  await chrome.tabs.update(tabId, { active: true });
  const tab = await chrome.tabs.get(tabId);
  await chrome.windows.update(tab.windowId, { focused: true });
  await chrome.scripting.executeScript({ target: { tabId }, files: ['detect.js'] });
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: () => hkhfPickElement() });
  if (!result) { status('Selection cancelled.'); return; }
  picked = result;
  $('pickInfo').textContent = `Next = "${result.text || result.css}"`;
  $('next').disabled = false;
  status(`Selected the Next button (${result.css}).`, 'ok');
  window.focus();
};

$('next').onclick = async () => {
  if (busy) return;
  busy = true; $('next').disabled = true;
  try { status('Opening the next page…'); await step(); }
  catch (e) { status(`Error: ${e.message}`, 'err'); }
  finally { busy = false; $('next').disabled = false; }
};

$('crawl').onclick = async () => {
  if (crawling) { stopReq = true; $('crawl').textContent = 'Stopping…'; return; }
  if (NO_AUTO.test(site)) { status('Auto-crawl is off on this site because it blocks automated browsing. Use Next page →, one click per page.', 'err'); return; }
  crawling = true; stopReq = false; $('crawl').textContent = 'Stop crawling'; $('next').disabled = true;
  const delay = Math.max(2, Number($('delay').value) || 5) * 1000, max = Math.max(1, Number($('maxPages').value) || 50);
  let empty = 0;
  try {
    while (!stopReq && pages < max) {
      for (let left = delay / 1000; left > 0 && !stopReq; left--) { status(`Page ${pages}: next click in ${left}s… (${rows.length} rows)`); await new Promise(r => setTimeout(r, 1000)); }
      if (stopReq) break;
      const grew = await step();
      if (grew === false) { if (++empty >= 2 || !(await nextExists())) break; } else empty = 0;
    }
    status(`Crawl finished: ${pages} pages, ${rows.length} rows.`, 'ok');
  } catch (e) { status(`Crawl stopped: ${e.message}`, 'err'); }
  finally { crawling = false; $('crawl').textContent = 'Start crawling'; $('next').disabled = false; }
};

async function nextExists() {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['detect.js'] });
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, args: [picked],
      func: p => p ? !!document.querySelector(p.css) : !!hkhfFindNext(document, location) });
    return result;
  } catch { return false; }
}

(async () => {
  try {
    const s = await chrome.storage.sync.get('autoSendPages');
    $('auto').checked = !!s.autoSendPages;
    await load(true);
    if (NO_AUTO.test(site)) {
      $('crawl').disabled = true; $('delay').disabled = $('maxPages').disabled = true;
      $('crawl').title = 'Off on this site: it blocks automated browsing.';
      $('note').style.display = '';
      $('note').innerHTML = `<b>Auto-crawl is off on ${site}</b> because the site blocks automated browsing. Use <b>Next page →</b> (one click per page) and tick <b>send each page</b>: every page you move to is added and sent. Your filters on the page are kept.`;
    }
    status(tables.length ? `Found ${tables.length} table${tables.length === 1 ? '' : 's'}. ${RENTAL.test(site) ? 'The first one is listings for Home Finder.' : ''}` : 'No repeated data found on this page.');
    if ($('auto').checked && chosen && chosen.kind === 'listings') await sendListings(true);
  } catch (e) { status(`Can't read this tab: ${e.message}`, 'err'); }
})();

// "Update sheet now": rewrite Backend + Finder from everything sent so far.
document.getElementById('refresh')?.addEventListener('click', async () => {
  status('Updating the sheet and Finder… (up to a minute)');
  const r = await chrome.runtime.sendMessage({ type: 'hkhf-refresh' });
  status(r && r.ok ? `Sheet updated: ${r.active} active listings, ${r.newIn24h} new in 24 h. Finder top areas: ${(r.topAreas || []).join(', ')}.` : `Sheet update failed: ${(r && r.error) || 'no reply'}`, r && r.ok ? 'ok' : 'err');
});
