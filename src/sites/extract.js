// Generic card extraction used by every adapter. Three strategies, merged:
//  1) JSON embedded in the page (__NEXT_DATA__, __NUXT__, JSON-LD, other <script type="application/json">)
//  2) JSON responses captured while a headless browser loads the page (browser mode)
//  3) HTML anchors that match the site's detail-URL pattern, reading the nearest "card" text
// Adapters then tune field mapping once Phase 1 shows the real structure (see `npm run probe`).
import * as cheerio from 'cheerio';

const RENT_KEYS = ['rent', 'monthlyRent', 'monthly_rent', 'rentPrice', 'rentalPrice', 'rental', 'leasePrice', 'lease_price', 'price', 'rent_price', 'rentAmount'];
const ID_KEYS = ['id', 'listingId', 'listing_id', 'propertyId', 'property_id', 'postId', 'post_id', 'refNo', 'ref_no', 'code', 'uuid'];
const TITLE_KEYS = ['title', 'name', 'estateName', 'estate_name', 'buildingName', 'building_name', 'propertyName', 'displayName', 'headline'];
const AREA_S = ['saleableArea', 'saleable_area', 'netArea', 'net_area', 'saleable', 'sa', 'netSize', 'size', 'area', 'floorArea'];
const AREA_G = ['grossArea', 'gross_area', 'gfa', 'grossSize'];
const BED_KEYS = ['bedrooms', 'bedroom', 'bedroomCount', 'numBedrooms', 'rooms', 'room', 'roomCount'];
const BATH_KEYS = ['bathrooms', 'bathroom', 'bathroomCount'];
const DIST_KEYS = ['district', 'districtName', 'district_name', 'region', 'area_name'];
const HOOD_KEYS = ['neighbourhood', 'neighborhood', 'subDistrict', 'sub_district', 'location', 'estateArea', 'zone', 'areaName'];
const LAT_KEYS = ['lat', 'latitude'], LON_KEYS = ['lng', 'lon', 'longitude'];
const URL_KEYS = ['url', 'link', 'href', 'detailUrl', 'permalink', 'slug', 'path'];
const DATE_KEYS = ['postedDate', 'posted_at', 'postDate', 'createdAt', 'created_at', 'publishDate', 'publishedAt', 'updatedAt', 'updated_at', 'lastUpdate', 'refreshDate', 'listedDate', 'date'];

const pick = (o, keys) => { for (const k of keys) if (o[k] != null && o[k] !== '' && typeof o[k] !== 'object') return o[k]; return null; };
const pickDeep = (o, keys) => {
  const v = pick(o, keys);
  if (v != null) return v;
  for (const k of keys) if (o[k] && typeof o[k] === 'object') { const n = pick(o[k], ['value', 'amount', 'en', 'name', 'text']); if (n != null) return n; }
  return null;
};

/** Walk any JSON value, yielding objects that look like rental listings. */
export function* walkListings(node, depth = 0) {
  if (!node || depth > 12) return;
  if (Array.isArray(node)) { for (const x of node) yield* walkListings(x, depth + 1); return; }
  if (typeof node !== 'object') return;
  const rent = pickDeep(node, RENT_KEYS);
  const hasId = pick(node, ID_KEYS) != null || pick(node, URL_KEYS) != null;
  const hasShape = pickDeep(node, AREA_S) != null || pickDeep(node, BED_KEYS) != null || pickDeep(node, TITLE_KEYS) != null;
  const rentNum = Number(String(rent ?? '').replace(/[^\d.]/g, ''));
  if (rent != null && hasId && hasShape && rentNum >= 1500 && rentNum <= 1e6) { yield node; return; }
  for (const v of Object.values(node)) if (v && typeof v === 'object') yield* walkListings(v, depth + 1);
}

export function jsonToCard(o, { origin, source }) {
  let url = pick(o, URL_KEYS);
  if (url && !/^https?:/.test(url)) url = new URL(String(url), origin).href;
  return {
    source, siteId: pick(o, ID_KEYS), url, title: pickDeep(o, TITLE_KEYS),
    rent: pickDeep(o, RENT_KEYS), saleable: pickDeep(o, AREA_S), gross: pickDeep(o, AREA_G),
    bedrooms: pickDeep(o, BED_KEYS), bathrooms: pickDeep(o, BATH_KEYS),
    district: pickDeep(o, DIST_KEYS), neighbourhood: pickDeep(o, HOOD_KEYS),
    lat: pickDeep(o, LAT_KEYS) ?? o.location?.lat ?? o.geo?.latitude, lon: pickDeep(o, LON_KEYS) ?? o.location?.lng ?? o.geo?.longitude,
    posted: pickDeep(o, DATE_KEYS),
  };
}

/**
 * Nuxt 3 / SvelteKit "devalue" payloads (script#__NUXT_DATA__) are a flat array where objects and arrays hold
 * indexes into that array. Rebuild the real object graph so listings can be found in it.
 */
export function unflattenDevalue(arr) {
  if (!Array.isArray(arr) || !arr.length) return arr;
  const memo = new Map();
  const WRAP = new Set(['Reactive', 'ShallowReactive', 'Ref', 'ShallowRef', 'EmptyRef', 'EmptyShallowRef', 'NuxtError']);
  const get = (i, depth = 0) => {
    if (typeof i !== 'number' || i < 0 || i >= arr.length) return i === -1 ? undefined : null;
    if (memo.has(i)) return memo.get(i);
    if (depth > 60) return null;
    const v = arr[i];
    if (v === null || typeof v !== 'object') { memo.set(i, v); return v; }
    if (Array.isArray(v)) {
      if (typeof v[0] === 'string' && v.length >= 1 && (WRAP.has(v[0]) || ['Date', 'Set', 'Map', 'BigInt', 'RegExp', 'null'].includes(v[0]))) {
        const tag = v[0];
        if (WRAP.has(tag)) { const r = get(v[1], depth + 1); memo.set(i, r); return r; }
        if (tag === 'Date') { memo.set(i, v[1]); return v[1]; }
        if (tag === 'Set') { const r = v.slice(1).map(x => get(x, depth + 1)); memo.set(i, r); return r; }
        if (tag === 'Map') { const r = {}; memo.set(i, r); for (let k = 1; k < v.length; k += 2) r[String(get(v[k], depth + 1))] = get(v[k + 1], depth + 1); return r; }
        if (tag === 'null') { const r = {}; memo.set(i, r); for (let k = 1; k < v.length; k += 2) r[v[k]] = get(v[k + 1], depth + 1); return r; }
        memo.set(i, v[1]); return v[1];
      }
      const r = []; memo.set(i, r);
      for (const x of v) r.push(get(x, depth + 1));
      return r;
    }
    const r = {}; memo.set(i, r);
    for (const [k, x] of Object.entries(v)) r[k] = get(x, depth + 1);
    return r;
  };
  return get(0);
}

const looksDevalue = j => Array.isArray(j) && j.length > 5 && j.slice(0, 50).some(x => x && typeof x === 'object' && !Array.isArray(x) && Object.values(x).every(v => typeof v === 'number'));

/** Embedded JSON blobs in an HTML page. */
export function embeddedJson(html) {
  const $ = cheerio.load(html);
  const blobs = [];
  $('script#__NEXT_DATA__, script#__NUXT_DATA__, script[type="application/json"], script[type="application/ld+json"]').each((_, el) => {
    try {
      const j = JSON.parse($(el).text());
      blobs.push(looksDevalue(j) ? unflattenDevalue(j) : j);
    } catch { /* ignore */ }
  });
  $('script:not([src])').each((_, el) => {
    const t = $(el).text();
    const m = t.match(/window\.__(?:NUXT|INITIAL_STATE|PRELOADED_STATE|APOLLO_STATE)__\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
    if (m) { try { blobs.push(JSON.parse(m[1])); } catch { /* not pure JSON */ } }
  });
  return blobs;
}

/** HTML card heuristic: for each anchor matching detailRe, climb to the smallest ancestor whose text has a HK$ price. */
export function anchorCards(html, { origin, source, detailRe }) {
  const $ = cheerio.load(html);
  const out = new Map();
  $('a[href]').each((_, a) => {
    const href = $(a).attr('href');
    if (!href || !detailRe.test(href)) return;
    const url = new URL(href, origin).href.replace(/#.*$/, '');
    if (out.has(url)) return;
    let node = $(a), text = '';
    for (let i = 0; i < 8 && node.length; i++) {
      text = node.text().replace(/\s+/g, ' ').trim();
      if (/(HK)?\$\s?\d[\d,]{2,}|\$\d+(\.\d)?k/i.test(text) && text.length < 1500) break;
      node = node.parent();
    }
    if (!/\$\s?\d/.test(text)) return;
    const rent = (text.match(/(?:HK)?\$\s?(\d[\d,]{3,}|\d+(?:\.\d)?k)/i) || [])[0];
    out.set(url, {
      source, url, title: $(a).attr('title') || $(a).text().replace(/\s+/g, ' ').trim().slice(0, 150) || text.slice(0, 120),
      rent, areaText: text,
      posted: (text.match(/Advertis(?:e)?ment Date\s*(\d{1,2}\/\d{1,2}\/\d{4})/i) || [])[1]
        || (text.match(/\d+\s*(?:minute|min|hour|day|week)s?\s*ago|\d{4}-\d{2}-\d{2}/i) || [])[0] || null,
      cardText: text.slice(0, 400),
    });
  });
  return [...out.values()];
}

/** Merge strategies; prefer JSON cards (structured) and fill gaps from anchor cards with the same URL. */
export function extractCards(html, cfg, capturedJson = []) {
  const cards = new Map();
  for (const blob of [...embeddedJson(html), ...capturedJson]) {
    for (const o of walkListings(blob)) {
      const c = jsonToCard(o, cfg);
      const key = c.url || `${cfg.source}:${c.siteId}`;
      if (!cards.has(key)) cards.set(key, c);
    }
  }
  for (const c of anchorCards(html, cfg)) {
    if (!cards.has(c.url)) cards.set(c.url, c);
    else { const j = cards.get(c.url); for (const k of Object.keys(c)) if (j[k] == null) j[k] = c[k]; }
  }
  return [...cards.values()];
}
