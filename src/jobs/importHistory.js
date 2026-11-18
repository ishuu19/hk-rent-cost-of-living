// One-off: seed the SQLite store from the Listings_History tab (5,305 rows copied from the old sheet), keeping first_seen dates.
// Usage: npm run import-history   (TABLE_SOURCE=local to read data/raw_sheets/Listings_History.csv instead of the sheet)
import { readTable } from '../sheets/client.js';
import { openDb, upsertListings, allActive, saveDerived } from '../core/db.js';
import { loadReference, historyRowToRaw, normalizeAll, postProcess } from './pipeline.js';

const source = process.env.TABLE_SOURCE || 'sheet';
const { gaz } = await loadReference(source);
const hist = await readTable('Listings_History', { source });
const now = new Date();
const rows = normalizeAll(hist.map(historyRowToRaw), gaz, now);
const db = openDb();
const s = upsertListings(db, rows);
const active = allActive(db);
const { stats } = postProcess(active, now);
saveDerived(db, active);
console.log(`imported ${rows.length} rows (inserted ${s.inserted}, updated ${s.updated})`, stats);
