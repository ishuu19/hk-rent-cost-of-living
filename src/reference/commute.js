// Commute minutes. Default = calibrated straight-line ESTIMATE (free). Swap in a routing-API matrix later (README §9).
import { haversineKm } from '../clean/district.js';
import { HK_ISLAND, SCHOOLS, WORK_HUBS } from './static.js';

// Piecewise model: urban MTR speed for the first 5 km, faster trunk lines beyond; harbour crossing penalty.
// TO VERIFY: calibrate against ~50 real door-to-door trips (Google Maps / Citymapper) and adjust these four numbers.
export const COMMUTE_MODEL = { base: 10, perKmNear: 3.0, perKmFar: 1.6, nearKm: 5, harbour: 5, islandsExtra: 10 };

export function estimateMinutes(a, b, m = COMMUTE_MODEL) {
  const km = haversineKm(a, b);
  let min = m.base + m.perKmNear * Math.min(km, m.nearKm) + m.perKmFar * Math.max(km - m.nearKm, 0);
  const aIsl = a.district ? HK_ISLAND.has(a.district) : null, bIsl = b.district ? HK_ISLAND.has(b.district) : null;
  if (aIsl != null && bIsl != null && aIsl !== bIsl) min += m.harbour;
  if ((a.district === 'Islands') !== (b.district === 'Islands')) min += m.islandsExtra;
  return Math.round(min);
}

/**
 * Resolve a destination from Finder input: school short-name / hub name / neighbourhood name / custom address.
 * Custom address: geocode via HK Gov ALS (https://www.als.gov.hk/lookup) when network allows; else fuzzy neighbourhood text.
 */
export async function resolveDestination({ choice, custom }, gaz, { allowNetwork = true } = {}) {
  if (custom && String(custom).trim()) {
    if (allowNetwork) {
      try {
        const g = await alsGeocode(custom);
        if (g) { const n = gaz.nearest(g.lat, g.lon); return { label: custom, lat: g.lat, lon: g.lon, district: n?.district, approx: true, via: 'ALS' }; }
      } catch { /* fall through */ }
    }
    const h = gaz.findHood(custom);
    if (h) return { label: custom, lat: h.lat, lon: h.lon, district: h.district, approx: true, via: 'text-match' };
  }
  if (!choice) return null;
  const c = String(choice).trim();
  const s = SCHOOLS.find(x => x.short.toLowerCase() === c.toLowerCase() || x.name.toLowerCase() === c.toLowerCase());
  if (s) { const n = gaz.nearest(s.lat, s.lon); return { label: s.short, lat: s.lat, lon: s.lon, district: n?.district, via: 'school' }; }
  const w = WORK_HUBS.find(x => x.name.toLowerCase() === c.toLowerCase());
  if (w) { const n = gaz.nearest(w.lat, w.lon); return { label: w.name, lat: w.lat, lon: w.lon, district: n?.district, via: 'hub' }; }
  const h = gaz.findHood(c);
  if (h) return { label: h.name, lat: h.lat, lon: h.lon, district: h.district, via: 'neighbourhood' };
  return null;
}

async function alsGeocode(q) {
  const url = `https://www.als.gov.hk/lookup?q=${encodeURIComponent(q)}&n=1`;
  const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  const j = await r.json();
  const geo = j?.SuggestedAddress?.[0]?.Address?.PremisesAddress?.GeospatialInformation;
  const p = Array.isArray(geo) ? geo[0] : geo;
  return p?.Latitude ? { lat: Number(p.Latitude), lon: Number(p.Longitude) } : null;
}

/** Full matrix neighbourhood x (schools + hubs) for the Backend Commute_Matrix tab. */
export function buildMatrix(gaz) {
  const dests = [
    ...SCHOOLS.map(s => ({ name: s.short, kind: 'school', lat: s.lat, lon: s.lon })),
    ...WORK_HUBS.map(w => ({ name: w.name, kind: 'hub', lat: w.lat, lon: w.lon })),
  ].map(d => ({ ...d, district: gaz.nearest(d.lat, d.lon)?.district }));
  const out = [];
  for (const h of gaz.hoods) {
    if (!Number.isFinite(h.lat)) continue;
    for (const d of dests) out.push({ neighbourhood: h.name, district: h.district, destination: d.name, kind: d.kind, minutes: estimateMinutes(h, d), method: 'estimate' });
  }
  return out;
}
