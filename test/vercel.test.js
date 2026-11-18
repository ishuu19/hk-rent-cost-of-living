// Vercel path: Postgres store (PGlite in-memory) + fake Google Sheet + finalize/rescore jobs. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { PGlite } from '@electric-sql/pglite';
import * as pg from '../src/core/pg.js';
import { useFakeSheets } from '../src/sheets/client.js';

function fakeSheets() {
  const tabs = new Map();
  for (const f of fs.readdirSync('data/raw_sheets')) {
    const rows = parse(fs.readFileSync(path.join('data/raw_sheets', f), 'utf8'), { relax_column_count: true });
    tabs.set(f.replace(/\.csv$/, ''), rows);
  }
  const a1 = ref => { const m = ref.match(/^'?([^'!]+)'?!([A-Z]+)(\d+)/); return { tab: m[1], row: +m[3] - 1, col: [...m[2]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 }; };
  const grid = t => { if (!tabs.has(t)) tabs.set(t, []); return tabs.get(t); };
  const fake = {
    tabs,
    readTable: async t => { const [h = [], ...r] = grid(t); return r.map(x => Object.fromEntries(h.map((k, i) => [k, x?.[i] ?? '']))); },
    readRange: async ref => { const { tab, row, col } = a1(ref); const end = +ref.match(/:([A-Z]+)(\d+)$/)[2] - 1; return grid(tab).slice(row, end + 1).map(r => (r || []).slice(col)); },
    writeTable: async (t, rows) => { tabs.set(t, rows.map(r => [...r])); },
    writeRange: async (ref, values) => { const { tab, row, col } = a1(ref); const g = grid(tab); values.forEach((r, i) => { g[row + i] = g[row + i] || []; r.forEach((v, j) => { g[row + i][col + j] = v; }); }); },
    appendRows: async (t, values) => { grid(t).push(...values); },
  };
  // Finder inputs as on the real sheet (A5:B19)
  const inp = [['Name', 'T'], ['Monthly income (HK$)', 12000], ['University / School', 'HKBU'], ['', ''], ['Working place', 'Central (CBD)'], ['', ''],
    ['Area vibe', 'Balanced'], ['Quality of life', 'Balanced'], ['Rent', 3500], ['Groceries', 2500], ['Household', 1], ['Beds', 1], ['Size', 80], ['Priority', 'Both'], ['Run', false, '']];
  fake.writeRange("'Finder'!A5", inp);
  return fake;
}

test('postgres store: upsert keeps first_seen, tracks price drops, marks missing', async () => {
  const db = new PGlite();
  pg.usePg((t, p) => db.query(t, p));
  await pg.migrate();
  const base = { uid: 'X-1', canonical_id: 'X-1', source: 'ricacorp', title: 'A', rent_hkd: 10000, first_seen_at: '2026-11-10 09:00', last_seen_at: '2026-11-10 09:00', quality_flags: '' };
  assert.deepEqual(await pg.upsertListings([base, { ...base, uid: 'X-2', canonical_id: 'X-2' }]), { inserted: 2, updated: 0 });
  await pg.upsertListings([{ ...base, rent_hkd: 9500, first_seen_at: '2026-11-18 09:00', last_seen_at: '2026-11-18 09:00' }]);
  const [row] = (await db.query("SELECT * FROM listings WHERE uid='X-1'")).rows;
  assert.equal(row.first_seen_at, '2026-11-10 09:00');
  assert.match(row.quality_flags, /PRICE_DROP/);
  assert.equal(row.price_history[0].prev, 10000);
  assert.equal(await pg.markMissing('ricacorp', ['X-1']), 0);   // first miss: still active
  assert.equal(await pg.markMissing('ricacorp', ['X-1']), 1);   // second miss: inactive
  assert.equal((await pg.allActive()).length, 1);
  await pg.logRun({ run_id: '2026-11-17', site: 'Ricacorp', status: 'ok', cards: 50 });
  assert.deepEqual(await pg.establishedSites('2026-11-18'), ['Ricacorp']);
});

test('setup + finalize: server writes listings only, into Listings_History (old rows kept)', async () => {
  const db = new PGlite();
  pg.usePg((t, p) => db.query(t, p));
  const fake = fakeSheets();
  useFakeSheets(fake);
  const before = fake.tabs.get('Listings_History').length;
  const written = new Set();
  const wt = fake.writeTable, wr = fake.writeRange, ap = fake.appendRows;
  fake.writeTable = async (t, r) => { written.add(t); return wt(t, r); };
  fake.writeRange = async (ref, v) => { written.add(ref.replace(/!.*/, '').replace(/'/g, '')); return wr(ref, v); };
  fake.appendRows = async (t, v) => { written.add(t); return ap(t, v); };
  const { setup, refreshSheets } = await import('../src/jobs/vercelJobs.js');
  const out = await setup();
  assert.ok(out.imported.inserted > 5250 && out.imported.inserted <= 5306);
  assert.ok(out.active > 5000);
  const hist = fake.tabs.get('Listings_History');
  assert.ok(hist.length >= before);                       // nothing dropped
  assert.ok(hist[0].includes('usable') && hist[0].includes('duplicate_of'));
  assert.deepEqual([...written], ['Listings_History']);   // the server writes listings only
  const again = await refreshSheets();
  assert.equal(again.added, 0);                           // same data again: no new rows
  assert.equal(fake.tabs.get('Listings_History').length, hist.length);
});
