// "Send to Finder" bookmark. Runs in YOUR browser on the 28Hse / Squarefoot / Spacious page you are looking at.
// It copies the listing cards visible on that page and opens the Home Finder collect page with them.
// It does not load other pages, click anything, or run in the background.
// __ORIGIN__ is replaced with the Vercel app's address when the bookmark is installed from /collect.html.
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
      const rent = (text.match(/HK\$\s*[\d,]+/) || [])[0] || '';
      const size = (text.match(/Saleable Area:\s*([\d,]+)\s*ft/) || text.match(/([\d,]+)\s*ft²/) || [])[1] || '';
      const beds = (text.match(/(\d+)\s*Bedrooms?/i) || [])[1] || '';
      const posted = (text.match(/\d+\s+(?:minute|hour|day|week)s?\s+ago|yesterday/i) || [])[0] || '';
      cards.push({ source, siteId: id, url, title: (title || hood).slice(0, 180), rent, saleable: size.replace(/,/g, ''),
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
  return { v: 1, site: host, page: loc.href, at: new Date().toISOString(), cards };
}

if (typeof window !== 'undefined' && !window.__HKHF_TEST__) {
  const payload = hkhfCollect(document, location);
  if (!payload.cards.length) {
    alert('Home Finder: no listing cards found on this page. Open a 28Hse, Squarefoot or Spacious results page first.');
  } else {
    window.open('__ORIGIN__/collect.html#d=' + encodeURIComponent(JSON.stringify(payload)), 'hkhf_collect');
  }
}
