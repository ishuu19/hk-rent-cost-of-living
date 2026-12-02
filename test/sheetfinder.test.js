import test from 'node:test';
import assert from 'node:assert/strict';
import { useFakeSheets } from '../src/sheets/client.js';
import { toSheetInputs, readFinder, runFinder } from '../src/web/sheetFinder.js';

test('web inputs become the 15 Finder values, cleaned (times are day fractions, no formulas)', () => {
  const v = toSheetInputs({ name: '=HYPERLINK("x")', income: 'HK$35,000', school: 'HKBU', work: 'Science Park', vibe: 'Quiet', qol: 'nope', rentBudget: '3,500', groceryBudget: '3000', household: '1', minBeds: '1', minSize: '100', priority: 'School', mode: 'MTR', workTime: '08:30', schoolTime: '08:00' }).map(r => r[0]);
  assert.equal(v.length, 15);
  assert.ok(!String(v[0]).includes('='));
  assert.deepEqual(v.slice(1, 12), [35000, 'HKBU', 'Science Park', 'Quiet', 'Balanced', 3500, 3000, 1, 1, 100, 'School']);
  assert.ok(Math.abs(v[13] - 8.5 / 24) < 1e-6 && Math.abs(v[14] - 8 / 24) < 1e-6);
});

test('the site shows exactly what the sheet shows; running writes inputs to Finder!B4:B18 and re-reads', async () => {
  const grid = Array.from({ length: 56 }, () => Array(31).fill(''));           // Finder!A4:AF59
  const put = (row, vals) => vals.forEach((v, i) => { grid[row - 4][i] = v; });
  [['Rhyss'], [35000], ['HKBU'], ['Science Park'], ['Quiet'], ['Low'], [3500], [3000], [1], [1], [100], ['School'], ['Both (fastest)'], [0.354167], [0.333333]].forEach((v, i) => { grid[i][1] = v[0]; });
  put(24, [1, 'Causeway Bay (Wan Chai)', 43, '', '', 'HK$5200 (64.5/sq ft)', 'HK$3,531', 3.67, 1, 'Best: Commute (100)', 'Stable']);
  put(25, [2]);
  put(31, ['Causeway Bay', '★ Recommended', 'Wan Chai', 'Capsule & Room', 'Causeway Bay', 'bedspace', 3100, 100, 1, '2026-11-21', 31, 0.2, 80, 'https://x.com/1']);
  put(32, ['Causeway Bay', '', 'No more matching listings']);
  put(42, ['AREAS REMOVED', '', '150 areas removed']);
  put(52, [1, 'Causeway Bay > Science Park: MTR Island Line. Leaves 08:40, arrives 09:34.', '', '', '', 57]);
  put(57, [1, 'Causeway Bay > HKBU: waiting for live routes']);
  const sheet = { 'Finder!A4:AF59': grid };
  const writes = [];
  useFakeSheets({ readRange: async r => sheet[r], writeRange: async (r, v) => writes.push([r, v]) });
  const d = await readFinder();
  assert.equal(d.areas.length, 1);
  assert.equal(d.areas[0].label, 'Causeway Bay (Wan Chai)');
  assert.equal(d.areas[0].score, 43);
  assert.equal(d.listings[0].rent, 3100); assert.equal(d.listings[0].title, 'Capsule & Room');
  assert.equal(d.listings[1].none, true);
  assert.equal(d.inputs.rentBudget, 3500);
  assert.match(d.areas[0].liveWork, /Island Line/); assert.equal(d.areas[0].liveSchool, '');       // a "waiting" row is not a route
  const r = await runFinder({ name: 'A', rentBudget: '4000' });
  assert.equal(writes[0][0], 'Finder!B4:B18'); assert.equal(writes[0][1].length, 15); assert.equal(writes[0][1][6][0], 4000);
  assert.equal(r.areas[0].label, 'Causeway Bay (Wan Chai)');
});
