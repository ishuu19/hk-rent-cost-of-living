// Offline demo: runs the whole clean -> profile -> score path on the copied Listings_History snapshot (no network, no Google).
// Usage: node src/jobs/demo.js [--now "2026-11-18 20:00"]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../config.js';
import { readTable } from '../sheets/client.js';
import { loadReference, historyRowToRaw, normalizeAll, postProcess, buildProfiles } from './pipeline.js';
import { parseInputs, recommend, setUniverse } from '../score/score.js';
import { resolveDestination, buildMatrix } from '../reference/commute.js';
import { hktToDate } from '../clean/parse.js';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const now = hktToDate(arg('--now', '2026-11-18 20:00'));

const { gaz, tables } = await loadReference('local');
const hist = await readTable('Listings_History', { source: 'local' });
const rows = normalizeAll(hist.map(historyRowToRaw), gaz, now);
const { reps, stats } = postProcess(rows, now);
const profiles = buildProfiles(tables, reps);
setUniverse(reps);

const inputs = parseInputs({
  name: 'Sample user', income: 12000, school: 'HKBU', work: 'Central (CBD)', vibe: 'Balanced', qol: 'Balanced',
  rentBudget: 3500, groceryBudget: 2500, household: 1, minBeds: 1, minSize: 80, priority: 'Both',
});
const dest = {
  school: await resolveDestination({ choice: inputs.school, custom: inputs.schoolCustom }, gaz, { allowNetwork: false }),
  work: await resolveDestination({ choice: inputs.work, custom: inputs.workCustom }, gaz, { allowNetwork: false }),
};
const result = recommend(inputs, { listings: reps, profiles, gaz, dest, now });

fs.mkdirSync(path.join(ROOT, 'out'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'out', 'listings_clean.json'), JSON.stringify(rows));
fs.writeFileSync(path.join(ROOT, 'out', 'district_profile.json'), JSON.stringify(profiles, null, 1));
fs.writeFileSync(path.join(ROOT, 'out', 'commute_matrix.json'), JSON.stringify(buildMatrix(gaz)));
fs.writeFileSync(path.join(ROOT, 'out', 'result_sample.json'), JSON.stringify(result, null, 1));

const flagCounts = {};
for (const r of rows) for (const f of (r.quality_flags || '').split('|').filter(Boolean)) flagCounts[f] = (flagCounts[f] || 0) + 1;
console.log('rows', rows.length, 'representatives', reps.length, stats);
console.log('flags', flagCounts);
console.log('ladder step', result.ladderStep, 'eligible', result.eligibleTotal, 'warnings', result.warnings);
for (const a of result.areas) {
  console.log(`#${a.rank} ${a.district} score=${a.score} eligible=${a.eligible} school=${a.commuteSchool}m work=${a.commuteWork}m typical=${a.typicalRent}(${a.typicalSrc}) groc=${a.estGroceries} ${JSON.stringify(a.components)} | ${a.why}`);
  for (const l of a.listings) console.log(`    ${l.score} HK$${l.rent_hkd} ${l.area_sqft_est}sqft ${l.bedrooms}bd ${l.listing_type} ${l.neighbourhood} | ${l.title.slice(0, 60)} ${l.overBudget ? '(+' + l.overBudget + ')' : ''}`);
}
