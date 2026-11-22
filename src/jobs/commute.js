// Commute check on the Finder sheet. Inputs: work, school, mode, time to go to work, time to go to school, and the 3 area names
// of the top areas. Output: 9 transit results in the Finder COMMUTE blocks (3 areas x WORK to HOME and SCHOOL to HOME, plus 3 routes WORK to SCHOOL).
import { readRange, writeRange } from '../sheets/client.js';
import { modesFor, nextDeparture, resolvePlace, summariseRoute, transitRoutes } from '../commute/routes.js';

export const TAB = 'Finder';
export const OUT_TAB = 'Live_Routes';
// Current Finder layout (the Excel): B6 school, B7 work, B16 commute mode, B17 time to go to work, B18 time to go to school.
// The 3 recommended areas are in P24:Q26 (neighbourhood, district). Results go to the Live_Routes tab, columns A:G and M:N;
// column H of that tab is a sheet formula (area|district|school|work key) and is never written here.
export const LAYOUT = {
  inputs: 'B6:B18',
  areas: 'P24:Q26',
  settings: 'B20:B23',            // school lat, school lon, work lat, work lon (from the Finder pick lists)
  hoods: "'Map_Neighbourhood'!B2:E1500", // B neighbourhood, C district, D latitude, E longitude
  offsets: [-15, 15, 0],          // minutes around the typed time; each is one sample, the sheet averages them. 0 is last: its route text is shown.
  firstRow: 2,
  clearRows: 40,                  // rows cleared on every run so old samples never stay
  statusRange: `'${OUT_TAB}'!P2`,
  workToHome:   { first: 53 },    // kept for computeCommute/website callers
  workToSchool: { first: 58 },
  schoolToHome: { first: 63 },
  topN: 3,
};
const at = a1 => `'${TAB}'!${a1}`;
const blank = () => ['', '', '', '', ''];

// A time-formatted cell can come back as a day fraction (0.75 = 18:00); text like "8:30" is kept.
export function asHHMM(v, fallback) {
  if (typeof v === 'number' && v >= 0 && v < 1) { const m = Math.round(v * 1440); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }
  const m = String(v ?? '').match(/(\d{1,2}):(\d{2})/); // "8:30", "08:30:00", or the relay's "1899-12-30 08:30"
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : fallback;
}
const hkt = iso => new Date(new Date(iso).getTime() + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');

/**
 * The trips, as data (used by the sheet writer below and by the website). Per area: WORK to HOME and SCHOOL to HOME (best route);
 * plus the 3 fastest WORK to SCHOOL routes. Each trip is { label, departs, arrives, changes, minutes, text } or { label, error } or { label, none: true }.
 */
export async function computeCommute({ work, school, areas, mode = '', workTime, schoolTime, now = new Date(), fetchImpl = fetch, key = process.env.GOOGLE_MAPS_API_KEY }) {
  if (!key) throw new Error('GOOGLE_MAPS_API_KEY is not set in Vercel.');
  const workP = resolvePlace(work), schoolP = resolvePlace(school), homes = areas.map(resolvePlace);
  const workDep = nextDeparture(asHHMM(workTime, '18:00'), now), schoolDep = nextDeparture(asHHMM(schoolTime, '17:00'), now);
  const modes = modesFor(mode);
  let requests = 0;
  const failures = [];
  async function trip(name, from, to, departureTime, alternatives) {
    const label = `${from.label} > ${to.label}`;
    try {
      requests++;
      const routes = (await transitRoutes({ key, from, to, modes, departureTime, alternatives, fetchImpl }))
        .map(summariseRoute).sort((x, y) => x.minutes - y.minutes).slice(0, alternatives ? LAYOUT.topN : 1);
      return routes.length ? routes.map(r => ({ label, ...r })) : [{ label, none: true }];
    } catch (e) {
      failures.push(`${name}: ${e.message}`);
      return [{ label, error: e.message }];
    }
  }
  const w2h = [], s2h = [];
  for (let i = 0; i < homes.length; i++) {
    w2h.push((await trip(`WORK to HOME (${areas[i]})`, workP, homes[i], workDep, false))[0]);
    s2h.push((await trip(`SCHOOL to HOME (${areas[i]})`, schoolP, homes[i], schoolDep, false))[0]);
  }
  const w2s = await trip('WORK to SCHOOL', workP, schoolP, workDep, true);
  return { w2h, w2s, s2h, workDep, schoolDep, mode, requests, failures };
}

const changesText = n => (n ? `${n} change${n > 1 ? 's' : ''}` : 'direct');
const tripText = (from, to, t) => `${from} > ${to}: ${t.text}${t.text === 'Walking only' ? `. About ${t.minutes} min.` : `. Leaves ${t.departs}, arrives ${t.arrives}, ${changesText(t.changes)}.`}`;
const num = v => { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) ? null : n; };
const shiftTime = (hhmm, off) => { const [h, m] = hhmm.split(':').map(Number); const t = (((h * 60 + m + off) % 1440) + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
const point = (lat, lon) => (num(lat) != null && num(lon) != null ? { label: '', waypoint: latLng(num(lat), num(lon)) } : null);
const latLng = (lat, lon) => ({ location: { latLng: { latitude: lat, longitude: lon } } });
const blankRow = () => ['', '', '', '', '', '', ''];

/**
 * Live commute for the recommended areas, written to the Live_Routes tab (read by Finder D24:E26 and the COMMUTE block).
 * For each of the 3 areas: HOME to SCHOOL and HOME to WORK, 3 departures around the typed times; the sheet shows the average.
 */
export async function runCommute({ now = new Date(), fetchImpl = fetch, key = process.env.GOOGLE_MAPS_API_KEY } = {}) {
  if (!key) throw new Error('GOOGLE_MAPS_API_KEY is not set in Vercel.');
  const grid = await readRange(at(LAYOUT.inputs));
  const cell = row => grid[row - 6]?.[0];
  const schoolName = String(cell(6) ?? '').trim(), workName = String(cell(7) ?? '').trim();
  const areas = (await readRange(at(LAYOUT.areas))).map(r => [String(r?.[0] ?? '').trim(), String(r?.[1] ?? '').trim()]).filter(r => r[0]).slice(0, LAYOUT.topN);
  const clearAll = async message => {
    await writeRange(`'${OUT_TAB}'!A${LAYOUT.firstRow}:G${LAYOUT.firstRow + LAYOUT.clearRows - 1}`, Array.from({ length: LAYOUT.clearRows }, blankRow));
    await writeRange(`'${OUT_TAB}'!M${LAYOUT.firstRow}:N${LAYOUT.firstRow + LAYOUT.clearRows - 1}`, Array.from({ length: LAYOUT.clearRows }, () => ['', '']));
    await writeRange(LAYOUT.statusRange, [[message]]);
  };
  const missing = [!workName && 'Working place (B7)', !schoolName && 'University / School (B6)', !areas.length && 'the 3 areas (P24:Q26)'].filter(Boolean);
  if (missing.length) { const message = `Commute: fill in ${missing.join(', ')} first.`; await clearAll(message); return { ok: false, message }; }

  const st = (await readRange(`'Settings'!${LAYOUT.settings}`)).map(r => r?.[0]);
  const school = point(st[0], st[1]) || resolvePlace(schoolName), work = point(st[2], st[3]) || resolvePlace(workName);
  const hoods = new Map();
  for (const r of await readRange(LAYOUT.hoods)) { const lat = num(r[2]), lon = num(r[3]); if (r[0] && lat && lon) hoods.set(`${String(r[0]).trim()}|${String(r[1]).trim()}`, point(lat, lon)); }

  const workTime = asHHMM(cell(17), '08:30'), schoolTime = asHHMM(cell(18), '08:00'), modes = modesFor(String(cell(16) ?? '').trim());
  const failures = [];
  let requests = 0;
  async function trip(from, to, hhmm, label) {
    try {
      requests++;
      const routes = (await transitRoutes({ key, from, to, modes, departureTime: nextDeparture(hhmm, now), fetchImpl })).map(summariseRoute).sort((x, y) => x.minutes - y.minutes);
      return routes[0] || null;
    } catch (e) { failures.push(`${label}: ${e.message}`); return null; }
  }
  const stamp = hkt(now.toISOString());
  const jobs = [];
  for (const [name, district] of areas) {
    const home = hoods.get(`${name}|${district}`);
    if (!home) { failures.push(`${name}: no coordinates in Map_Neighbourhood`); continue; }
    for (const off of LAYOUT.offsets) jobs.push((async () => {
      const [a, b] = await Promise.all([
        trip(home, school, shiftTime(schoolTime, off), `${name} > ${schoolName}`),
        trip(home, work, shiftTime(workTime, off), `${name} > ${workName}`)]);
      if (!a && !b) return null;
      return { a: [name, district, schoolName, workName, a ? a.minutes : '', b ? b.minutes : '', stamp], t: [a ? tripText(name, schoolName, a) : '', b ? tripText(name, workName, b) : ''] };
    })());
  }
  const results = (await Promise.all(jobs)).filter(Boolean);
  const n = Math.max(results.length, LAYOUT.clearRows);
  const pad = (rows, w) => { const out = rows.slice(); while (out.length < n) out.push(Array(w).fill('')); return out; };
  if (results.length) {
    await writeRange(`'${OUT_TAB}'!A${LAYOUT.firstRow}:G${LAYOUT.firstRow + n - 1}`, pad(results.map(r => r.a), 7));
    await writeRange(`'${OUT_TAB}'!M${LAYOUT.firstRow}:N${LAYOUT.firstRow + n - 1}`, pad(results.map(r => r.t), 2));
  }
  const status = `Commute last run ${stamp} HKT. ${results.length} live rows, ${requests} requests, mode ${cell(16) || 'any'}.` + (failures.length ? ` ${failures.length} failed: ${failures[0].slice(0, 160)}` : '');
  await writeRange(LAYOUT.statusRange, [[status]]);
  return { ok: results.length > 0 && !failures.length, message: status, failures, requests };
}
