// Re-score the Finder. Modes:
//   npm run rescore          -> score now from current inputs
//   npm run rescore:poll     -> only if the Run checkbox (B19) is ticked; meant for cron every minute
import { pathToFileURL } from 'node:url';
import { readRange, writeRange, appendRows, readTable } from '../sheets/client.js';
import { FINDER, inputsFromGrid, renderAreas, renderListings } from '../sheets/finder.js';
import { parseInputs, recommend, setUniverse } from '../score/score.js';
import { resolveDestination } from '../reference/commute.js';
import { loadReference } from './pipeline.js';
import { pickRepresentatives } from '../clean/dedupe.js';
import { toHKTString } from '../clean/parse.js';
import crypto from 'node:crypto';

export async function rescoreFinder({ force = false, now = new Date(), cache = null } = {}) {
  const grid = await readRange(`'${FINDER.tab}'!A5:B19`);
  const runTicked = grid[14]?.[1] === true || String(grid[14]?.[1]).toUpperCase() === 'TRUE';
  if (!force && !runTicked) return { skipped: true };
  await writeRange(`'${FINDER.tab}'!${FINDER.statusCell}`, [['Calculating…']]);

  let gaz, profiles, listings;
  if (cache) ({ gaz, profiles, listings } = cache);
  else {
    ({ gaz } = await loadReference('sheet'));
    profiles = (await readTable('District_Profile')).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === '' ? null : v])));
    const { openDb, allActive } = await import('../core/db.js'); // local (SQLite) path only
    listings = pickRepresentatives(allActive(openDb()));
  }
  setUniverse(listings);
  const inp = parseInputs(inputsFromGrid(grid));
  const dest = {
    school: await resolveDestination({ choice: inp.school, custom: inp.schoolCustom }, gaz),
    work: await resolveDestination({ choice: inp.work, custom: inp.workCustom }, gaz),
  };
  const result = recommend(inp, { listings, profiles, gaz, dest, now });

  const stamp = toHKTString(new Date());
  await writeRange(`'${FINDER.tab}'!A${FINDER.areasFirstRow}`, renderAreas(result));
  await writeRange(`'${FINDER.tab}'!A${FINDER.listingsFirstRow}`, renderListings(result));
  await writeRange(`'${FINDER.tab}'!${FINDER.refreshedCell}`, [[`Last calculated: ${stamp} HKT  |  ${result.eligibleTotal} matching listings  |  fallback step ${result.ladderStep}`]]);
  await writeRange(`'${FINDER.tab}'!${FINDER.warningsCell}`, [[result.warnings.length ? `Notes: ${result.warnings.join(' ')}` : '']]);
  if (runTicked) await writeRange(`'${FINDER.tab}'!${FINDER.runCell}`, [[false]]); // untick only when the box was used
  await writeRange(`'${FINDER.tab}'!${FINDER.statusCell}`, [[`Done ${stamp.slice(11)}`]]);
  const h = crypto.createHash('sha256').update(JSON.stringify({ ...inp, name: '' })).digest('hex').slice(0, 12);
  await appendRows('Scores_Log', [[stamp, h, result.ladderStep, result.areas.map(a => a.district).join(', '), result.areas.flatMap(a => a.listings.map(l => l.uid)).join(' ')]]);
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const poll = process.argv.includes('--poll');
  const r = await rescoreFinder({ force: !poll });
  console.log(r.skipped ? 'Run box not ticked; nothing to do.' : `Scored: ${r.areas.map(a => a.district).join(', ')}`);
}
