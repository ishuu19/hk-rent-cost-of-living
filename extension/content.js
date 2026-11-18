// Shows a small panel on 28Hse / Squarefoot / Spacious result pages. Sends the cards on the page you are viewing:
// automatically (if "Auto-send" is on) or when you press Send. It never opens other pages or clicks anything.
(() => {
  if (window.top !== window) return;
  const sent = new Set();
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;background:#fff;border:1px solid #1f5fbf;border-radius:10px;' +
    'box-shadow:0 4px 16px rgba(0,0,0,.18);padding:10px 12px;font:13px/1.4 Arial,sans-serif;color:#222;max-width:270px';
  panel.innerHTML = '<b style="color:#1f5fbf">HK Home Finder</b><div id="hkhf-count" style="margin:4px 0">Looking for listings…</div>' +
    '<button id="hkhf-send" style="background:#1f5fbf;color:#fff;border:0;border-radius:6px;padding:5px 10px;cursor:pointer">Send this page</button>' +
    ' <label style="font-size:12px"><input type="checkbox" id="hkhf-auto"> Auto-send</label><div id="hkhf-status" style="margin-top:6px;font-size:12px;color:#555"></div>';
  document.documentElement.appendChild(panel);
  const $ = id => panel.querySelector('#' + id);

  const collect = () => hkhfCollect(document, location);
  const fresh = p => p.cards.filter(c => !sent.has(c.siteId));

  async function sendNow(manual) {
    const p = collect();
    const cards = manual ? p.cards : fresh(p);
    if (!cards.length) { $('hkhf-status').textContent = manual ? 'No listing cards on this page.' : ''; return; }
    $('hkhf-status').textContent = `Sending ${cards.length}…`;
    const res = await chrome.runtime.sendMessage({ type: 'hkhf-send', payload: { ...p, cards } });
    if (res && res.ok) {
      cards.forEach(c => sent.add(c.siteId));
      $('hkhf-status').innerHTML = `<span style="color:#1a7f37">Saved ${res.r.kept}</span>: ${res.r.inserted} new, ${res.r.updated} known` + (res.r.newIn24h ? `, ${res.r.newIn24h} posted in 24h` : '') + '.';
    } else {
      $('hkhf-status').innerHTML = `<span style="color:#b42318">Failed:</span> ${(res && res.error) || 'no response'}`;
    }
  }

  function refresh() {
    const p = collect();
    $('hkhf-count').textContent = p.cards.length ? `${p.cards.length} listings on this page (${fresh(p).length} not sent yet)` : 'No listing cards on this page.';
    return p;
  }

  $('hkhf-send').onclick = () => sendNow(true);
  chrome.runtime.sendMessage({ type: 'hkhf-settings' }, s => {
    $('hkhf-auto').checked = !!(s && s.auto);
    $('hkhf-auto').onchange = e => chrome.storage.sync.set({ auto: e.target.checked });
    const p = refresh();
    if (s && s.auto && p.cards.length) sendNow(false);
  });
  // pages that load more cards as you scroll: recount, and auto-send the new ones
  let t = null;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { const p = refresh(); if ($('hkhf-auto').checked && fresh(p).length) sendNow(false); }, 1500); })
    .observe(document.body, { childList: true, subtree: true });
})();
