// Build District_Profile (18 rows) from the government reference tabs + live listings.
import { DISTRICTS } from '../config.js';
import { CROSSWALK } from './static.js';
import { median } from '../clean/dedupe.js';

const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const latestBy = (rows, keyCol, filter) => {
  const f = rows.filter(filter);
  const maxK = f.reduce((m, r) => (String(r[keyCol]) > m ? String(r[keyCol]) : m), '');
  return f.filter(r => String(r[keyCol]) === maxK);
};
const SQM = 10.7639;
const BANDS = [['lt400', 0, 400], ['400_699', 400, 700], ['700_999', 700, 1000], ['ge1000', 1000, 1e9]];
export const RVD_CLASS_BY_SQFT = s => (s < 40 * SQM ? 'A' : s < 70 * SQM ? 'B' : s < 100 * SQM ? 'C' : s < 160 * SQM ? 'D' : 'E');

/** t = { rvd, aqhi, income, density, lcsd, food, foodRegion, crime, edu, rti } (arrays of row objects) */
export function buildProfiles(t, listings) {
  const cw = new Map(CROSSWALK.map(c => [c.district, c]));

  // RVD latest month with values
  const rvdRows = t.rvd.filter(r => num(r['Hong Kong Island - Class A']) != null);
  const rvdLatest = rvdRows[rvdRows.length - 1] || {};
  const rvdMonth = rvdLatest.date;

  // AQHI: mean of last 12 monthly rows
  const aq = t.aqhi.slice(-12);

  // latest year per table
  const incomeRows = latestBy(t.income, 'year', () => true);
  const densRows = latestBy(t.density, 'year', () => true);
  const rtiRows = latestBy(t.rti, 'period', r => DISTRICTS.includes(r.DCDesc));
  const crimeRows = latestBy(t.crime, 'year', () => true);

  // police-region population for arrests per 10k
  const popByDistrict = new Map(densRows.map(r => [r.district, num(r.mid_year_population_000)]));
  const polPop = new Map();
  for (const c of CROSSWALK) polPop.set(c.police_region, (polPop.get(c.police_region) || 0) + (popByDistrict.get(c.district) || 0));

  const out = [];
  for (const d of DISTRICTS) {
    const c = cw.get(d);
    const live = listings.filter(l => l.district === d);
    const flats = live.filter(l => l.listing_type === 'whole_flat' && l.hkd_per_sqft != null);
    const row = { district: d, rvd_region: c.rvd_region, food_region: c.food_region, police_region: c.police_region };

    for (const [k, lo, hi] of BANDS) {
      const v = flats.filter(l => l.area_sqft_est >= lo && l.area_sqft_est < hi).map(l => l.hkd_per_sqft);
      row[`psf_live_${k}`] = v.length >= 15 ? round(median(v), 1) : null;
      row[`n_live_${k}`] = v.length;
    }
    for (const cls of ['A', 'B', 'C', 'D', 'E']) {
      const m2 = num(rvdLatest[`${c.rvd_region} - Class ${cls}`]);
      row[`psf_rvd_${cls}`] = m2 != null ? round(m2 / SQM, 1) : null;
    }
    row.rvd_month = rvdMonth;
    const rooms = live.filter(l => ['room', 'coliving', 'student'].includes(l.listing_type)).map(l => l.rent_hkd).filter(Boolean);
    row.room_median_rent = rooms.length >= 5 ? Math.round(median(rooms)) : null;
    row.active_listings = live.length;
    row.new_24h = live.filter(l => l.is_new_24h).length;

    const aqv = aq.map(r => num(r[d])).filter(v => v != null);
    row.aqhi_12m = aqv.length ? round(aqv.reduce((a, b) => a + b, 0) / aqv.length, 2) : null;
    const dens = densRows.find(r => r.district === d);
    row.density_per_km2 = dens ? num(dens.population_density_per_km2) : null;
    row.population_000 = dens ? num(dens.mid_year_population_000) : null;
    row.land_km2 = dens ? num(dens.land_area_km2) : null;
    const l = t.lcsd.find(r => r.district === d);
    row.facilities_total = l ? num(l.total_facilities) : null;
    row.facilities_per_10k = l ? num(l.facilities_per_10k_residents) : null;
    const f = t.food.find(r => r.district_en === d);
    const fr = t.foodRegion.find(r => r.region === c.food_region);
    row.food_basket_hkd = f ? num(f.annual_avg_2025) : fr ? num(fr.basket_hkd) : null;
    const inc = incomeRows.find(r => r.district === d);
    row.median_hh_income = inc ? num(inc.median_monthly_household_income_all) : null;
    row.avg_hh_size = inc ? num(inc.average_household_size) : null;
    const rti = rtiRows.find(r => r.DCDesc === d);
    row.rent_to_income_pct = rti ? num(rti.figure) : null;
    row.rent_to_income_period = rti ? rti.period : null;
    const cr = crimeRows.find(r => r.police_region === c.police_region);
    const pp = polPop.get(c.police_region);
    row.arrests_per_10k_region = cr && pp ? round(num(cr.persons_arrested) / (pp * 1000) * 1e4, 1) : null;
    const e = t.edu.find(r => r.district === d);
    row.degree_share_pct = e ? num(e.edu_share_degree_pct) : null;
    out.push(row);
  }

  // composite indices (min-max across districts)
  const mm = key => { const v = out.map(r => r[key]).filter(x => x != null); const lo = Math.min(...v), hi = Math.max(...v); return x => (x == null || hi === lo ? 0.5 : (x - lo) / (hi - lo)); };
  const nDen = mm('density_per_km2');
  for (const r of out) r.fac_per_km2 = r.facilities_total && r.land_km2 ? r.facilities_total / r.land_km2 : null;
  const nFacKm = mm('fac_per_km2'), nAq = mm('aqhi_12m'), nFac = mm('facilities_per_10k'), nCr = mm('arrests_per_10k_region'), nDeg = mm('degree_share_pct');
  for (const r of out) {
    r.vibe_index = round(0.7 * nDen(r.density_per_km2) + 0.3 * nFacKm(r.fac_per_km2), 3);
    r.qol_index = round(0.35 * (1 - nAq(r.aqhi_12m)) + 0.25 * nFac(r.facilities_per_10k) + 0.20 * (1 - nCr(r.arrests_per_10k_region)) + 0.20 * nDeg(r.degree_share_pct), 3);
    r.fac_per_km2 = r.fac_per_km2 != null ? round(r.fac_per_km2, 2) : null;
  }
  return out;
}

const round = (x, d) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);
