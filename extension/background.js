// Receives listing cards from the content script and posts them to your Home Finder (/api/ingest).
importScripts('defaults.js');

async function settings() {
  const s = await chrome.storage.sync.get(['server', 'key', 'bypass', 'auto']);
  return { ...self.HKHF_DEFAULTS, ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined && v !== '')) };
}

async function send(payload) {
  const s = await settings();
  const headers = { 'Content-Type': 'application/json' };
  if (s.bypass) headers['x-vercel-protection-bypass'] = s.bypass;
  const r = await fetch(`${s.server.replace(/\/$/, '')}/api/ingest`, { method: 'POST', headers, body: JSON.stringify({ key: s.key, ...payload }) });
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch { throw new Error(r.status === 401 || r.status === 403 ? 'Vercel blocked the request (check the bypass secret in the popup)' : `HTTP ${r.status}`); }
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  const stats = (await chrome.storage.local.get('stats')).stats || { sent: 0, inserted: 0 };
  stats.sent += j.kept || 0; stats.inserted += j.inserted || 0; stats.last = new Date().toISOString(); stats.lastSite = payload.site;
  await chrome.storage.local.set({ stats });
  return j;
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'hkhf-send') { send(msg.payload).then(r => reply({ ok: true, r })).catch(e => reply({ ok: false, error: e.message })); return true; }
  if (msg.type === 'hkhf-settings') { settings().then(reply); return true; }
});

// Toolbar click: open the scraper window for the current tab (like Instant Data Scraper).
chrome.action.onClicked.addListener(tab => {
  chrome.windows.create({ url: chrome.runtime.getURL(`scraper.html?tabId=${tab.id}`), type: 'popup', width: 980, height: 640 });
});
