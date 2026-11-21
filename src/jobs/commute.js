// Commute check on the Finder sheet. Inputs: work, school, mode, time to go to work, time to go to school, and the 3 area names
// of the top areas. Output: 9 transit results in the Finder COMMUTE blocks (3 areas x WORK to HOME and SCHOOL to HOME, plus 3 routes WORK to SCHOOL).
import { readRange, writeRange } from '../sheets/client.js';
import { modesFor, nextDeparture, resolvePlace, summariseRoute, transitRoutes } from '../commute/routes.js';

export const TAB = 'Finder';
export const LAYOUT = {
  inputs: 'B7:B19',        // B7 school, B8 work, B17 mode, B18 time to go to work, B19 time to go to school
  areas: 'B24:B26',        // names of the 3 top areas
  statusCell: 'C18',
  workToHome:   { first: 53 },  // 3 result rows each. A = rank, B:E (merged) = trip and route text, F = Time Needed (min)
  workToSchool: { first: 58 },
  schoolToHome: { first: 63 },
  headers: [52, 57, 62],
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
const toRow = t => (t.error ? [`${t.label}: Error: ${t.error}`, '', '', '', ''] : t.none ? [`${t.label}: no transit route found`, '', '', '', '']
  : [`${t.label}: ${t.text}. Leaves ${t.departs}, arrives ${t.arrives}, ${changesText(t.changes)}.`, '', '', '', t.minutes]);

export async function runCommute({ now = new Date(), fetchImpl = fetch, key = process.env.GOOGLE_MAPS_API_KEY } = {}) {
  const grid = await readRange(at(LAYOUT.inputs));
  const cell = a1 => grid[Number(a1.slice(1)) - 7]?.[0];
  const areaNames = (await readRange(at(LAYOUT.areas))).map(r => String(r?.[0] ?? '').trim()).filter(Boolean).slice(0, 3);
  const school = resolvePlace(cell('B7')), work = resolvePlace(cell('B8'));
  const missing = [!work && 'Working place (B8)', !school && 'University / School (B7)', !areaNames.length && 'the 3 area names (B24:B26)'].filter(Boolean);
  if (missing.length) {
    const message = `Commute: fill in ${missing.join(', ')} first.`;
    // Nothing to show without the inputs: empty all 9 result rows so no stale routes stay on the sheet.
    for (const first of [LAYOUT.workToHome.first, LAYOUT.workToSchool.first, LAYOUT.schoolToHome.first]) await writeRange(at(`B${first}:F${first + LAYOUT.topN - 1}`), Array.from({ length: LAYOUT.topN }, blank));
    await writeRange(at(LAYOUT.statusCell), [[message]]);
    return { ok: false, message };
  }
  const c = await computeCommute({ work: cell('B8'), school: cell('B7'), areas: areaNames, mode: String(cell('B17') ?? '').trim(), workTime: cell('B18'), schoolTime: cell('B19'), now, fetchImpl, key });
  const put = (first, trips) => { const rows = trips.map(toRow); while (rows.length < LAYOUT.topN) rows.push(blank()); return writeRange(at(`B${first}:F${first + LAYOUT.topN - 1}`), rows); };
  await put(LAYOUT.workToHome.first, c.w2h);
  await put(LAYOUT.workToSchool.first, c.w2s);
  await put(LAYOUT.schoolToHome.first, c.s2h);
  const status = `Commute last run ${hkt(now.toISOString())} HKT. From work ${hkt(c.workDep)}, from school ${hkt(c.schoolDep)} HKT. Mode: ${c.mode || 'any'}. ${c.requests} requests.` +
    (c.failures.length ? ` ${c.failures.length} failed.` : '');
  await writeRange(at(LAYOUT.statusCell), [[status]]);
  return { ok: !c.failures.length, message: status, failures: c.failures, requests: c.requests };
}
