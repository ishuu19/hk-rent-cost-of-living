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
  const sheet = {
    'Finder!B4:B18': [['Rhyss'], [35000], ['HKBU'], ['Science Park'], ['Quiet'], ['Low'], [3500], [3000], [1], [1], [100], ['School'], ['Both (fastest)'], [0.354167], [0.333333]],
    'Finder!C17': [['']],
    'Finder!A24:M26': [[1, 'Causeway Bay (Wan Chai)', 43, '', '', 'HK$5200 (64.5/sq ft)', 'HK$3,531', 3.67, 1, 'Best: Commute (100)', 'Stable', 'KTL', 'KMB'], [2, '', '', '', '', '', '', '', '', '', '', '', ''], []],
    'Finder!A31:N39': [['Causeway Bay', '★ Recommended', 'Wan Chai', 'Capsule & Room', 'Causeway Bay', 'bedspace', 3100, 100, 1, '2026-11-21', 31, 0.2, 80, 'https://x.com/1'], ['Causeway Bay', '', 'No more matching listings']],
    'Finder!A51:G59': [['COMMUTE']], 'Finder!A42:F48': [['AREAS REMOVED', '', '150 areas removed']],
  };
  const writes = [];
  useFakeSheets({ readRange: async r => sheet[r], writeRange: async (r, v) => writes.push([r, v]) });
  const d = await readFinder();
  assert.equal(d.areas.length, 1);
  assert.equal(d.areas[0].label, 'Causeway Bay (Wan Chai)');
  assert.equal(d.areas[0].score, 43);
  assert.equal(d.listings[0].rent, 3100); assert.equal(d.listings[0].title, 'Capsule & Room');
  assert.equal(d.listings[1].none, true);
  assert.equal(d.inputs.rentBudget, 3500);
  const r = await runFinder({ name: 'A', rentBudget: '4000' });
  assert.equal(writes[0][0], 'Finder!B4:B18'); assert.equal(writes[0][1].length, 15); assert.equal(writes[0][1][6][0], 4000);
  assert.equal(r.areas[0].label, 'Causeway Bay (Wan Chai)');
});
