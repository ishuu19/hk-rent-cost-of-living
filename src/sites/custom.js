// Site-specific scrapers ported from the methods that worked in ishuu19/hk-rent-cost-of-living (apps_script/LiveRentals.gs):
//  - Midland: the public JSON search feed behind midland.com.hk/en/list/rent, authorised with the guest token
//    that the page itself embeds (the same request the site's own front end makes).
//  - Centaline: the normal HTML list page per neighbourhood (?hmas=<id>), first 24 cards only.
//    Never /centanetapi/api/ (robots.txt disallows it). >= 1.1 s between pages.
// Both go through politeGet (robots.txt check, rate limit, challenge-page detection).
import { politeGet, BlockedError } from '../core/http.js';
import { MIDLAND_DIST_IDS, CENTALINE_HMA_IDS } from './areaIds.js';

const MIDLAND_PAGE = 'https://www.midland.com.hk/en/list/rent';
const MIDLAND_API = 'https://data.midland.com.hk/search/v2/properties?ad=true&hash=true&lang=en&currency=HKD'
  + '&unit=feet&search_behavior=normal&tx_type=L&limit=100';
const CENTALINE_LIST = 'https://hk.centanet.com/findproperty/en/list/rent?hmas=';

/** Split an id list into shard k of n (1-based). */
export function shardOf(list, shard) {
  if (!shard) return list;
  const { k, n } = shard;
  return list.filter((_, i) => i % n === k - 1);
}

// ---------------------------------------------------------------- Midland
async function midlandToken() {
  const r = await politeGet(MIDLAND_PAGE);
  const m = r.text.match(/eyJhbGci[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
  if (!m) throw new Error('Midland guest token not found in page (layout changed?)');
  return m[0];
}

export function midlandCard(x) {
  const loc = x.location || {};
  const sm = x.int_sm_district || {};
  const estate = (x.estate || {}).name || '';
  const building = (x.phase || {}).name || (x.building || {}).name || '';
  const misc = ((x.misc || {}).rent || []).map(m => m.name || '').join(', ');
  let url = x.url_desc || '';
  if (url && !/^https?:/.test(url)) url = `https://www.midland.com.hk/en/property/${String(url).replace(/^\//, '')}`;
  return {
    source: 'Midland', uid: `MID-${x.serial_no}`, siteId: x.serial_no, url: url || null,
    title: [estate, building].filter(Boolean).join(' ') || sm.name || 'Midland listing', estate,
    rent: x.rent_hkd ?? x.rent ?? null, saleable: x.net_area ?? null, gross: x.net_area ? null : (x.area ?? null),
    bedrooms: x.bedroom ?? null, bathrooms: x.bathroom ?? null,
    neighbourhood: sm.name || null, hoodId: sm.id ? `MID-${sm.id}` : null,
    lat: loc.lat ?? null, lon: loc.lon ?? null,
    posted: (x.update_date || '').slice(0, 16).replace('T', ' ') || null,
    furnished: /furnish/i.test(misc) ? 'yes' : null,
  };
}

export async function scrapeMidland({ shard, deadline }) {
  let token = await midlandToken();
  const ids = shardOf(MIDLAND_DIST_IDS, shard);
  const cards = [];
  let pages = 0, done = 0;
  for (const id of ids) {
    for (let page = 1; page <= 30; page++) {
      if (Date.now() > deadline) return { cards, pages, complete: false, error: `time budget reached after ${done}/${ids.length} areas` };
      const url = `${MIDLAND_API}&page=${page}&dist_ids=${id}`;
      let r = await politeGet(url, { headers: { authorization: `Bearer ${token}`, referer: 'https://www.midland.com.hk/', accept: 'application/json' }, delayMs: 600, allowStatus: [401] });
      if (r.status === 401) {
        token = await midlandToken();
        r = await politeGet(url, { headers: { authorization: `Bearer ${token}`, referer: 'https://www.midland.com.hk/', accept: 'application/json' }, delayMs: 600 });
      }
      pages++;
      if (r.status !== 200) throw new Error(`Midland HTTP ${r.status}`);
      const d = JSON.parse(r.text);
      const res = d.result || [];
      for (const x of res) if (x.serial_no) cards.push(midlandCard(x));
      if (!res.length || page * 100 >= (d.count || 0)) break;
    }
    done++;
  }
  return { cards, pages, complete: true, error: null };
}

// ---------------------------------------------------------------- Centaline
function decodeEntities(s) {
  return s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
}
/** Visible text joined with " | " (same shape the working scraper parsed). */
export function htmlText(html) {
  return html.replace(/<svg[\s\S]*?<\/svg>/g, '<x>').replace(/<!--[\s\S]*?-->/g, '')
    .split(/<[^>]*>/).map(s => decodeEntities(s).replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ');
}
const innerText = (html, cls) => { const m = html.match(new RegExp(`class="${cls}"[^>]*>([\\s\\S]*?)</`)); return m ? htmlText(m[1]) : ''; };

export function parseCentalineCards(html, hmaId) {
  const chunks = html.split('<div class="list"').slice(1);
  if (chunks.length) chunks[chunks.length - 1] = chunks[chunks.length - 1].split('<script')[0];
  const out = [];
  for (const card of chunks) {
    const href = (card.match(/href="(\/findproperty\/en\/detail\/[^"?]+)/) || [])[1];
    if (!href) continue;
    const text = htmlText(card);
    const rent = text.match(/Rent \| \$ \| ([\d,]+)/);
    if (!rent) continue;
    const sa = text.match(/S\.A\.(?: \| S\.A\.)? \| ([\d,]+) ?ft²/);
    const gfa = text.match(/GFA(?: \| GFA)? \| ([\d,]+) ?ft²/);
    const rooms = text.match(/(\d+) Rooms?/);
    const title = innerText(card, 'title-lg');
    out.push({
      source: 'Centaline', uid: `CEN-${href.split('_').pop()}`, siteId: href.split('_').pop(), url: `https://hk.centanet.com${href}`,
      title: title || 'Centaline listing', estate: title.split('・')[0].trim(),
      rent: rent[1], saleable: sa ? sa[1] : null, gross: !sa && gfa ? gfa[1] : null,
      bedrooms: rooms ? Number(rooms[1]) : (/Studio/.test(text) ? 0 : null),
      neighbourhood: innerText(card, 'area') || null, hoodId: `CEN-${hmaId}`, posted: null,
    });
  }
  return out;
}

export async function scrapeCentaline({ shard, deadline }) {
  const ids = shardOf(CENTALINE_HMA_IDS, shard);
  const cards = [];
  let pages = 0;
  for (const id of ids) {
    if (Date.now() > deadline) return { cards, pages, complete: false, error: `time budget reached after ${pages}/${ids.length} neighbourhoods` };
    const r = await politeGet(CENTALINE_LIST + id, { delayMs: 1100 });
    pages++;
    if (r.status !== 200) continue; // one bad neighbourhood page shouldn't stop the rest
    cards.push(...parseCentalineCards(r.text, id));
  }
  // Only the newest 24 per neighbourhood are visible, so this is never a full crawl: complete=false (no mark-missing).
  return { cards, pages, complete: false, error: null };
}

export { BlockedError };

// ---------- uhomes (student accommodation; en.uhomes.com/hk/hongkong, server-rendered cards) ----------
// Prices are the building's "From HK$x/month" (cheapest room), so these rows are tagged section=student.
const UHOMES_LIST = 'https://en.uhomes.com/hk/hongkong';
export function parseUhomesCards(html) {
  const out = [];
  for (const card of html.split('<a class="house-card').slice(1)) {
    const body = card.split('</a>')[0];
    const id = (body.match(/data-house-id="(\d+)"/) || [])[1];
    const href = (body.match(/href="(\/hk\/hongkong\/detail-[\w-]+)"/) || [])[1];
    const price = (body.match(/class="current-price"[^>]*>\s*HK\$([\d,]+)/) || [])[1];
    if (!id || !href || !price || !/\/month/.test(body)) continue;
    const title = htmlText((body.match(/<h2 class="title[^"]*"[^>]*>([\s\S]*?)<\/h2>/) || [])[1] || '');
    const location = innerText(body, 'location').replace(/,\s*Hong Kong\(China\)\s*$/, '');
    const tags = [...body.matchAll(/<span class="item"[^>]*>(?:<i[^>]*><\/i>)?\s*([^<]+)</g)].map(m => m[1].trim()).filter(Boolean);
    out.push({
      source: 'uhomes', uid: `UH-${id}`, siteId: id, url: `https://en.uhomes.com${href}`,
      title: location ? `${title} — ${location}` : (title || 'uhomes property'), estate: title, rent: price, saleable: null, gross: null,
      bedrooms: /whole rental|2[- ]?bed|3[- ]?bed/i.test(title) ? null : 1,
      neighbourhood: location || null, address: location || null, section: 'student',
      notes: ['From price (cheapest room)', ...tags.slice(0, 6)].join(' · '), posted: null,
    });
  }
  return out;
}
export async function scrapeUhomes({ deadline }) {
  // The city page server-renders its first page only (later pages load by script), so also read each
  // university page under /hk/hongkong/<school>; each shows its own nearby properties.
  const cards = [], seen = new Set();
  const first = await politeGet(UHOMES_LIST, { delayMs: 1500 });
  if (first.status !== 200) return { cards, pages: 1, complete: false, error: `HTTP ${first.status}` };
  const add = html => { for (const c of parseUhomesCards(html)) if (!seen.has(c.uid)) { seen.add(c.uid); cards.push(c); } };
  add(first.text);
  const schools = [...new Set([...first.text.matchAll(/href="(\/hk\/hongkong\/[a-z0-9-]+)"/g)].map(m => m[1])
    .filter(h => !/detail-|short-term/.test(h)))];
  let pages = 1;
  for (const path of schools) {
    if (Date.now() > deadline) return { cards, pages, complete: false, error: `time budget reached after ${pages} pages` };
    const r = await politeGet(`https://en.uhomes.com${path}`, { delayMs: 1500, allowStatus: [404] });
    pages++;
    if (r.status === 200) add(r.text);
  }
  return { cards, pages, complete: false, error: cards.length ? null : 'no uhomes cards found' };
}

// ---------- YouHouse (co-living agency; its home page lists its current rooms as <article class="listing-card">) ----------
const YOUHOUSE_PAGE = 'https://youhousehk.com/index-en';
export function parseYouhouseCards(html) {
  const out = [];
  for (const card of html.split('<article class="listing-card').slice(1)) {
    const body = card.split('</article>')[0];
    const attr = n => ((body.match(new RegExp(`data-${n}="([^"]*)"`)) || [])[1] || '').replace(/&amp;/g, '&');
    const code = (body.match(/data-listing-code="([^"]+)"/) || [])[1];
    const rent = attr('rent');
    if (!code || !rent) continue;
    const title = htmlText((body.match(/<h3[^>]*>([\s\S]*?)<\/h3>/) || [])[1] || '');
    const type = attr('type');
    const dd = [...body.matchAll(/<dd[^>]*>([\s\S]*?)<\/dd>/g)].map(m => htmlText(m[1]));
    const size = (dd[0] || '').match(/([\d,]+)\s*sq\s*ft/i);
    const walk = htmlText((body.match(/<span>(\d+ min walk[^<]*)<\/span>/) || [])[1] || '');
    out.push({
      source: 'YouHouse', uid: `YH-${code.replace(/^YH-/, '')}`, siteId: code, url: `${YOUHOUSE_PAGE}#listings`,
      title: `${title}${type ? ` (${type})` : ''}`, estate: title.split('·').pop().split(',')[0].trim(),
      rent, saleable: size ? size[1] : null, gross: null,
      bedrooms: /Shared room/i.test(type) ? 1 : (type.match(/(\d)-bed/) || [])[1] ? Number(type.match(/(\d)-bed/)[1]) : null,
      neighbourhood: title.split('·')[0].trim() || attr('district') || null, district: attr('district').includes('/') ? null : attr('district') || null,
      section: /Shared room/i.test(type) ? 'coliving' : undefined,
      notes: [walk, dd[1], attr('lease') === 'short' ? 'short-term OK' : ''].filter(Boolean).join(' · '), posted: null,
    });
  }
  return out;
}
export async function scrapeYouhouse() {
  const r = await politeGet(YOUHOUSE_PAGE, { delayMs: 1200 });
  if (r.status !== 200) return { cards: [], pages: 1, complete: false, error: `HTTP ${r.status}` };
  const cards = parseYouhouseCards(r.text);
  // the page shows the agency's whole current list, so a full read is complete
  return { cards, pages: 1, complete: cards.length > 0, error: cards.length ? null : 'no YouHouse cards found' };
}
