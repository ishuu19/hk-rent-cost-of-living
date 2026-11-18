const D = self.HKHF_DEFAULTS;
const $ = id => document.getElementById(id);
chrome.storage.sync.get(['server', 'key', 'bypass', 'auto'], s => {
  $('server').value = s.server || D.server; $('key').value = s.key || D.key; $('bypass').value = s.bypass || D.bypass;
  $('auto').checked = s.auto === undefined ? D.auto : s.auto;
});
$('auto').onchange = e => chrome.storage.sync.set({ auto: e.target.checked });
$('save').onclick = () => chrome.storage.sync.set({ server: $('server').value.trim(), key: $('key').value.trim(), bypass: $('bypass').value.trim() }, () => { $('save').textContent = 'Saved'; });
chrome.storage.local.get('stats', ({ stats }) => {
  $('stats').textContent = stats ? `Sent ${stats.sent} listings so far (${stats.inserted} new). Last: ${stats.lastSite} at ${new Date(stats.last).toLocaleString()}.` : 'Nothing sent yet.';
});
