// Receives listing cards from the content script and posts them to your Home Finder (/api/ingest).
try { importScripts('defaults.js'); } catch (e) { /* missing defaults.js: set server and key in the extension options instead */ }
self.HKHF_DEFAULTS = self.HKHF_DEFAULTS || { server: '', key: '', bypass: '', auto: true };

async function settings() {
  const s = await chrome.storage.sync.get(['server', 'key', 'bypass', 'auto']);
  return { ...self.HKHF_DEFAULTS, ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined && v !== '')) };
}

async function send(payload) {
  const s = await settings();
  const placeholder = v => !v || /^__.*__$/.test(v);
  if (placeholder(s.server)) throw new Error('Server address is not set: open the extension options and fill it in');
  if (placeholder(s.key)) throw new Error('Collect key is not set: open the extension options and paste your collect key');
  const headers = { 'Content-Type': 'application/json' };
  if (!placeholder(s.bypass)) headers['x-vercel-protection-bypass'] = s.bypass;
  const r = await fetch(`${s.server.replace(/\/$/, '')}/api/ingest`, { method: 'POST', headers, body: JSON.stringify({ key: s.key, ...payload }) });
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch { throw new Error(r.status === 401 || r.status === 403 ? 'The server blocked the request (HTTP ' + r.status + '). Check the server address in the extension options' : `HTTP ${r.status}`); }
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  const stats = (await chrome.storage.local.get('stats')).stats || { sent: 0, inserted: 0 };
  stats.sent += j.kept || 0; stats.inserted += j.inserted || 0; stats.last = new Date().toISOString(); stats.lastSite = payload.site;
  await chrome.storage.local.set({ stats });
  // Update the sheet about a minute after the LAST send (each send pushes the timer back), so a crawl triggers one refresh.
  chrome.alarms.create('hkhf-refresh', { delayInMinutes: 1 });
  return j;
}

async function refreshSheet() {
  const s = await settings();
  const headers = s.bypass && !/^__.*__$/.test(s.bypass) ? { 'x-vercel-protection-bypass': s.bypass } : {};
  try {
    const r = await fetch(`${s.server.replace(/\/$/, '')}/api/refresh?key=${encodeURIComponent(s.key)}`, { headers });
    const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
    const stats = (await chrome.storage.local.get('stats')).stats || {};
    stats.sheet = r.ok ? `Sheet updated ${new Date().toLocaleTimeString()} (${j.active} active, top: ${(j.topAreas || []).join(', ')})` : `Sheet update failed: ${j.error}`;
    await chrome.storage.local.set({ stats });
    return { ok: r.ok, ...j };
  } catch (e) { return { ok: false, error: e.message }; }
}
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'hkhf-refresh') refreshSheet(); });

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'hkhf-send') { send(msg.payload).then(r => reply({ ok: true, r })).catch(e => reply({ ok: false, error: e.message })); return true; }
  if (msg.type === 'hkhf-refresh') { chrome.alarms.clear('hkhf-refresh'); refreshSheet().then(reply); return true; }
  if (msg.type === 'hkhf-settings') { settings().then(reply); return true; }
});

// Toolbar click: open the scraper window for the current tab (like Instant Data Scraper).
chrome.action.onClicked.addListener(tab => {
  chrome.windows.create({ url: chrome.runtime.getURL(`scraper.html?tabId=${tab.id}`), type: 'popup', width: 980, height: 640 });
});
