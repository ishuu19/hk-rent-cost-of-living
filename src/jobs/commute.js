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
const changesText = n => (n ? `${n} change${n > 1 ? 's' : ''}` : 'direct');

// A time-formatted cell can come back as a day fraction (0.75 = 18:00); text like "8:30" is kept.
export function asHHMM(v, fallback) {
  if (typeof v === 'number' && v >= 0 && v < 1) { const m = Math.round(v * 1440); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }
  const m = String(v ?? '').match(/(\d{1,2}):(\d{2})/); // "8:30", "08:30:00", or the relay's "1899-12-30 08:30"
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : fallback;
}
const hkt = iso => new Date(new Date(iso).getTime() + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');

export async function runCommute({ now = new Date(), fetchImpl = fetch, key = process.env.GOOGLE_MAPS_API_KEY } = {}) {
  const grid = await readRange(at(LAYOUT.inputs));
  const cell = a1 => grid[Number(a1.slice(1)) - 7]?.[0];
  const areaNames = (await readRange(at(LAYOUT.areas))).map(r => String(r?.[0] ?? '').trim()).filter(Boolean).slice(0, 3);
  const school = resolvePlace(cell('B7')), work = resolvePlace(cell('B8'));
  const missing = [!work && 'Working place (B8)', !school && 'University / School (B7)', !areaNames.length && 'the 3 area names (B24:B26)'].filter(Boolean);
  if (missing.length) {
    const message = `Commute: fill in ${missing.join(', ')} first.`;
    await writeRange(at(LAYOUT.statusCell), [[message]]);
    return { ok: false, message };
  }
  if (!key) throw new Error('GOOGLE_MAPS_API_KEY is not set in Vercel.');
  const workDep = nextDeparture(asHHMM(cell('B18'), '18:00'), now);
  const schoolDep = nextDeparture(asHHMM(cell('B19'), '17:00'), now);
  const mode = String(cell('B17') ?? '').trim();
  const modes = modesFor(mode);
  const homes = areaNames.map(resolvePlace);

  let requests = 0;
  const failures = [];
  async function trip(name, from, to, departureTime, alternatives) {
    const label = `${from.label} > ${to.label}`;
    try {
      requests++;
      const routes = (await transitRoutes({ key, from, to, modes, departureTime, alternatives, fetchImpl }))
        .map(summariseRoute).sort((x, y) => x.minutes - y.minutes).slice(0, alternatives ? LAYOUT.topN : 1);
      return routes.length ? routes.map(r => [`${label}: ${r.text}. Leaves ${r.departs}, arrives ${r.arrives}, ${changesText(r.changes)}.`, '', '', '', r.minutes]) : [[`${label}: no transit route found`, '', '', '', '']];
    } catch (e) {
      failures.push(`${name}: ${e.message}`);
      return [[`${label}: Error: ${e.message}`, '', '', '', '']];
    }
  }
  const put = (first, rows) => { while (rows.length < LAYOUT.topN) rows.push(blank()); return writeRange(at(`B${first}:F${first + LAYOUT.topN - 1}`), rows); };

  // WORK to HOME and SCHOOL to HOME: one best route per area (row 1, 2, 3 = area 1, 2, 3). WORK to SCHOOL does not depend on the area: 3 best routes.
  const w2h = [], s2h = [];
  for (let i = 0; i < homes.length; i++) {
    w2h.push((await trip(`WORK to HOME (${areaNames[i]})`, work, homes[i], workDep, false))[0]);
    s2h.push((await trip(`SCHOOL to HOME (${areaNames[i]})`, school, homes[i], schoolDep, false))[0]);
  }
  const w2s = await trip('WORK to SCHOOL', work, school, workDep, true);
  await put(LAYOUT.workToHome.first, w2h);
  await put(LAYOUT.workToSchool.first, w2s);
  await put(LAYOUT.schoolToHome.first, s2h);

  const status = `Commute last run ${hkt(now.toISOString())} HKT. From work ${hkt(workDep)}, from school ${hkt(schoolDep)} HKT. Mode: ${mode || 'any'}. ${requests} requests.` +
    (failures.length ? ` ${failures.length} failed.` : '');
  await writeRange(at(LAYOUT.statusCell), [[status]]);
  return { ok: !failures.length, message: status, failures, requests };
}
