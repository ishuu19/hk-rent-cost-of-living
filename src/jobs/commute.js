// Commute check for the "Commute_Test" tab: work, home and school in, the 3 best transit routes for each trip out.
import { readRange, writeRange } from '../sheets/client.js';
import { modesFor, nextDeparture, resolvePlace, summariseRoute, transitRoutes } from '../commute/routes.js';

export const COMMUTE_TAB = 'Commute_Test';
export const LAYOUT = {
  statusCell: 'B3',
  inputsRange: 'B6:B10', // work, home, school, departure time, commute mode
  blocks: [ // first = first of the 3 result rows; results go in columns B to G
    { title: 'WORK to HOME', first: 15, from: 0, to: 1 },
    { title: 'WORK to SCHOOL', first: 20, from: 0, to: 2 },
    { title: 'SCHOOL to HOME', first: 25, from: 2, to: 1 },
  ],
  topN: 3,
};
const at = a1 => `'${COMMUTE_TAB}'!${a1}`;
const blank = () => ['', '', '', '', '', ''];

// A time-formatted cell comes back from the Sheets API as a day fraction (0.75 = 18:00).
function asHHMM(v) {
  if (typeof v === 'number' && v >= 0 && v < 1) { const m = Math.round(v * 1440); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }
  return String(v ?? '').trim() || '18:00';
}

export async function runCommute({ now = new Date(), fetchImpl = fetch, key = process.env.GOOGLE_MAPS_API_KEY } = {}) {
  const grid = await readRange(at(LAYOUT.inputsRange));
  const cell = i => grid[i]?.[0];
  const places = [cell(0), cell(1), cell(2)].map(resolvePlace);
  const missing = ['Work', 'Home', 'School'].filter((_, i) => !places[i]);
  if (missing.length) {
    const message = `Fill in ${missing.join(', ')} first.`;
    await writeRange(at(LAYOUT.statusCell), [[message]]);
    return { ok: false, message };
  }
  if (!key) throw new Error('GOOGLE_MAPS_API_KEY is not set in Vercel.');
  const departureTime = nextDeparture(asHHMM(cell(3)), now);
  const mode = String(cell(4) ?? '').trim();
  const modes = modesFor(mode);

  let requests = 0;
  const failures = [];
  for (const b of LAYOUT.blocks) {
    const from = places[b.from], to = places[b.to], label = `${from.label} > ${to.label}`;
    let rows;
    try {
      requests++;
      const routes = (await transitRoutes({ key, from, to, modes, departureTime, alternatives: true, fetchImpl }))
        .map(summariseRoute).sort((x, y) => x.minutes - y.minutes).slice(0, LAYOUT.topN);
      rows = routes.map(r => [label, r.departs, r.arrives, r.changes, r.minutes, r.text]);
      if (!rows.length) rows = [[label, '', '', '', '', 'No transit route found']];
    } catch (e) {
      failures.push(`${b.title}: ${e.message}`);
      rows = [[label, '', '', '', '', `Error: ${e.message}`]];
    }
    while (rows.length < LAYOUT.topN) rows.push(blank());
    await writeRange(at(`B${b.first}:G${b.first + LAYOUT.topN - 1}`), rows);
  }
  const dep = new Date(new Date(departureTime).getTime() + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
  const ran = new Date(now.getTime() + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
  const status = `Last run ${ran} HKT. Departure ${dep} HKT. Mode: ${mode || 'any'}. ${requests} Routes API requests.` +
    (failures.length ? ` ${failures.length} failed.` : '');
  await writeRange(at(LAYOUT.statusCell), [[status]]);
  return { ok: !failures.length, message: status, failures, requests };
}
