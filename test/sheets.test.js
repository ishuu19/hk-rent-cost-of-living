// End-to-end write path against an in-memory fake of Google Sheets (no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { useFakeSheets, readTable } from '../src/sheets/client.js';
import { FINDER } from '../src/sheets/finder.js';

function a1(ref) { // "'Finder'!B19" -> {tab,row,col}
  const m = ref.match(/^'?([^'!]+)'?!([A-Z]+)(\d+)/);
  const col = [...m[2]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  return { tab: m[1], row: Number(m[3]) - 1, col };
}
function makeFake() {
  const tabs = new Map();
  const grid = t => { if (!tabs.has(t)) tabs.set(t, []); return tabs.get(t); };
  const put = (ref, values) => { const { tab, row, col } = a1(ref); const g = grid(tab);
    values.forEach((r, i) => { g[row + i] = g[row + i] || []; r.forEach((v, j) => { g[row + i][col + j] = v; }); }); };
  return {
    tabs,
    readTable: async t => { const [h = [], ...rows] = grid(t); return rows.map(r => Object.fromEntries(h.map((k, i) => [k, r?.[i] ?? '']))); },
    readRange: async ref => { const { tab, row, col } = a1(ref); const m = ref.match(/:([A-Z]+)(\d+)$/);
      const endRow = Number(m[2]) - 1; return grid(tab).slice(row, endRow + 1).map(r => (r || []).slice(col)); },
    writeTable: async (t, rows) => { tabs.set(t, rows.map(r => [...r])); },
    writeRange: async (ref, values) => put(ref, values),
    appendRows: async (t, values) => { grid(t).push(...values); },
  };
}

test('rescoreFinder + publishBackend write the expected cells', async () => {
  const fake = makeFake();
  // Finder inputs in A5:B19, exactly like the real sheet
  const inputs = [['Name', 'Test'], ['Monthly income (HK$)', 12000], ['University / School', 'HKBU'], ['Custom school address (optional)', ''],
    ['Working place (hub or any neighbourhood)', 'Central (CBD)'], ['Custom work address (optional)', ''], ['Area vibe', 'Balanced'],
    ['Quality of life', 'Balanced'], ['Rent budget (HK$/month)', 3500], ['Grocery budget (HK$/month)', 2500], ['Household size (people)', 1],
    ['Min bedrooms', 1], ['Min flat size (sq ft, saleable)', 80], ['Commute priority', 'Both'], ['Run (tick to recalculate)', true, 'Ready']];
  await fake.writeRange("'Finder'!A5", inputs);
  useFakeSheets(fake);

  const { loadReference, historyRowToRaw, normalizeAll, postProcess, buildProfiles } = await import('../src/jobs/pipeline.js');
  const { publishBackend } = await import('../src/sheets/publish.js');
  const { rescoreFinder } = await import('../src/jobs/rescore.js');
  const { gaz, tables } = await loadReference('local');
  const hist = await readTable('Listings_History', { source: 'local' });
  const now = new Date('2026-11-18T12:00:00Z');
  const rows = normalizeAll(hist.map(historyRowToRaw), gaz, now);
  const { reps } = postProcess(rows, now);
  const profiles = buildProfiles(tables, reps);

  await publishBackend({ rows, profiles, gaz });
  assert.equal(fake.tabs.get('District_Profile').length, 19);
  assert.ok(fake.tabs.get('Listings_Clean').length > 4000);
  assert.equal(fake.tabs.get('Listings_Clean')[0][0], 'uid');

  // poll mode: runs because B19 is ticked
  const res = await rescoreFinder({ force: false, now, cache: { gaz, profiles, listings: reps } });
  const f = fake.tabs.get('Finder');
  assert.match(String(f[1][0]), /^Last calculated: .* matching listings/);           // A2
  assert.equal(f[FINDER.areasFirstRow - 1][1], res.areas[0].district);               // B23
  assert.equal(f[FINDER.listingsFirstRow - 1][3], res.areas[0].listings[0].title);   // D30
  assert.equal(f[18][1], false);                                                      // B19 unticked
  assert.match(String(f[18][2]), /^Done/);                                            // C19
  assert.equal(fake.tabs.get('Scores_Log').length, 1);

  // poll again: box is unticked now -> skipped
  assert.deepEqual(await rescoreFinder({ force: false, now, cache: { gaz, profiles, listings: reps } }), { skipped: true });
  fs.writeFileSync('out/fake_finder.json', JSON.stringify(f));
});
