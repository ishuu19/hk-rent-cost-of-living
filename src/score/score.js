// Area + listing scoring and selection (README §10). Pure functions: inputs in, ranked result out.
import { hasBlocking } from '../clean/normalize.js';
import { freshness } from '../clean/freshness.js';
import { estimateMinutes } from '../reference/commute.js';
import { median, quantile } from '../clean/dedupe.js';
import { RVD_CLASS_BY_SQFT } from '../reference/profile.js';

const clip = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));

export const DEFAULTS = {
  // Priorities: listings first, then commute, then quality of life, then vibe. Same weights as the sheet (Settings E2:J2); they add up to 1.
  areaWeights: { S: 0.30, C: 0.25, Q: 0.20, V: 0.10, A: 0.10, G: 0.05 },
  listingWeights: { price: 0.30, value: 0.20, commute: 0.20, space: 0.10, fresh: 0.10, complete: 0.10 },
  vibeTarget: { Quiet: 0.15, Balanced: 0.5, Busy: 0.85 },
  groceryK: 1.6,          // ASSUMPTION: basket x 30 days x household x k = monthly food spend (confirm basket unit)
  sizeFloor: { whole_flat: 150, room: 60 },
  rentToIncomeWarn: 0.4,
  perAreaListings: 5,
  areas: 3,
};

/** Finder inputs -> normalised object */
export function parseInputs(raw) {
  const n = v => (v === '' || v == null ? null : Number(String(v).replace(/[^\d.]/g, '')));
  return {
    name: raw.name || '',
    income: n(raw.income),
    school: raw.school || '', schoolCustom: raw.schoolCustom || '',
    work: raw.work || '', workCustom: raw.workCustom || '',
    vibe: ['Quiet', 'Busy', 'Balanced'].includes(raw.vibe) ? raw.vibe : 'Balanced',
    qol: ['Low', 'Balanced', 'High'].includes(raw.qol) ? raw.qol : 'Balanced',
    rentBudget: n(raw.rentBudget), groceryBudget: n(raw.groceryBudget),
    household: Math.max(1, n(raw.household) || 1),
    minBeds: n(raw.minBeds) ?? 0, minSize: n(raw.minSize) ?? 0,
    priority: ['School', 'Work', 'Both'].includes(raw.priority) ? raw.priority : 'Both',
  };
}

export function areaWeights(qol) {
  // QoL level sets the QoL weight; the other five weights move together by a fifth of the change, so the total stays 1.
  const q = qol === 'Low' ? 0.10 : qol === 'High' ? 0.30 : 0.20, d = (q - 0.20) / 5, w = { ...DEFAULTS.areaWeights };
  for (const k of Object.keys(w)) w[k] = Math.round((k === 'Q' ? q : w[k] - d) * 1e6) / 1e6;
  return w;
}

export function commuteWeights(priority, hasSchool, hasWork) {
  let ws = priority === 'School' ? 1 : priority === 'Work' ? 0 : 0.5;
  if (!hasSchool) ws = 0;
  if (!hasWork) ws = hasSchool ? 1 : 0;
  return { ws, ww: hasSchool || hasWork ? 1 - ws : 0 };
}

// Bed spaces are never shown by default (a bed, not a room). Rooms/co-living/student are allowed for one-person households.
const typeAllowed = (t, household) => (t === 'bedspace' ? false : household <= 1 ? true : t === 'whole_flat' || t === 'serviced');

/** Hard filter with a rent cap multiplier (1.0 = exact budget). */
export function eligible(listings, inp, capMult = 1.0) {
  return listings.filter(l =>
    !hasBlocking(l) && l.rent_hkd != null && l.district &&
    (inp.rentBudget == null || l.rent_hkd <= inp.rentBudget * capMult) &&
    typeAllowed(l.listing_type, inp.household) &&
    (l.bedrooms == null ? l.listing_type === 'room' : (l.listing_type === 'whole_flat' || l.listing_type === 'serviced' ? l.bedrooms : 1) >= inp.minBeds) &&
    (l.area_sqft_est == null ? false : l.area_sqft_est >= inp.minSize * (softArea(l) ? 0.85 : 1)));
}
const softArea = l => /GROSS_AREA/.test(l.quality_flags || '');

/** Commute minutes from a point (neighbourhood centroid) to resolved destinations. */
function commuteFor(point, dest) {
  if (!dest || !point) return null;
  return estimateMinutes(point, dest);
}
const commuteScore = (ms, mw, ws, ww) => {
  if (ws + ww === 0) return 0.5;
  const m = (ms ?? 0) * ws + (mw ?? 0) * ww;
  return 1 - clip((m - 15) / 60);
};

/**
 * Main entry.
 * ctx = { listings (normalised, active), profiles (District_Profile rows), gaz (Gazetteer), dest: {school, work} (resolved), now }
 */
export function recommend(inp, ctx) {
  const { listings, profiles, gaz, dest, now = new Date() } = ctx;
  const { ws, ww } = commuteWeights(inp.priority, !!dest.school, !!dest.work);
  const warnings = [];
  if (inp.income && inp.rentBudget && inp.rentBudget / inp.income > DEFAULTS.rentToIncomeWarn)
    warnings.push(`Rent budget is ${Math.round(100 * inp.rentBudget / inp.income)}% of income (above ${DEFAULTS.rentToIncomeWarn * 100}%).`);
  if (!dest.school && inp.school) warnings.push(`School "${inp.school}" not recognised; commute to school ignored.`);
  if (!dest.work && inp.work) warnings.push(`Workplace "${inp.work}" not recognised; commute to work ignored.`);

  // district centroids (listing-weighted neighbourhood centroids)
  const centroid = new Map();
  for (const h of gaz.hoods) {
    if (!Number.isFinite(h.lat)) continue;
    const c = centroid.get(h.district) || { lat: 0, lon: 0, n: 0, district: h.district };
    c.lat += h.lat; c.lon += h.lon; c.n++; centroid.set(h.district, c);
  }
  for (const c of centroid.values()) { c.lat /= c.n; c.lon /= c.n; }

  // ---- fallback ladder (README §10.5)
  const steps = [
    { step: 0, cap: 1.0, minPer: DEFAULTS.perAreaListings, label: null },
    { step: 1, cap: 1.0, minPer: 3, label: 'Fewer than 5 matches in some areas; showing areas with at least 3.' },
    { step: 2, cap: 1.1, minPer: 3, label: 'Included listings up to 10% over budget (tagged).' },
    { step: 3, cap: 1.2, minPer: 3, label: 'Included listings up to 20% over budget (tagged).' },
    // step 4: widen gradually so "closest over budget" really is close
    ...[1.35, 1.5, 1.75, 2, 2.5, 3, Infinity].map(cap => ({ step: 4, cap, minPer: 3,
      label: cap === Infinity ? 'Very few matches at this budget: showing the cheapest options that fit your other needs (tagged with how far over budget).'
        : `Very few matches at this budget: showing the closest options up to ${Math.round((cap - 1) * 100)}% over budget (tagged).` })),
  ];
  let chosen = null;
  for (const s of steps) {
    const el = eligible(listings, inp, s.cap);
    const res = rankAreas(inp, el, { profiles, centroid, dest, ws, ww });
    const ok = res.filter(a => a.eligible >= s.minPer);
    if (ok.length >= DEFAULTS.areas || s === steps[steps.length - 1]) { chosen = { s, el, areas: ok.slice(0, DEFAULTS.areas), all: res, minPer: s.minPer }; break; }
  }
  if (chosen.s.label) warnings.push(chosen.s.label);
  const el = chosen.el;
  const roomsShare = el.length ? el.filter(l => l.listing_type !== 'whole_flat').length / el.length : 0;
  if (inp.household <= 1 && roomsShare > 0.7) warnings.push(`At HK$${fmt(inp.rentBudget)}, most matches are rooms or shared flats.`);

  const results = chosen.areas.map((a, i) => {
    const pool = el.filter(l => l.district === a.district);
    const scored = scoreListings(inp, pool, { gaz, dest, ws, ww, now, centroid: centroid.get(a.district) });
    // When over-budget rows are allowed, in-budget rows come first, then the smallest overshoot.
    if (chosen.s.cap > 1) scored.sort((x, y) => (x.overBudget > 0) - (y.overBudget > 0) || x.overBudget - y.overBudget || y.score - x.score);
    const picks = [];
    const perEstate = new Map(), seenCanon = new Set();
    for (const l of scored) {
      if (seenCanon.has(l.canonical_id)) continue;
      const e = l.estate || l.uid;
      if ((perEstate.get(e) || 0) >= 2) continue;
      picks.push(l); seenCanon.add(l.canonical_id); perEstate.set(e, (perEstate.get(e) || 0) + 1);
      if (picks.length === DEFAULTS.perAreaListings) break;
    }
    return { rank: i + 1, ...a, listings: picks };
  });
  return { inputs: inp, ladderStep: chosen.s.step, warnings, areas: results, ranking: chosen.all.map(a => ({ district: a.district, score: a.score, eligible: a.eligible, enough: a.eligible >= chosen.minPer, components: a.components })), eligibleTotal: el.length, weights: { area: areaWeights(inp.qol), commute: { ws, ww } } };
}

function rankAreas(inp, el, { profiles, centroid, dest, ws, ww }) {
  const w = areaWeights(inp.qol);
  const target = DEFAULTS.vibeTarget[inp.vibe];
  return profiles.map(p => {
    const pool = el.filter(l => l.district === p.district);
    // typical rent: median of matching active listings when n >= 5 (any price), else RVD fallback
    const matchingAll = ctxAllMatching(p.district, inp);
    let typicalRent = matchingAll.length >= 5 ? median(matchingAll) : null, typicalSrc = 'listings';
    if (typicalRent == null) {
      const size = Math.max(inp.minSize || 0, 300);
      const psf = p[`psf_rvd_${RVD_CLASS_BY_SQFT(size)}`];
      typicalRent = psf ? psf * size : null; typicalSrc = 'RVD';
    }
    const A = inp.rentBudget && typicalRent ? clip(inp.rentBudget / typicalRent) : 0.5;
    const c = centroid.get(p.district);
    const ms = commuteFor(c, dest.school), mw = commuteFor(c, dest.work);
    const C = commuteScore(ms, mw, ws, ww);
    const S = Math.min(1, pool.length / DEFAULTS.perAreaListings);   // 5 or more matching listings = full marks
    const V = 1 - Math.abs((p.vibe_index ?? 0.5) - target);
    const Q = p.qol_index ?? 0.5;
    const groc = p.food_basket_hkd ? p.food_basket_hkd * 30 * inp.household * DEFAULTS.groceryK : null;
    const G = inp.groceryBudget && groc ? clip(inp.groceryBudget / groc) : 0.5;
    const score = 100 * (w.A * A + w.C * C + w.S * S + w.V * V + w.Q * Q + w.G * G);
    return {
      district: p.district, score: Math.round(score * 10) / 10, eligible: pool.length,
      components: { A: r2(A), C: r2(C), S: r2(S), V: r2(V), Q: r2(Q), G: r2(G) },
      commuteSchool: ms, commuteWork: mw, typicalRent: typicalRent ? Math.round(typicalRent) : null, typicalSrc,
      estGroceries: groc ? Math.round(groc) : null, aqhi: p.aqhi_12m,
      why: whyLine({ A, C, Q, V, S }, p, inp),
    };
  }).sort((a, b) => b.score - a.score);

  function ctxAllMatching(district, inp2) {
    // all matching listings regardless of price (for "typical rent for you")
    return (rankAreas.allListings || []).filter(l => l.district === district && !hasBlocking(l) &&
      typeAllowed(l.listing_type, inp2.household) &&
      (l.listing_type === 'whole_flat' || l.listing_type === 'serviced' ? (l.bedrooms ?? 0) : 1) >= inp2.minBeds &&
      l.area_sqft_est >= Math.max(inp2.minSize || 0, DEFAULTS.sizeFloor[l.listing_type === 'whole_flat' ? 'whole_flat' : 'room'])).map(l => l.rent_hkd);
  }
}

function scoreListings(inp, pool, { dest, ws, ww, now, gaz, centroid }) {
  const w = DEFAULTS.listingWeights;
  // district price-per-sqft stats by type
  const stats = new Map();
  for (const t of new Set(pool.map(l => l.listing_type))) {
    const v = (rankAreasAll().filter(l => l.district === pool[0]?.district && l.listing_type === t && l.hkd_per_sqft != null).map(l => l.hkd_per_sqft)).sort((a, b) => a - b);
    stats.set(t, { med: quantile(v, 0.5), iqr: Math.max(1, (quantile(v, 0.75) ?? 0) - (quantile(v, 0.25) ?? 0)) });
  }
  return pool.map(l => {
    const r = inp.rentBudget ? l.rent_hkd / inp.rentBudget : 0.8;
    const price = 1 / (1 + Math.exp(10 * (r - 0.85)));
    const st = stats.get(l.listing_type);
    const value = st?.med != null && l.hkd_per_sqft != null ? clip(0.5 + 0.25 * (st.med - l.hkd_per_sqft) / st.iqr) : 0.5;
    const pt = (l.neighbourhood && gaz.centroid(l.neighbourhood)) || centroid;
    const pt2 = pt ? { ...pt, district: l.district } : null;
    const ms = commuteFor(pt2, dest.school), mw = commuteFor(pt2, dest.work);
    const commute = commuteScore(ms, mw, ws, ww);
    const space = inp.minSize > 0 && l.area_sqft_est ? clip(Math.log2(l.area_sqft_est / inp.minSize)) : 0.5;
    const fresh = freshness(l, now);
    const soft = (l.quality_flags || '').split('|').filter(f => ['BEDS_ESTIMATED', 'GROSS_AREA', 'NO_POSTED_DATE', 'RENT_RANGE', 'MULTI_UNIT_SPLIT', 'CONVERTED_PERIOD', 'NO_BEDS'].includes(f)).length;
    const complete = clip(1 - 0.2 * soft);
    const score = 100 * (w.price * price + w.value * value + w.commute * commute + w.space * space + w.fresh * fresh + w.complete * complete);
    const over = inp.rentBudget && l.rent_hkd > inp.rentBudget ? l.rent_hkd - inp.rentBudget : 0;
    return { ...l, score: Math.round(score * 10) / 10, commuteSchool: ms, commuteWork: mw, overBudget: over };
  }).sort((a, b) => b.score - a.score);
}

// all active listings (set by caller) — used for district medians independent of the budget filter
export function setUniverse(listings) { rankAreas.allListings = listings; }
function rankAreasAll() { return rankAreas.allListings || []; }

function whyLine(c, p, inp) {
  const parts = [];
  if (c.C >= 0.7) parts.push('short commute');
  else if (c.C < 0.4) parts.push('long commute');
  if (c.A >= 0.8) parts.push('typical rent fits budget');
  else if (c.A < 0.4) parts.push('rents mostly above budget');
  if (c.S >= 0.8) parts.push('plenty of matches');
  if (c.Q >= 0.6) parts.push('good air/facilities');
  if (c.V >= 0.85) parts.push(`${inp.vibe.toLowerCase()} feel matches`);
  return parts.join('; ') || 'balanced on all factors';
}
const r2 = x => Math.round(x * 100) / 100;
const fmt = n => (n == null ? '' : Number(n).toLocaleString('en-US'));
