// Listing-card reader shared with public/bookmarklet.js. Reads only the page you have open.
function hkhfCollect(doc, loc) {
  const host = loc.hostname.replace(/^www\./, '');
  const textOf = el => {
    const parts = [];
    const walk = n => {
      if (n.nodeType === 3) { const t = n.nodeValue.replace(/\s+/g, ' ').trim(); if (t) parts.push(t); return; }
      if (n.nodeType === 1 && !/^(SCRIPT|STYLE|SVG)$/i.test(n.tagName)) n.childNodes.forEach(walk);
    };
    walk(el);
    return parts.join(' | ');
  };
  const abs = href => new URL(href, loc.origin).href.split('?')[0].split('#')[0];

  // Monthly rent = the HK$ amount that is not a per-sq-ft price ("HK$20/sq ft", "@HK$18") and not a tiny number.
  const pickRent = text => {
    const re = /HK\$\s*([\d,]+(?:\.\d+)?)(\s*(?:\/|per\s)\s*(?:sq|ft|m|month)[^|]{0,6})?/gi;
    let m, best = '';
    while ((m = re.exec(text))) {
      const v = Number(m[1].replace(/,/g, ''));
      const perFt = m[2] && /sq|ft|m²|m2/i.test(m[2]);
      if (perFt || !Number.isFinite(v)) continue;
      if (v >= 500) { best = m[0].match(/HK\$\s*[\d,.]+/)[0]; break; }          // first real monthly amount
      if (!best) best = m[0].match(/HK\$\s*[\d,.]+/)[0];
    }
    return best;
  };
  const pickPosted = text => (text.match(/\d+\s+(?:minute|min|hour|hr|day|week)s?\s+ago|(?:an?|one)\s+(?:minute|hour|day|week)\s+ago|just now|today|yesterday|\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?/i) || [])[0] || '';
  const pickBeds = text => {
    const m = text.match(/(\d+)\s*(?:Bedrooms?|BR\b|Beds?\b)/i);
    if (m) return m[1];
    return /\b(studio|open layout|bedspace|room)\b/i.test(text) ? '0' : '';
  };
  const pickSize = text => ((text.match(/(?:Saleable|Net|Actual)\s*Area:?\s*([\d,]+)\s*(?:ft|sq)/i) || text.match(/([\d,]+)\s*(?:ft²|sq\.?\s*ft|ft2)/i) || text.match(/Gross\s*Area:?\s*([\d,]+)/i) || [])[1] || '').replace(/,/g, '');
  const cards = [];
  const room = /housetype-(subdivided_room|share_rental)|flatshare|room/i.test(loc.pathname);

  if (host === '28hse.com' || host === 'squarefoot.com.hk') {
    const source = host === '28hse.com' ? '28Hse' : 'Squarefoot';
    doc.querySelectorAll('div.property_item').forEach(item => {
      let href = '';
      item.querySelectorAll('[href]').forEach(a => {
        const h = a.getAttribute('href') || '';
        if (!href && h.includes('property-') && h.includes('/rent/') && !h.includes('i1.')) href = h;
      });
      if (!href) return;
      const url = abs(href);
      const id = (url.match(/property-(\d+)/) || [])[1];
      if (!id) return;
      const text = textOf(item);
      let title = '';
      item.querySelectorAll('a.detail_page').forEach(a => {
        const t = textOf(a);
        if (t && !/^\d+\s*Golden$/i.test(t) && t.length > title.length) title = t;
      });
      const areaLink = item.querySelector('.district_area a');
      let hood = areaLink ? textOf(areaLink) : '';
      if (!hood) {
        const header = item.querySelector('.header');
        if (header) for (const n of header.childNodes) if (n.nodeType === 3 && n.nodeValue.trim()) { hood = n.nodeValue.trim(); break; }
      }
      if (cards.some(c => c.siteId === id)) return;
      const rent = pickRent(text);
      const size = pickSize(text);
      const beds = pickBeds(text);
      const posted = pickPosted(text);
      cards.push({ source, siteId: id, url, title: (title || hood).slice(0, 180), rent, saleable: size,
        bedrooms: beds, neighbourhood: hood.slice(0, 80), posted, section: room ? 'room' : '', areaText: text.slice(0, 600) });
    });
  } else if (host === 'spacious.hk') {
    doc.querySelectorAll('div.cell--listings--row--card').forEach(card => {
      const link = card.querySelector('a.GTM-tracking-listing-link[href]') || card.querySelector('a[href*="-bed"]');
      if (!link) return;
      const url = abs(link.getAttribute('href'));
      const id = (url.match(/\/(\d{6,})-[^/]*$/) || [])[1];
      if (!id) return;
      const text = textOf(card);
      const time = card.querySelector('time');
      const loc2 = text.match(/Sqft\s*\|\s*([^|]+)\|\s*([^|]+)/i);
      let hood = loc2 ? loc2[2].trim() : '';
      if (/^(added|contact|featured|just added)$/i.test(hood)) hood = '';
      cards.push({ source: 'Spacious', siteId: id, url, title: (loc2 ? loc2[1].trim() : '') || hood || 'Spacious listing',
        rent: (text.match(/HK\$\s*[\d,]+/) || [])[0] || '', saleable: ((text.match(/(\d[\d,]*)\s*\/\s*\d[\d,]*\s*Sqft/i) || text.match(/(\d[\d,]*)\s*Sqft/i) || [])[1] || '').replace(/,/g, ''),
        bedrooms: (text.match(/(\d+)\s*bed/i) || [])[1] || '', neighbourhood: hood, posted: time ? time.getAttribute('datetime') : '',
        section: room ? 'room' : '', areaText: text.slice(0, 600) });
    });
  }
  if (host === '28hse.com' || host === 'squarefoot.com.hk') {
    // Fallback: any link to a rental listing, read from its nearest block that shows a HK$ price.
    const seen = new Set(cards.map(c => c.siteId));
    doc.querySelectorAll('a[href*="property-"]').forEach(a => {
      const href = a.getAttribute('href') || '';
      if (!/\/rent\//.test(href) || href.includes('i1.')) return;
      const url = abs(href);
      const id = (url.match(/property-(\d+)/) || [])[1];
      if (!id || seen.has(id)) return;
      let box = a, text = '';
      for (let i = 0; i < 7 && box; i++) { text = textOf(box); if (/HK\$\s*[\d,]{4,}/.test(text) && text.length < 2000) break; box = box.parentElement; }
      if (!/HK\$/.test(text)) return;
      seen.add(id);
      cards.push({ source: host === '28hse.com' ? '28Hse' : 'Squarefoot', siteId: id, url, title: (textOf(a) || '').slice(0, 180),
        rent: pickRent(text), saleable: pickSize(text),
        bedrooms: pickBeds(text), neighbourhood: '', posted: pickPosted(text),
        section: room ? 'room' : '', areaText: text.slice(0, 600) });
    });
  }
  return { v: 1, site: host, page: loc.href, at: new Date().toISOString(), cards };
}


if (typeof module !== 'undefined') module.exports = { hkhfCollect };
