// One-time setup on your machine: import Listings_History into SQLite, write all Backend tabs, score the Finder.
// Usage: npm run setup-sheet
import { readTable } from '../sheets/client.js';
import { openDb, upsertListings, allActive, saveDerived } from '../core/db.js';
import { loadReference, historyRowToRaw, normalizeAll, postProcess, buildProfiles } from './pipeline.js';
import { publishBackend, publishStatic } from '../sheets/publish.js';
import { rescoreFinder } from './rescore.js';

const now = new Date();
const { gaz, tables } = await loadReference('sheet');
const hist = await readTable('Listings_History');
const db = openDb();
const s = upsertListings(db, normalizeAll(hist.map(historyRowToRaw), gaz, now));
console.log('imported history', s);
const active = allActive(db);
const { reps, stats } = postProcess(active, now);
saveDerived(db, active);
const profiles = buildProfiles(tables, reps);
await publishStatic(gaz);
await publishBackend({ rows: active, profiles, gaz });
const r = await rescoreFinder({ force: true, now, cache: { gaz, profiles, listings: reps } });
console.log('backend written', stats, 'finder:', r.areas.map(a => a.district).join(', '));
