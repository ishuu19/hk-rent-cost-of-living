// Finds repeated "rows" on the page (like Instant Data Scraper) and turns them into tables.
// Runs inside the page via chrome.scripting.executeScript. Reads the DOM only; never clicks or navigates.
function hkhfDetectTables(doc, loc, maxTables = 8) {
  const textOf = el => (el.innerText !== undefined ? el.innerText : el.textContent || '').replace(/\s+/g, ' ').trim();
  const sig = el => el.tagName + '.' + [...(el.classList || [])].filter(c => !/^(active|selected|odd|even|first|last|hover)$/i.test(c) && !/\d{3,}/.test(c)).sort().join('.');
  const cssEsc = v => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : String(v).replace(/([^\w-])/g, '\\$1'));
  const cssPath = el => {
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && e !== doc.body && parts.length < 8; e = e.parentElement) {
      let p = e.tagName.toLowerCase();
      if (e.id && !/\d{3,}/.test(e.id)) { parts.unshift(`${p}#${cssEsc(e.id)}`); break; }
      const cls = [...(e.classList || [])].filter(c => !/\d{3,}/.test(c)).slice(0, 2);
      if (cls.length) p += '.' + cls.map(cssEsc).join('.');
      const sib = e.parentElement ? [...e.parentElement.children].filter(x => x.tagName === e.tagName) : [];
      if (sib.length > 1 && !cls.length) p += `:nth-of-type(${sib.indexOf(e) + 1})`;
      parts.unshift(p);
    }
    return parts.join(' > ');
  };

  // 1) candidate groups: children of one parent sharing a signature
  const groups = [];
  doc.querySelectorAll('body *').forEach(parent => {
    if (parent.children.length < 3 || /^(SCRIPT|STYLE|SVG|HEAD|SELECT|NOSCRIPT)$/.test(parent.tagName)) return;
    const by = new Map();
    for (const ch of parent.children) { const s = sig(ch); if (!by.has(s)) by.set(s, []); by.get(s).push(ch); }
    for (const [s, rows] of by) {
      if (rows.length < 3) continue;
      const texts = rows.map(textOf);
      const filled = texts.filter(t => t.length > 2);
      if (filled.length < 3) continue;
      const avg = filled.reduce((a, t) => a + Math.min(t.length, 400), 0) / filled.length;
      const links = rows.filter(r => r.querySelector('a[href]') || r.matches('a[href]')).length / rows.length;
      const visible = rows.filter(r => (r.offsetWidth || 1) > 0).length / rows.length;
      groups.push({ parent, rows, sig: s, score: rows.length * Math.log(2 + avg) * (0.5 + links) * visible });
    }
  });
  groups.sort((a, b) => b.score - a.score);
  // drop groups nested inside a better group's rows (keep the outer list)
  const chosen = [];
  for (const g of groups) {
    if (chosen.some(c => c.rows.some(r => r.contains(g.parent)) || g.rows.some(r => r.contains(c.parent)) && g.rows.length <= c.rows.length)) continue;
    chosen.push(g);
    if (chosen.length >= maxTables) break;
  }

  // 2) columns: leaf texts, links and images keyed by their path inside the row
  const tables = chosen.map((g, gi) => {
    const keyCount = new Map();
    const rowsData = g.rows.map(row => {
      const rec = {};
      const seen = new Map();
      const add = (k, v) => { if (v == null || v === '') return; const n = (seen.get(k) || 0) + 1; seen.set(k, n); const key = n > 1 ? `${k} ${n}` : k; rec[key] = v; };
      const walk = (el, path) => {
        for (const ch of el.children) {
          if (/^(SCRIPT|STYLE|SVG|NOSCRIPT)$/.test(ch.tagName)) continue;
          const name = ([...(ch.classList || [])].find(c => !/\d{3,}/.test(c)) || ch.tagName.toLowerCase());
          const p = path ? `${path}/${name}` : name;
          if (ch.tagName === 'A' && ch.getAttribute('href')) add(`${name} link`, new URL(ch.getAttribute('href'), loc.href).href);
          if (ch.tagName === 'IMG') add(`${name} image`, ch.getAttribute('src') || ch.getAttribute('data-src'));
          if (ch.tagName === 'TIME' && ch.getAttribute('datetime')) add(`${name} datetime`, ch.getAttribute('datetime'));
          const own = [...ch.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ');
          if (own) add(name, own);
          if (ch.children.length) walk(ch, p);
        }
      };
      if (g.rows[0].tagName === 'A') add('link', new URL(row.getAttribute('href') || '', loc.href).href);
      const own = [...row.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue.trim()).filter(Boolean).join(' ');
      if (own) add('text', own);
      walk(row, '');
      Object.keys(rec).forEach(k => keyCount.set(k, (keyCount.get(k) || 0) + 1));
      return rec;
    });
    const min = Math.max(1, Math.floor(g.rows.length * 0.25));
    const columns = [...keyCount.entries()].filter(([, n]) => n >= min).map(([k]) => k).slice(0, 40);
    return { id: `t${gi}`, name: `Table ${gi + 1}`, selector: cssPath(g.parent), rowSig: g.sig, columns, rows: rowsData.map(r => columns.map(c => r[c] ?? '')) };
  });
  return tables;
}

/** Re-find a previously chosen table on a new page (same container selector and row signature). */
function hkhfFindTableAgain(doc, loc, selector, rowSig) {
  const all = hkhfDetectTables(doc, loc, 20);
  return all.find(t => t.selector === selector && t.rowSig === rowSig) || all.find(t => t.rowSig === rowSig) || null;
}

/** Locate the "next page" link without clicking it. */
function hkhfFindNext(doc, loc) {
  const cands = [...doc.querySelectorAll('a[rel~="next"], link[rel~="next"], a[aria-label*="next" i], button[aria-label*="next" i], a, button')];
  const isNext = el => {
    if (el.matches('a[rel~="next"], link[rel~="next"]')) return 3;
    const t = ((el.innerText || el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || '')).trim().toLowerCase();
    if (el.disabled || el.getAttribute('aria-disabled') === 'true' || /disabled/.test(el.className)) return 0;
    if (/^(next|next page|›|»|>|下一頁|下一页|下頁)$/.test(t) || /\bnext\b/.test(t)) return 2;
    if (/(^|\s)(next|pagination-next|page-next)(\s|$)/.test(String(el.className))) return 1;
    return 0;
  };
  let best = null, bestScore = 0;
  for (const el of cands) { const s = isNext(el); if (s > bestScore) { best = el; bestScore = s; } }
  if (!best) return null;
  const href = best.getAttribute('href');
  return { text: (best.innerText || best.textContent || best.getAttribute('aria-label') || '').trim().slice(0, 30), href: href && !href.startsWith('javascript') ? new URL(href, (loc && loc.href) || doc.baseURI).href : null };
}

/** Called by the window when YOU press "Next page": follows the next link once. */
function hkhfGoNext(doc, loc) {
  const n = hkhfFindNext(doc, loc);
  if (n) {
    // Prefer clicking the real control so the site keeps your current filters.
    const el = (n.href && [...doc.querySelectorAll('a[href]')].find(a => new URL(a.getAttribute('href'), loc.href).href === n.href))
      || [...doc.querySelectorAll('a, button')].find(e => (e.innerText || e.textContent || '').trim().slice(0, 30) === n.text);
    if (el) { el.click(); return true; }
    if (n.href) { location.assign(n.href); return true; }
  }
  // 28Hse / Squarefoot list URLs: same URL (with your filters) + /page-N
  const host = loc.hostname.replace(/^www\./, '');
  if (host === '28hse.com' || host === 'squarefoot.com.hk') {
    const m = loc.pathname.match(/\/page-(\d+)\/?$/);
    const path = m ? loc.pathname.replace(/\/page-\d+\/?$/, `/page-${Number(m[1]) + 1}`) : loc.pathname.replace(/\/$/, '') + '/page-2';
    location.assign(loc.origin + path + loc.search);
    return true;
  }
  return false;
}

/** Point-and-click picker: highlights elements under the mouse; the next click selects one (the click is NOT passed to the page). */
function hkhfPickElement() {
  return new Promise(resolve => {
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #1f5fbf;background:rgba(31,95,191,.12);border-radius:3px;transition:all .05s';
    const tip = document.createElement('div');
    tip.textContent = 'Click the "Next" button (Esc to cancel)';
    tip.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#1f5fbf;color:#fff;padding:6px 12px;border-radius:6px;font:13px Arial';
    document.documentElement.append(box, tip);
    let cur = null;
    const move = e => {
      cur = e.target.closest('a, button, [role="button"], li, span, div') || e.target;
      const r = cur.getBoundingClientRect();
      Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    };
    const done = sel => { removeEventListener('mousemove', move, true); removeEventListener('click', click, true); removeEventListener('keydown', key, true); box.remove(); tip.remove(); resolve(sel); };
    const click = e => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); done(cur ? hkhfSelectorFor(cur) : null); };
    const key = e => { if (e.key === 'Escape') done(null); };
    addEventListener('mousemove', move, true); addEventListener('click', click, true); addEventListener('keydown', key, true);
  });
}

/** A selector that finds the same control on the next page (prefers stable attributes and text). */
function hkhfSelectorFor(el) {
  const text = (el.innerText || el.textContent || '').trim().slice(0, 40);
  const esc = v => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : v);
  let css = el.tagName.toLowerCase();
  if (el.id && !/\d{3,}/.test(el.id)) css = `#${esc(el.id)}`;
  else {
    const cls = [...el.classList].filter(c => !/\d{3,}|active|disabled|hover/i.test(c)).slice(0, 3);
    if (cls.length) css += '.' + cls.map(esc).join('.');
    for (const a of ['rel', 'aria-label', 'title', 'data-page', 'data-testid']) if (el.getAttribute(a) && a !== 'data-page') { css += `[${a}="${el.getAttribute(a).replace(/"/g, '\\"')}"]`; break; }
    const parent = el.parentElement;
    if (parent && parent !== document.body) {
      const pc = [...parent.classList].filter(c => !/\d{3,}/.test(c)).slice(0, 2);
      if (pc.length) css = `${parent.tagName.toLowerCase()}.${pc.map(esc).join('.')} > ${css}`;
    }
  }
  return { css, text };
}

/** Click the chosen control once (selector from the picker), or fall back to the detected next link. */
function hkhfClickNext(doc, loc, picked) {
  if (picked && picked.css) {
    const els = [...doc.querySelectorAll(picked.css)].filter(e => !e.disabled && e.getAttribute('aria-disabled') !== 'true' && !/disabled/.test(e.className));
    const el = els.find(e => (e.innerText || e.textContent || '').trim().slice(0, 40) === picked.text) || (els.length === 1 ? els[0] : null);
    if (!el) return false;
    el.click();               // the site's own click handler keeps your filters
    return true;
  }
  return hkhfGoNext(doc, loc);
}
