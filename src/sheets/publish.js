import { pickRepresentatives } from '../clean/dedupe.js';
// Write the derived Backend tabs. Column orders here = the tab layouts documented in README §8.
import { writeTable, toGrid } from './client.js';
import { CROSSWALK, SCHOOLS, WORK_HUBS } from '../reference/static.js';
import { buildMatrix } from '../reference/commute.js';

export const LISTING_COLS = ['uid', 'canonical_id', 'source', 'listing_type', 'title', 'district', 'neighbourhood', 'rent_hkd',
  'area_sqft_est', 'area_saleable_sqft', 'area_gross_sqft', 'bedrooms', 'bedrooms_source', 'hkd_per_sqft', 'posted_at',
  'first_seen_at', 'last_seen_at', 'is_new_24h', 'quality_flags', 'url'];

export const PROFILE_COLS = ['district', 'rvd_region', 'food_region', 'police_region', 'active_listings', 'new_24h',
  'psf_live_lt400', 'n_live_lt400', 'psf_live_400_699', 'n_live_400_699', 'psf_live_700_999', 'n_live_700_999', 'psf_live_ge1000', 'n_live_ge1000',
  'psf_rvd_A', 'psf_rvd_B', 'psf_rvd_C', 'psf_rvd_D', 'psf_rvd_E', 'rvd_month', 'room_median_rent',
  'aqhi_12m', 'density_per_km2', 'population_000', 'land_km2', 'facilities_total', 'facilities_per_10k', 'fac_per_km2',
  'food_basket_hkd', 'median_hh_income', 'avg_hh_size', 'rent_to_income_pct', 'rent_to_income_period',
  'arrests_per_10k_region', 'degree_share_pct', 'vibe_index', 'qol_index'];

export async function publishBackend({ rows, profiles, gaz, runLog }) {
  const active = rows.filter(r => r.is_active !== 0);
  // One row per real flat: duplicates (same flat on several sites, or reposted on one site) are folded into the
  // most complete copy; the others are listed in also_listed_at.
  const groups = new Map();
  for (const r of active) { const k = r.canonical_id || r.uid; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const unique = pickRepresentatives(active).map(rep => {
    const others = (groups.get(rep.canonical_id || rep.uid) || []).filter(o => o.uid !== rep.uid);
    return { ...rep, duplicates_removed: others.length, also_listed_at: others.map(o => o.url || o.uid).join(' ') };
  });
  await writeTable('Listings_Clean', toGrid(unique, [...LISTING_COLS, 'duplicates_removed', 'also_listed_at']));
  await writeTable('Listings_New24h', toGrid(unique.filter(r => r.is_new_24h), [...LISTING_COLS, 'duplicates_removed', 'also_listed_at']));
  await writeTable('District_Profile', toGrid(profiles, PROFILE_COLS));
  if (runLog) await writeTable('Run_Log', runLog);
  return { listings: unique.length, duplicatesRemoved: active.length - unique.length };
}

/** Static reference tabs: only need writing once (or when edited in code). */
export async function publishStatic(gaz) {
  await writeTable('Crosswalk', toGrid(CROSSWALK, ['district', 'rvd_region', 'food_region', 'police_region', 'dc_code']));
  await writeTable('Schools', toGrid(SCHOOLS, ['short', 'name', 'area', 'lat', 'lon']));
  await writeTable('Work_Hubs', toGrid(WORK_HUBS, ['name', 'lat', 'lon']));
  await writeTable('Commute_Matrix', toGrid(buildMatrix(gaz), ['neighbourhood', 'district', 'destination', 'kind', 'minutes', 'method']));
  const lists = [['schools', 'workplaces', 'vibe', 'quality_of_life', 'commute_priority']];
  // hubs first, then neighbourhoods de-duplicated case/punctuation-insensitively and sorted
  const seen = new Set(WORK_HUBS.map(w => w.name.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const hoods = [];
  for (const h of gaz.hoods) {
    const name = h.name.replace(/\s*\|\s*/g, ' / ').trim();
    const k = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!seen.has(k)) { seen.add(k); hoods.push(name); }
  }
  const work = [...WORK_HUBS.map(w => w.name), ...hoods.sort((a, b) => a.localeCompare(b))];
  const n = Math.max(SCHOOLS.length, work.length);
  for (let i = 0; i < n; i++) lists.push([SCHOOLS[i]?.short ?? '', work[i] ?? '', ['Quiet', 'Balanced', 'Busy'][i] ?? '', ['Low', 'Balanced', 'High'][i] ?? '', ['School', 'Work', 'Both'][i] ?? '']);
  await writeTable('Lists', lists);
}
