// Field parsers. Each returns { value, flags[] } or a plain value; nothing here throws on bad input.

const SQM_TO_SQFT = 10.7639;
export const GROSS_TO_SALEABLE = 0.75; // typical HK efficiency ratio; tune per site in Phase 3

/** "HK$18,000" | "18k" | "$11,000-14,500" | 18000 -> { rent, flags } */
export function parseRent(input) {
  const flags = [];
  if (input == null || input === '') return { rent: null, flags: ['NO_RENT'] };
  let s = String(input).replace(/\s+/g, ' ').trim();
  const nums = [...s.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*([kK萬万])?/g)].map(m => {
    let n = Number(m[1].replace(/,/g, ''));
    if (m[2] === 'k' || m[2] === 'K') n *= 1000;
    if (m[2] === '萬' || m[2] === '万') n *= 10000;
    return n;
  }).filter(n => n > 0);
  if (!nums.length) return { rent: null, flags: ['NO_RENT'] };
  let rent = nums[0];
  if (nums.length >= 2 && /\d\s*[kK]?\s*(?:[-–~至]|\bto\b)\s*(?:HK)?\$?\s*\d/.test(s)) { rent = Math.min(...nums.slice(0, 2)); flags.push('RENT_RANGE'); }
  if (rent < 500 && /k/i.test(s) === false && rent >= 1 && rent < 100) { rent *= 1000; flags.push('RENT_SCALED_K'); }
  if (/week|週|周/i.test(s)) { rent = rent * 52 / 12; flags.push('CONVERTED_PERIOD'); }
  else if (/night|day|晚|日/i.test(s) && rent < 3000) { rent = rent * 30; flags.push('CONVERTED_PERIOD'); }
  rent = Math.round(rent);
  if (rent < 1500) flags.push('OUTLIER_RENT_LOW');
  if (rent > 300000) flags.push('OUTLIER_RENT_HIGH');
  return { rent, flags };
}

/** Detect multi-unit ads like "1 bedroom $11k, 2 bedrooms $14.5k". Returns [{beds, rent}] when 2+ pairs found. */
export function splitMultiUnit(title) {
  if (!title) return [];
  const re = /(\d)\s*(?:bed(?:room)?s?|br|房)[^$\d]{0,12}\$?\s*(\d[\d,.]*)\s*([kK])?/g;
  const out = [];
  for (const m of String(title).matchAll(re)) {
    let rent = Number(m[2].replace(/,/g, ''));
    if (m[3]) rent *= 1000;
    if (rent >= 1500) out.push({ beds: Number(m[1]), rent: Math.round(rent) });
  }
  return out.length >= 2 ? out : [];
}

/** Area: accepts {saleable, gross} numbers/strings or text with "ft²"/"sq ft"/"m²". */
export function parseArea({ saleable, gross, text } = {}) {
  const flags = [];
  const num = v => {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return v;
    const m = String(v).replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(m²|m2|sqm|平方米)?/i);
    if (!m) return null;
    return m[2] ? Number(m[1]) * SQM_TO_SQFT : Number(m[1]);
  };
  let s = num(saleable), g = num(gross);
  if (s == null && g == null && text) {
    const t = String(text).replace(/,/g, '');
    const ms = t.match(/(?:saleable|實用|SA)[^\d]{0,12}(\d{2,5})/i);
    const mg = t.match(/(?:gross|建築|GFA)[^\d]{0,12}(\d{2,5})/i);
    const any = t.match(/(\d{2,5})\s*(?:sq\.?\s*ft|ft²|呎|sf)\b/i) || t.match(/(\d{2,4}(?:\.\d)?)\s*(?:m²|sqm|平方米)/i);
    if (ms) s = Number(ms[1]);
    if (mg) g = Number(mg[1]);
    if (!ms && !mg && any) s = /m²|sqm|平方米/i.test(any[0]) ? Number(any[1]) * SQM_TO_SQFT : Number(any[1]);
  }
  let est = s;
  if (est == null && g != null) { est = g * GROSS_TO_SALEABLE; flags.push('GROSS_AREA'); }
  if (est == null) return { saleable: null, gross: g, est: null, flags: ['NO_AREA'] };
  est = Math.round(est);
  if (est > 5000) flags.push('OUTLIER_AREA');
  return { saleable: s == null ? null : Math.round(s), gross: g == null ? null : Math.round(g), est, flags };
}

/** Bedrooms from structured value, URL slug, or title. */
export function parseBedrooms({ value, url, title } = {}) {
  if (value !== null && value !== undefined && value !== '' && !Number.isNaN(Number(value))) return { beds: Number(value), source: 'field' };
  const slug = String(url || '');
  let m = slug.match(/(\d+)-beds?\b/i);
  if (m) return { beds: Number(m[1]), source: 'url' };
  if (/\bstudio\b/i.test(slug)) return { beds: 0, source: 'url' };
  const t = String(title || '');
  m = t.match(/(\d)\s*[- ]?(?:bed(?:room)?s?|br\b|房)/i) || t.match(/(\d)\s*Rooms?\s*\d*\s*Living/i);
  if (m) return { beds: Number(m[1]), source: 'title' };
  if (/studio|開放式/i.test(t)) return { beds: 0, source: 'title' };
  return { beds: null, source: null };
}

export function estimateBedsFromArea(area) {
  if (area == null) return null;
  if (area < 300) return 1;
  if (area < 550) return 2;
  if (area < 850) return 3;
  return 4;
}

/**
 * Posted date in many formats -> ISO string (HKT, no offset suffix) + precision.
 * Handles: ISO "2026-11-13[ 14:05]", Sheets serial 46339(.48), relative "3 hours ago", "14 minutes", "2 days ago", "1 week ago".
 * `ref` is the scrape time (Date).
 */
export function parsePosted(input, ref = new Date()) {
  if (input == null || input === '') return { at: null, precision: null };
  const s = String(input).trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) { // Google Sheets serial (days since 1899-12-30)
    const ms = Date.UTC(1899, 11, 30) + Number(s) * 86400000;
    return { at: toHKTString(new Date(ms - 8 * 3600000)), precision: s.includes('.') ? 'minute' : 'day' };
  }
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (m) {
    const hasTime = m[4] != null && !(m[4] === '00' && m[5] === '00');
    return { at: `${m[1]}-${m[2]}-${m[3]} ${hasTime ? `${m[4]}:${m[5]}` : '12:00'}`, precision: hasTime ? 'minute' : 'day' };
  }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);   // dd/mm/yyyy (Ricacorp "Advertisement Date")
  if (m) return { at: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')} 12:00`, precision: 'day' };
  m = s.match(/^(\d+)\s*(minute|min|hour|hr|day|week|month)s?/i);
  if (m) {
    const n = Number(m[1]);
    const unit = m[2].toLowerCase();
    const mult = unit.startsWith('min') ? 60e3 : unit.startsWith('h') ? 3600e3 : unit.startsWith('d') ? 86400e3 : unit.startsWith('w') ? 7 * 86400e3 : 30 * 86400e3;
    return { at: toHKTString(new Date(ref.getTime() - n * mult)), precision: unit.startsWith('d') || unit.startsWith('w') || unit.startsWith('mo') ? 'day' : 'minute' };
  }
  if (/^(today|just now|剛剛|今日)/i.test(s)) return { at: toHKTString(ref), precision: 'day' };
  if (/^yesterday|昨日/i.test(s)) return { at: toHKTString(new Date(ref.getTime() - 86400e3)), precision: 'day' };
  return { at: null, precision: null };
}

/** Date -> "YYYY-MM-DD HH:mm" in Hong Kong time (UTC+8, no DST). */
export function toHKTString(d) {
  const t = new Date(d.getTime() + 8 * 3600000);
  return t.toISOString().slice(0, 16).replace('T', ' ');
}
export function hktToDate(s) {
  if (!s) return null;
  const [d, t = '00:00'] = s.split(' ');
  return new Date(`${d}T${t}:00+08:00`);
}

/** Listing type from source section + title text. */
export function classifyType({ source = '', title = '', url = '', area = null }) {
  const src = String(source).toLowerCase();
  const t = `${title} ${url}`.toLowerCase();
  if (/uhomes/.test(src)) return 'student';
  if (/youhouse/.test(src)) return 'coliving';
  if (/serviced|服務式/.test(t)) return 'serviced';
  // bed spaces / dormitory beds / capsules: a bed, not a room. Excluded from Finder results by default.
  if (/床位|bed ?space|capsule|太空艙|dormitor|宿舍|worker beds?|labou?r beds?|bed rental|beds? for rent|hostel/.test(t)) return 'bedspace';
  // Evidence of a whole flat beats a "room" section label ("living room", "helper room" are not rooms for rent).
  const whole = /\b[2-9]\s*-?\s*(?:beds?|bedrooms?|br|房)\b|\b(?:two|three|four)[- ]bedroom|whole (?:flat|unit|apartment)|entire (?:flat|unit|apartment)|[2-9]房/.test(t)
    || (area != null && area >= 400);
  const room = /(?:private|single|double|master|ensuite|en-suite|shared?) room|rooms? (?:for rent|to let|available|rental)|room rental|flat ?share|share ?(?:flat|hse|house)|sharing|室友|合租|分租|劏房|subdivided|房間/.test(t);
  if (whole) return 'whole_flat';
  if (room || /room/.test(src)) return 'room';
  return 'whole_flat';
}

/** Phone-number scrub for free text (HK 8-digit numbers). */
export function scrubText(t) {
  if (!t) return '';
  return String(t)
    .replace(/\b[2-9]\d{3}\s?\d{4}\b/g, '[phone]')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

/** Estate/building name normalisation for dedupe. */
export function normEstate(t) {
  return String(t || '').toUpperCase()
    .replace(/\b(BLOCK|TOWER|BLK|TWR|PHASE|PH)\s*[\w-]+/g, ' ')
    .replace(/\bTHE\b/g, ' ')
    .replace(/[^A-Z0-9一-鿿 ]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
