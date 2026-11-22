// The Finder as a web API: inputs in, ranked areas + listings + commute + evidence out. Reuses the repo's scorer (src/score/score.js).
import * as pg from '../core/pg.js';
import { loadReference } from '../jobs/pipeline.js';
import { buildProfiles, RVD_CLASS_BY_SQFT } from '../reference/profile.js';
import { pickRepresentatives } from '../clean/dedupe.js';
import { parseInputs, recommend, setUniverse, eligible, DEFAULTS, areaWeights } from '../score/score.js';
import { resolveDestination } from '../reference/commute.js';
import { SCHOOLS, WORK_HUBS, CROSSWALK } from '../reference/static.js';
import { bootstrapMedianCI, mannWhitney, wilson, twoProportion, rankStability, median } from './stats.js';
import { computeCommute } from '../jobs/commute.js';
import { DISTRICTS } from '../config.js';

const SQM = 10.7639;
let cache = { at: 0, data: null };

/** Reference tables + listings, kept warm for 10 minutes between requests. */
export async function loadData({ now = new Date(), source = 'sheet', listings = null } = {}) {
  if (cache.data && now - cache.at < 600e3 && !listings) return cache.data;
  const { gaz, tables } = await loadReference(source);
  const fresh = r => { const t = Date.parse(r.last_seen_at || ''); return !Number.isFinite(t) || now - t < 10 * 864e5; };   // not seen for 10 days: probably gone
  const reps = listings || pickRepresentatives((await pg.allActive()).filter(fresh));
  const profiles = buildProfiles(tables, reps);
  const data = { gaz, tables, listings: reps, profiles, loadedAt: now.toISOString() };
  if (!listings) cache = { at: +now, data };
  return data;
}

export function meta(data) {
  const names = new Set(WORK_HUBS.map(w => w.name.toLowerCase()));
  const hoods = [...new Set(data.gaz.hoods.map(h => h.name.replace(/\s*\|\s*/g, ' / ').trim()))].filter(n => !names.has(n.toLowerCase())).sort((a, b) => a.localeCompare(b));
  return { schools: SCHOOLS.map(s => ({ short: s.short, name: s.name })), workplaces: [...WORK_HUBS.map(w => w.name), ...hoods], districts: DISTRICTS, defaults: { areaWeights: DEFAULTS.areaWeights } };
}

const keep = (l, med = {}) => ({ id: l.uid, posted: l.posted_at || l.first_seen_at || null, furnished: l.furnished || null, vsArea: med[l.listing_type] && l.hkd_per_sqft ? Math.round(100 * (med[l.listing_type] - l.hkd_per_sqft) / med[l.listing_type]) : null, title: l.title, url: l.url, source: l.source, type: l.listing_type, rent: l.rent_hkd, sqft: l.area_sqft_est, beds: l.bedrooms, psf: l.hkd_per_sqft,
  hood: l.neighbourhood, score: l.score, over: l.overBudget || 0, isNew: !!l.is_new_24h, commuteSchool: l.commuteSchool, commuteWork: l.commuteWork });

const series = (rows, keyFn, valFn, last) => rows.slice(-last).map(r => ({ x: keyFn(r), y: valFn(r) }));

export async function analyse(raw, data, { now = new Date() } = {}) {
  const inp = parseInputs(raw);
  const { gaz, tables, listings, profiles } = data;
  setUniverse(listings);
  const dest = {
    school: await resolveDestination({ choice: inp.school, custom: inp.schoolCustom }, gaz, { allowNetwork: false }),
    work: await resolveDestination({ choice: inp.work, custom: inp.workCustom }, gaz, { allowNetwork: false }),
  };
  const result = recommend(inp, { listings, profiles, gaz, dest, now });
  const top = result.areas.map(a => a.district), cw = new Map(CROSSWALK.map(c => [c.district, c]));

  // ---- evidence 1: ranking stability under perturbed weights
  const w = { ...areaWeights(inp.qol) };
  const stability = rankStability(result.ranking.filter(a => a.enough), w);

  // ---- evidence 2: price per sq ft of whole flats, top areas vs the rest (bootstrap CI + Mann-Whitney)
  const psfBy = new Map();
  for (const l of listings) if (l.listing_type === 'whole_flat' && l.hkd_per_sqft > 0 && l.hkd_per_sqft < 500 && l.district) { if (!psfBy.has(l.district)) psfBy.set(l.district, []); psfBy.get(l.district).push(l.hkd_per_sqft); }
  const rest = [...psfBy.entries()].filter(([d]) => !top.includes(d)).flatMap(([, v]) => v);
  const price = top.map(d => ({ district: d, ci: bootstrapMedianCI(psfBy.get(d) || [], { seed: 11 + d.length }), vsRest: mannWhitney(psfBy.get(d) || [], rest) }));

  // ---- evidence 3: share of matching listings that fit the budget, top areas vs the other areas
  const matching = eligible(listings, { ...inp, rentBudget: null }, 1);
  const fit = inp.rentBudget ? (() => {
    const ok = l => l.rent_hkd <= inp.rentBudget;
    const topRows = matching.filter(l => top.includes(l.district)), restRows = matching.filter(l => !top.includes(l.district));
    const perArea = top.map(d => { const v = matching.filter(l => l.district === d); return { district: d, ...wilson(v.filter(ok).length, v.length) }; });
    const t = twoProportion(topRows.filter(ok).length, topRows.length, restRows.filter(ok).length, restRows.length);
    return { perArea, top: wilson(topRows.filter(ok).length, topRows.length), rest: wilson(restRows.filter(ok).length, restRows.length), test: t, budget: inp.rentBudget };
  })() : null;

  // ---- trends (government series)
  const cls = RVD_CLASS_BY_SQFT(Math.max(inp.minSize || 0, 300));
  const rvdRows = tables.rvd.filter(r => r.date);
  const trends = {
    rentClass: cls,
    rent: top.map(d => { const region = cw.get(d).rvd_region, col = `${region} - Class ${cls}`; return { district: d, region, points: series(rvdRows.filter(r => Number(r[col]) > 0), r => r.date, r => Math.round(Number(r[col]) / SQM * 10) / 10, 60) }; }),
    aqhi: top.map(d => ({ district: d, points: series(tables.aqhi.filter(r => r[d] !== '' && r[d] != null), r => r.date, r => Number(r[d]), 60) })),
    rentToIncome: top.map(d => ({ district: d, points: tables.rti.filter(r => r.DCDesc === d).map(r => ({ x: String(r.period), y: Number(r.figure) })).sort((a, b) => a.x.localeCompare(b.x)) })),
  };

  const P = ['district', 'median_hh_income', 'aqhi_12m', 'density_per_km2', 'facilities_per_10k', 'rent_to_income_pct', 'degree_share_pct', 'arrests_per_10k_region', 'vibe_index', 'qol_index', 'active_listings', 'food_basket_hkd'];
  const city = profiles.map(p => Object.fromEntries(P.map(k => [k, p[k] ?? null])));

  const medOf = d => { const o = {}; for (const t of new Set(listings.filter(l => l.district === d).map(l => l.listing_type))) o[t] = median(listings.filter(l => l.district === d && l.listing_type === t && l.hkd_per_sqft > 0 && l.hkd_per_sqft < 500).map(l => l.hkd_per_sqft)); return o; };
  const stats = d => { const v = matching.filter(l => l.district === d).map(l => l.rent_hkd).sort((a, b) => a - b); return { n: v.length, cheapest: v[0] ?? null, median: v.length ? median(v) : null, inBudget: inp.rentBudget ? v.filter(r => r <= inp.rentBudget).length : null }; };
  return {
    inputs: inp, warnings: result.warnings, ladderStep: result.ladderStep, eligibleTotal: result.eligibleTotal, weights: result.weights,
    areas: result.areas.map(a => ({ rank: a.rank, district: a.district, score: a.score, components: a.components, commuteSchool: a.commuteSchool, commuteWork: a.commuteWork,
      typicalRent: a.typicalRent, typicalSrc: a.typicalSrc, estGroceries: a.estGroceries, aqhi: a.aqhi, why: a.why, eligible: a.eligible, stats: stats(a.district), listings: a.listings.map(l => keep(l, medOf(a.district))) })),
    ranking: result.ranking, city,
    destinations: { school: dest.school && { label: dest.school.label }, work: dest.work && { label: dest.work.label } },
    trends, evidence: { stability, price: { rows: price, restMedian: median(rest), restN: rest.length }, fit },
    dataAsOf: data.loadedAt, listingsTotal: listings.length,
  };
}

export { computeCommute };
