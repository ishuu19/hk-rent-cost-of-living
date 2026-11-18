// Shared pipeline pieces used by daily / demo / rescore jobs.
import { readTable } from '../sheets/client.js';
import { Gazetteer } from '../clean/district.js';
import { normalize } from '../clean/normalize.js';
import { parsePosted } from '../clean/parse.js';
import { assignCanonical, flagPsfOutliers, pickRepresentatives } from '../clean/dedupe.js';
import { markNew } from '../clean/freshness.js';
import { buildProfiles } from '../reference/profile.js';

export async function loadReference(source) {
  const [hoods, rvd, aqhi, income, density, lcsd, food, foodRegion, crime, edu, rti] = await Promise.all([
    'Map_Neighbourhood', 'RVD_Avg_Rent_m2', 'AQHI_By_District', 'Income_District', 'Population_Density', 'LCSD_Facilities',
    'Food_Basket_By_District', 'Food_Basket_By_Region', 'Crime_By_Police_Region', 'Education_Index_By_District', 'Rent_To_Income_By_District',
  ].map(t => readTable(t, { source })));
  return { gaz: new Gazetteer(hoods), tables: { rvd, aqhi, income, density, lcsd, food, foodRegion, crime, edu, rti } };
}

/** Listings_History row (old sheet format) -> raw card for normalize(). Keeps original ids. */
export function historyRowToRaw(r) {
  const fs = parsePosted(r.first_seen);
  return {
    uid: String(r.id || '').replace(/^HSR-/, 'HSE-').replace(/^SPR-/, 'SP-'), source: r.source, section: /room/i.test(r.source) ? 'room' : '', url: r.url || null, title: r.title,
    rent: r.rent_hkd, saleable: r.saleable_sqft, bedrooms: r.bedrooms, district: r.district, neighbourhood: r.neighbourhood,
    posted: r.posted, firstSeen: fs.at, lastSeen: fs.at, scrapedAt: fs.at ? new Date(fs.at.replace(' ', 'T') + ':00+08:00') : undefined,
  };
}

/** Clean + dedupe + freshness over the active set. Returns representative rows (one per canonical listing). */
export function postProcess(rows, now, established = null) {
  for (const r of rows) r.canonical_id = r.uid;
  const psf = flagPsfOutliers(rows);
  const merged = assignCanonical(rows);
  const nNew = markNew(rows, now, established);
  const reps = pickRepresentatives(rows);
  return { rows, reps, stats: { psfOutliers: psf, merged, new24h: nNew } };
}

export function normalizeAll(raws, gaz, now) {
  const out = [];
  for (const r of raws) out.push(...normalize(r, gaz, now));
  return out;
}

export { buildProfiles };
