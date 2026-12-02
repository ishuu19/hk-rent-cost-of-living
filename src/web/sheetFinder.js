// The website shows the Google Sheet's own Finder results, so the site and the sheet can never disagree.
// Inputs are written into Finder!B4:B18; the sheet recalculates; the results are read back from Finder.
import { readRange, writeRange } from '../sheets/client.js';
import { runCommute } from '../jobs/commute.js';

export const INPUT_ROWS = ['name', 'income', 'school', 'work', 'vibe', 'qol', 'rentBudget', 'groceryBudget', 'household', 'minBeds', 'minSize', 'priority', 'mode', 'workTime', 'schoolTime'];   // Finder B4..B18
const num = v => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : ''; };
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const clock = v => { const m = String(v ?? '').match(/^(\d{1,2}):(\d{2})/); return m ? (Math.min(23, +m[1]) * 60 + Math.min(59, +m[2])) / 1440 : ''; };   // sheet times are day fractions
const text = (v, n = 60) => String(v ?? '').replace(/[=+@\t\r\n]/g, ' ').trim().slice(0, n);       // a leading = would become a formula

/** Clean web inputs into the 15 values for Finder B4:B18. */
export function toSheetInputs(b) {
  return [
    text(b.name, 40), num(b.income), text(b.school), text(b.work),
    oneOf(b.vibe, ['Quiet', 'Balanced', 'Busy'], 'Balanced'), oneOf(b.qol, ['Low', 'Balanced', 'High'], 'Balanced'),
    num(b.rentBudget), num(b.groceryBudget), Math.max(1, Math.min(10, num(b.household) || 1)), Math.min(6, num(b.minBeds) || 0), num(b.minSize) || 0,
    oneOf(b.priority, ['School', 'Work', 'Both'], 'Both'), oneOf(b.mode, ['Both (fastest)', 'MTR', 'Bus/LRT'], 'Both (fastest)'),
    clock(b.workTime) || 0.354167, clock(b.schoolTime) || 0.333333,
  ].map(v => [v]);
}

const s = v => (v == null ? '' : v);
const n = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));

/** Read everything the sheet's Finder shows. */
export async function readFinder() {
  const grid = await readRange('Finder!A4:AF59');                       // one read for everything: the relay is slow per call
  const at = (row, col = 0) => grid[row - 4]?.[col];                     // row numbers are the sheet's own
  const slice = (r1, r2, c2) => { const o = []; for (let r = r1; r <= r2; r++) o.push((grid[r - 4] || []).slice(0, c2).concat(Array(c2).fill('')).slice(0, c2)); return o; };
  const inp = Object.fromEntries(INPUT_ROWS.map((k, i) => [k, s(at(4 + i, 1))]));
  const labels = Object.fromEntries(INPUT_ROWS.map((k, i) => [k, s(at(4 + i, 0))]));
  const commute = slice(51, 59, 7).map(r => r.map(s));
  const live = (hdr, i) => { const t = String(s(commute[hdr + i]?.[1])); return t && !/waiting for live routes/i.test(t) ? t : ''; };     // commute rows: work 52-54, school 57-59
  // Columns S..AE of the same rows carry the sheet's detail for each area (scores, income, rent change, ...).
  const areas = slice(24, 26, 31).filter(r => s(r[1]) !== '').map((r, i) => ({
    rank: n(r[0]), label: s(r[1]), district: s(r[16]), score: n(r[2]), commuteSchool: n(r[3]), commuteWork: n(r[4]), rentText: s(r[5]), groceries: s(r[6]), aqhi: n(r[7]),
    matching: n(r[8]), why: s(r[9]), stable: s(r[10]), routeSchool: s(r[11]), routeWork: s(r[12]), liveSchool: live(6, i), liveWork: live(1, i),
    scores: { vibe: n(r[18]), qol: n(r[19]), rent: n(r[20]), groceries: n(r[21]), commute: n(r[22]) },
    costIncome: n(r[23]), budget: s(r[24]), rentBasis: s(r[25]), medianIncome: n(r[26]), rentToIncome: n(r[27]), renting: n(r[28]), listingsPer1000: n(r[29]), rentChange: n(r[30]),
  }));
  const listings = slice(31, 39, 14).filter(r => s(r[0]) !== '').map(r => ({
    area: s(r[0]), pick: s(r[1]), district: s(r[2]), title: s(r[3]), hood: s(r[4]), type: s(r[5]), rent: s(r[6]), sqft: n(r[7]), beds: n(r[8]), posted: s(r[9]), psf: n(r[10]), cheaper: n(r[11]), score: n(r[12]), url: s(r[13]),
    none: !s(r[3]) && /no more|no matching/i.test(s(r[2])),
  }));
  // The sheet's own tables, cell for cell, for the website's "Tables" view.
  const block = (title, hdrRow, r1, r2, cols) => ({ title: s(title), header: slice(hdrRow, hdrRow, cols)[0].map(s), rows: slice(r1, r2, cols).map(r => r.map(s)).filter(r => r.some(x => x !== '')) });
  const tables = {
    top: block(at(22, 0), 23, 24, 26, 13),
    listings: block(at(29, 0), 30, 31, 39, 14),
    removed: { ...block(`${s(at(42, 0))}${s(at(42, 2)) ? ' – ' + s(at(42, 2)) : ''}`, 43, 44, 48, 6) },
    commute: { title: s(at(50, 0)), header: [], rows: slice(51, 59, 6).map(r => r.map(s)).filter(r => r.some(x => x !== '')) },
  };
  return { tables, inputs: inp, labels, removedCount: s(at(42, 2)), status: s(at(17, 2)), areas, listings, commute, removed: slice(42, 48, 6).map(r => r.map(s)).filter(r => r.some(Boolean)), readAt: new Date().toISOString() };
}

export async function runFinder(body) {
  await writeRange('Finder!B4:B18', toSheetInputs(body));
  await new Promise(r => setTimeout(r, 1500));     // let the sheet recalculate
  return readFinder();
}

let lastCommute = 0;
/** Fill Live_Routes with real Google Maps routes for the 3 recommended areas, then return the sheet's refreshed Finder. */
export async function refreshCommute({ force = false } = {}) {
  if (!process.env.GOOGLE_MAPS_API_KEY) return { ...(await readFinder()), commuteNote: 'GOOGLE_MAPS_API_KEY is not set' };
  if (!force && Date.now() - lastCommute < 60e3) return readFinder();            // one run a minute at most
  lastCommute = Date.now();
  let note = '';
  try { const r = await runCommute(); note = r.ok ? '' : String(r.message || 'some routes failed').slice(0, 160); } catch (e) { note = String(e.message || e).slice(0, 160); }
  await new Promise(r => setTimeout(r, 1500));
  return { ...(await readFinder()), commuteNote: note };
}
