// Google Routes API (transit) client for the commute check. Needs GOOGLE_MAPS_API_KEY (Routes API enabled).
import { SCHOOLS, WORK_HUBS } from '../reference/static.js';

export const ROUTES_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const FIELD_MASK = 'routes.duration,routes.legs.steps.travelMode,routes.legs.steps.transitDetails';
const HK_OFFSET_MS = 8 * 3600e3; // Hong Kong has no daylight saving

/** Next Monday to Friday at hh:mm Hong Kong time, at least 10 minutes after `now`. Public holidays are not checked. */
export function nextDeparture(hhmm, now = new Date()) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error('Departure time must look like 18:00.');
  for (let i = 0; i < 9; i++) {
    const hk = new Date(now.getTime() + i * 86400e3 + HK_OFFSET_MS);
    const dow = hk.getUTCDay(); // 0 = Sunday
    const t = Date.UTC(hk.getUTCFullYear(), hk.getUTCMonth(), hk.getUTCDate(), +m[1], +m[2]) - HK_OFFSET_MS;
    if (dow >= 1 && dow <= 5 && t > now.getTime() + 10 * 60e3) return new Date(t).toISOString();
  }
  throw new Error('Could not find a weekday departure time.');
}

/** Finder "Commute mode" -> allowedTravelModes. Google may still add the other kind of leg. */
export function modesFor(mode) {
  if (mode === 'MTR') return ['SUBWAY', 'TRAIN', 'RAIL'];
  if (mode === 'Bus/LRT') return ['BUS', 'LIGHT_RAIL'];
  return null;
}

const latLng = (lat, lon) => ({ location: { latLng: { latitude: lat, longitude: lon } } });

/** School short name / hub name -> exact point. Anything else is sent to Google as an address in Hong Kong. */
export function resolvePlace(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  const low = t.toLowerCase();
  const s = SCHOOLS.find(x => x.short.toLowerCase() === low || x.name.toLowerCase() === low);
  if (s) return { label: s.short, waypoint: latLng(s.lat, s.lon) };
  const w = WORK_HUBS.find(x => x.name.toLowerCase() === low);
  if (w) return { label: w.name, waypoint: latLng(w.lat, w.lon) };
  return { label: t, waypoint: { address: /hong kong|香港/i.test(t) ? t : `${t}, Hong Kong` } };
}

export async function transitRoutes({ key, from, to, modes = null, departureTime, alternatives = false, fetchImpl = fetch }) {
  if (!key) throw new Error('GOOGLE_MAPS_API_KEY is not set.');
  const body = { origin: from.waypoint, destination: to.waypoint, travelMode: 'TRANSIT', departureTime,
    computeAlternativeRoutes: !!alternatives, languageCode: 'en', regionCode: 'HK' };
  if (modes) body.transitPreferences = { allowedTravelModes: modes };
  for (let attempt = 1; ; attempt++) {
    const r = await fetchImpl(ROUTES_URL, { method: 'POST', signal: AbortSignal.timeout(20000), body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELD_MASK } });
    if ((r.status === 429 || r.status >= 500) && attempt < 3) { await new Promise(res => setTimeout(res, 1500 * attempt)); continue; }
    const text = await r.text();
    if (!r.ok) {
      let msg = text.slice(0, 200);
      try { msg = JSON.parse(text).error.message || msg; } catch { /* keep raw */ }
      throw new Error(`Routes API HTTP ${r.status}: ${msg.split(key).join('[key]')}`);
    }
    return JSON.parse(text).routes || [];
  }
}

const VEHICLE = { SUBWAY: 'MTR', METRO_RAIL: 'MTR', BUS: 'Bus', INTERCITY_BUS: 'Bus', TROLLEYBUS: 'Bus', LIGHT_RAIL: 'LRT', TRAM: 'Tram',
  HEAVY_RAIL: 'Rail', RAIL: 'Rail', COMMUTER_TRAIN: 'Rail', HIGH_SPEED_TRAIN: 'Rail', FERRY: 'Ferry' };
const seconds = d => parseInt(String(d), 10) || 0;
export const minutesOf = d => Math.round(seconds(d) / 60);
const clock = iso => (iso ? new Date(new Date(iso).getTime() + HK_OFFSET_MS).toISOString().slice(11, 16) : '');

/** One Google route -> { departs, arrives, changes, minutes, text }. Departs = first vehicle boarded, arrives = last stop reached. */
export function summariseRoute(route) {
  const steps = (route.legs || []).flatMap(l => l.steps || []);
  const transit = steps.filter(s => s.transitDetails);
  const minutes = minutesOf(route.duration);
  if (!transit.length) return { departs: '', arrives: '', changes: 0, minutes, text: 'Walking only' };
  const text = transit.map(s => {
    const t = s.transitDetails, line = t.transitLine || {}, st = t.stopDetails || {};
    const label = `${VEHICLE[line.vehicle?.type] || 'Transit'} ${line.nameShort || line.name || ''}`.trim();
    const a = st.departureStop?.name, b = st.arrivalStop?.name;
    return a && b ? `${label} (${a} > ${b})` : label;
  }).join(' then ');
  return { departs: clock(transit[0].transitDetails.stopDetails?.departureTime), arrives: clock(transit.at(-1).transitDetails.stopDetails?.arrivalTime),
    changes: transit.length - 1, minutes, text };
}
