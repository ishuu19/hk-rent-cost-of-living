// Within-site repost detection, cross-site duplicate grouping, and per-district price-per-sqft outliers.

const within = (a, b, pct) => a != null && b != null && Math.abs(a - b) <= pct * Math.max(a, b);

/**
 * Assign canonical_id across the whole active set. Mutates rows. Returns number of rows merged.
 * Same canonical group when: same district + same normalised estate + area ±5% + rent ±3% + beds equal (or either null).
 * Within the same source the rule is tighter (area ±2%, rent equal) and the row is flagged REPOSTED.
 */
export function assignCanonical(rows) {
  const buckets = new Map();
  for (const r of rows) {
    if (!r.district || !r.estate || r.estate.length < 3) continue;
    const k = `${r.district}|${r.estate}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(r);
  }
  let merged = 0;
  for (const group of buckets.values()) {
    group.sort((a, b) => String(a.first_seen_at).localeCompare(String(b.first_seen_at)));
    for (let i = 0; i < group.length; i++) {
      const a = group[i];
      if (a.canonical_id !== a.uid) continue; // already merged into an earlier one
      for (let j = i + 1; j < group.length; j++) {
        const b = group[j];
        if (b.canonical_id !== b.uid) continue;
        const bedsOk = a.bedrooms == null || b.bedrooms == null || a.bedrooms === b.bedrooms;
        const noArea = a.area_sqft_est == null && b.area_sqft_est == null;
        const same = a.source === b.source
          ? ((within(a.area_sqft_est, b.area_sqft_est, 0.02) || (noArea && a.title === b.title)) && a.rent_hkd === b.rent_hkd && bedsOk)
          : (within(a.area_sqft_est, b.area_sqft_est, 0.05) && within(a.rent_hkd, b.rent_hkd, 0.03) && bedsOk);
        if (same) {
          b.canonical_id = a.canonical_id;
          if (a.source === b.source) addFlag(b, 'REPOSTED'); else addFlag(b, 'CROSS_SITE_DUP');
          merged++;
        }
      }
    }
  }
  return merged;
}

/** Pick one display row per canonical_id: most complete, then freshest. */
export function pickRepresentatives(rows) {
  const best = new Map();
  const completeness = r => ['area_sqft_est', 'bedrooms', 'posted_at', 'neighbourhood', 'url'].filter(k => r[k] != null).length
    - (r.quality_flags ? r.quality_flags.split('|').filter(Boolean).length * 0.1 : 0);
  for (const r of rows) {
    const cur = best.get(r.canonical_id);
    if (!cur || completeness(r) > completeness(cur) ||
      (completeness(r) === completeness(cur) && String(r.posted_at || r.first_seen_at) > String(cur.posted_at || cur.first_seen_at))) best.set(r.canonical_id, r);
  }
  return [...best.values()];
}

/** Flag rows whose HK$/sqft is outside the district's P1–P99 (needs ≥ 30 rows of that type in the district). */
export function flagPsfOutliers(rows) {
  const groups = new Map();
  for (const r of rows) {
    if (!r.district || r.hkd_per_sqft == null) continue;
    const k = `${r.district}|${r.listing_type}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  let n = 0;
  for (const g of groups.values()) {
    if (g.length < 30) continue;
    const v = g.map(r => r.hkd_per_sqft).sort((a, b) => a - b);
    const lo = quantile(v, 0.01), hi = quantile(v, 0.99);
    for (const r of g) if (r.hkd_per_sqft < lo || r.hkd_per_sqft > hi) { addFlag(r, 'OUTLIER_PSF'); n++; }
  }
  return n;
}

export function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
export const median = arr => quantile([...arr].sort((a, b) => a - b), 0.5);

export function addFlag(r, f) {
  const s = new Set((r.quality_flags || '').split('|').filter(Boolean));
  s.add(f);
  r.quality_flags = [...s].join('|');
}
