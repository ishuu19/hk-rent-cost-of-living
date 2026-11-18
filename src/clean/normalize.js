// Turn a raw card (from any site adapter, or a Listings_History row) into the unified listing schema.
import {
  parseRent, parseArea, parseBedrooms, estimateBedsFromArea, parsePosted, classifyType,
  scrubText, normEstate, splitMultiUnit, toHKTString,
} from './parse.js';

const SOURCE_PREFIX = {
  ricacorp: 'RIC', '28hse': 'HSE', centaline: 'CEN', midland: 'MID', spacious: 'SP',
  squarefoot: 'SQ', uhomes: 'UH', youhouse: 'YH', flatio: 'FL',
};

export function sourceKey(source) {
  const s = String(source || '').toLowerCase();
  for (const k of Object.keys(SOURCE_PREFIX)) if (s.includes(k)) return k;
  return s.replace(/\W+/g, '');
}

/**
 * raw: { source, siteId, url, title, estate?, rent, saleable?, gross?, areaText?, bedrooms?, bathrooms?,
 *        district?, neighbourhood?, lat?, lon?, posted?, furnished?, section? ('room'|...) , firstSeen?, lastSeen? }
 * Returns an array (multi-unit ads can split into several listings).
 */
export function normalize(raw, gaz, scrapeTime = new Date()) {
  const flags = [];
  const src = sourceKey(raw.source);
  const title = scrubText(raw.title);
  const url = raw.url ? String(raw.url).replace(/[?&](utm_[^&]+|ref=[^&]+)/g, '') : null;
  if (!url) flags.push('NO_URL');
  if (url && NON_RESIDENTIAL_URL.test(url)) flags.push('NON_RESIDENTIAL');

  const r = parseRent(raw.rent);
  flags.push(...r.flags);
  const txt = `${raw.title || ''} ${raw.rent || ''}`;
  if (/\b(RMB|CNY|USD|US\$|EUR|GBP)\b|人民幣|人民币/i.test(txt)) flags.push('FOREIGN_CURRENCY');
  if (/short[- ]?term|\b\d{1,2}\s*(?:days?|nights?)\b|per (?:night|day|week)|nightly|daily rent|weekly rent|日租|短租|短期/i.test(txt)) flags.push('SHORT_STAY');
  const a = parseArea({ saleable: raw.saleable, gross: raw.gross, text: raw.areaText || title });
  flags.push(...a.flags);
  let b = parseBedrooms({ value: raw.bedrooms, url, title });
  const type = classifyType({ source: `${raw.source || ''} ${raw.section || ''}`, title, url, area: a.est });
  if (a.est != null && a.est < 100 && type === 'whole_flat') flags.push('TINY_OR_ERROR');
  if (a.est != null && a.est < 40) flags.push('TINY_OR_ERROR');
  if (type === 'room' || type === 'bedspace') b = { beds: 1, source: type };
  if (b.beds == null && type === 'whole_flat') {
    const est = estimateBedsFromArea(a.est);
    if (est != null) { b = { beds: est, source: 'estimated' }; flags.push('BEDS_ESTIMATED'); }
  }
  if (b.beds == null) flags.push('NO_BEDS');

  const loc = gaz.resolve({
    lat: raw.lat != null ? Number(raw.lat) : NaN, lon: raw.lon != null ? Number(raw.lon) : NaN,
    neighbourhood: raw.neighbourhood, district: raw.district, text: `${url || ''} ${title}`, hoodId: raw.hoodId,
  });
  if (!loc.district) flags.push('NO_DISTRICT');

  const posted = parsePosted(raw.posted, raw.scrapedAt ? new Date(raw.scrapedAt) : scrapeTime);
  if (!posted.at) flags.push('NO_POSTED_DATE');

  const siteId = String(raw.siteId || (url ? url.split(/[/_-]/).filter(Boolean).pop() : title)).replace(/\?.*$/, '');
  const uid = raw.uid || `${SOURCE_PREFIX[src] || src.toUpperCase().slice(0, 3)}-${siteId}`;
  const now = toHKTString(scrapeTime);

  const base = {
    uid, canonical_id: uid, source: src, url, title,
    estate: normEstate(raw.estate || title), listing_type: type,
    rent_hkd: r.rent, area_saleable_sqft: a.saleable, area_gross_sqft: a.gross, area_sqft_est: a.est,
    bedrooms: b.beds, bedrooms_source: b.source, bathrooms: raw.bathrooms != null && raw.bathrooms !== '' ? Number(raw.bathrooms) : null,
    furnished: raw.furnished ?? null,
    district: loc.district, neighbourhood: loc.neighbourhood, district_method: loc.method,
    lat: raw.lat != null && raw.lat !== '' ? Number(raw.lat) : null, lon: raw.lon != null && raw.lon !== '' ? Number(raw.lon) : null,
    posted_at: posted.at, posted_precision: posted.precision,
    first_seen_at: raw.firstSeen || now, last_seen_at: raw.lastSeen || now,
    hkd_per_sqft: r.rent && a.est ? Math.round((r.rent / a.est) * 10) / 10 : null,
  };

  const multi = splitMultiUnit(raw.title);
  if (multi.length) {
    return multi.map((u, i) => finish({ ...base, uid: `${uid}#${i + 1}`, canonical_id: `${uid}#${i + 1}`, rent_hkd: u.rent, bedrooms: u.beds, bedrooms_source: 'title',
      hkd_per_sqft: null }, [...flags.filter(f => f !== 'NO_BEDS' && f !== 'BEDS_ESTIMATED'), 'MULTI_UNIT_SPLIT']));
  }
  return [finish(base, flags)];
}

function finish(row, flags) {
  row.quality_flags = [...new Set(flags)].join('|');
  row.raw_hash = hash(`${row.rent_hkd}|${row.area_sqft_est}|${row.bedrooms}|${row.title}`);
  return row;
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}

/** Flags that remove a row from scoring entirely. */
export const BLOCKING_FLAGS = ['NON_RESIDENTIAL', 'FOREIGN_CURRENCY', 'SHORT_STAY', 'NO_RENT', 'NO_DISTRICT', 'NO_URL', 'OUTLIER_RENT_LOW', 'OUTLIER_RENT_HIGH', 'OUTLIER_AREA', 'OUTLIER_PSF', 'TINY_OR_ERROR', 'NO_AREA'];
/** Flags that keep a row but lower its completeness score. */
export const SOFT_FLAGS = ['BEDS_ESTIMATED', 'GROSS_AREA', 'NO_POSTED_DATE', 'RENT_RANGE', 'MULTI_UNIT_SPLIT', 'CONVERTED_PERIOD', 'NO_BEDS'];

// Offices, shops, industrial units and parking spaces are not homes (28Hse/Squarefoot put them under /rent/office etc.).
export const NON_RESIDENTIAL_URL = /\/rent\/(?:office|shop|shops|industrial|carpark|car-park|parking|commercial|retail)\b|\/(?:office|shop|industrial|carpark)-for-rent\b/i;
export function hasBlocking(row) {
  const f = (row.quality_flags || '').split('|');
  if (row.url && NON_RESIDENTIAL_URL.test(row.url)) return true;
  return BLOCKING_FLAGS.some(b => f.includes(b));
}
