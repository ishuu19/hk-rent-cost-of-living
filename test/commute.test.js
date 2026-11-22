// Commute check: fake Google Sheet + fake Routes API. Proves our logic, not what the real Google API returns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { useFakeSheets } from '../src/sheets/client.js';
import { nextDeparture, modesFor, resolvePlace, summariseRoute, transitRoutes } from '../src/commute/routes.js';
import { runCommute, LAYOUT, asHHMM } from '../src/jobs/commute.js';

const KEY = 'AIza' + 'k'.repeat(35);
function fakeSheet(inputs) {
  const cells = new Map(Object.entries(inputs)); // "B8" -> value
  const col = c => c.charCodeAt(0) - 65;
  const parse = ref => { const m = ref.match(/!([A-Z])(\d+)(?::([A-Z])(\d+))?$/); return { c1: col(m[1]), r1: +m[2], c2: col(m[3] || m[1]), r2: +(m[4] || m[2]) }; };
  useFakeSheets({
    cells,
    readRange: async ref => { const p = parse(ref), out = [];
      for (let r = p.r1; r <= p.r2; r++) out.push(Array.from({ length: p.c2 - p.c1 + 1 }, (_, i) => cells.get(`${String.fromCharCode(65 + p.c1 + i)}${r}`) ?? '')); return out; },
    writeRange: async (ref, values) => { const p = parse(ref);
      values.forEach((row, i) => row.forEach((v, j) => cells.set(`${String.fromCharCode(65 + p.c1 + j)}${p.r1 + i}`, v))); },
  });
  return cells;
}
const step = (type, name, a, b, dep, arr) => ({ travelMode: 'TRANSIT', transitDetails: { transitLine: { nameShort: name, vehicle: { type } },
  stopDetails: { departureStop: { name: a }, arrivalStop: { name: b }, departureTime: dep, arrivalTime: arr } } });
const route = (min, steps) => ({ duration: `${min * 60}s`, legs: [{ steps: [{ travelMode: 'WALK' }, ...steps, { travelMode: 'WALK' }] }] });
const T0 = '2026-11-23T10:05:00Z', T1 = '2026-11-23T10:40:00Z';

function fakeFetch(handler) {
  const calls = [];
  const f = async (url, opts) => { const body = JSON.parse(opts.body); calls.push({ url, opts, body }); const out = handler(body, calls.length);
    return { status: out.status || 200, ok: (out.status || 200) === 200, text: async () => JSON.stringify(out.json) }; };
  f.calls = calls;
  return f;
}

test('nextDeparture: next weekday at that Hong Kong time', () => {
  assert.equal(nextDeparture('18:00', new Date('2026-11-22T10:00:00Z')), '2026-11-23T10:00:00.000Z'); // Sunday evening -> Monday
  assert.equal(nextDeparture('18:00', new Date('2026-11-20T08:00:00Z')), '2026-11-20T10:00:00.000Z'); // Friday 16:00 -> same day
  assert.equal(nextDeparture('8:30', new Date('2026-11-20T08:00:00Z')), '2026-11-23T00:30:00.000Z');  // Friday after 08:30 -> Monday
  assert.throws(() => nextDeparture('25:00'), /Departure time/);
});

test('places and modes', () => {
  assert.deepEqual(resolvePlace('hkbu').waypoint.location.latLng, { latitude: 22.3387, longitude: 114.1820 });
  assert.equal(resolvePlace('Central (CBD)').label, 'Central (CBD)');
  assert.deepEqual(resolvePlace('Sha Tin').waypoint.location.latLng, { latitude: 22.3826, longitude: 114.1878 }); // a work hub: exact point
  assert.deepEqual(resolvePlace('Fo Tan').waypoint, { address: 'Fo Tan, Hong Kong' });
  assert.equal(resolvePlace('  '), null);
  assert.deepEqual(modesFor('Bus/LRT'), ['BUS', 'LIGHT_RAIL']);
  assert.equal(modesFor('Both (fastest)'), null);
});

test('summariseRoute', () => {
  const r = summariseRoute(route(35, [step('BUS', '930', 'Kwai Fong', 'Tsuen Wan', T0, T1), step('LIGHT_RAIL', '505', 'Tsuen Wan', 'Tuen Mun', T1, T1)]));
  assert.deepEqual(r, { departs: '18:05', arrives: '18:40', changes: 1, minutes: 35, text: 'Bus 930 (Kwai Fong > Tsuen Wan) then LRT 505 (Tsuen Wan > Tuen Mun)' });
  assert.equal(summariseRoute({ duration: '600s', legs: [{ steps: [{ travelMode: 'WALK' }] }] }).text, 'Walking only');
});

// Tab-aware fake sheet for runCommute (Finder inputs, Settings, Map_Neighbourhood, Live_Routes output).
function fakeBook(tabs) {
  const cells = new Map();
  for (const [tab, o] of Object.entries(tabs)) for (const [a, v] of Object.entries(o)) cells.set(`${tab}!${a}`, v);
  const col = c => c.charCodeAt(0) - 65;
  const parse = ref => { const m = ref.replace(/'/g, '').match(/^([^!]+)!([A-Z])(\d+)(?::([A-Z])(\d+))?$/); return { tab: m[1], c1: col(m[2]), r1: +m[3], c2: col(m[4] || m[2]), r2: +(m[5] || m[3]) }; };
  useFakeSheets({
    readRange: async ref => { const p = parse(ref), out = [];
      for (let r = p.r1; r <= p.r2; r++) out.push(Array.from({ length: p.c2 - p.c1 + 1 }, (_, i) => cells.get(`${p.tab}!${String.fromCharCode(65 + p.c1 + i)}${r}`) ?? '')); return out; },
    writeRange: async (ref, values) => { const p = parse(ref);
      values.forEach((row, i) => row.forEach((v, j) => cells.set(`${p.tab}!${String.fromCharCode(65 + p.c1 + j)}${p.r1 + i}`, v))); },
  });
  return cells;
}
const HOODS = { B2: 'Fo Tan', C2: 'Sha Tin', D2: 22.396, E2: 114.198, B3: 'Tai Po Market', C3: 'Tai Po', D3: 22.444, E3: 114.168, B4: 'Tuen Mun Town Centre', C4: 'Tuen Mun', D4: 22.391, E4: 113.977 };
const book = (finder = {}) => fakeBook({
  Finder: { B6: 'CUHK', B7: 'Science Park', B16: 'Bus/LRT', B17: 0.375, B18: '17:00', P24: 'Fo Tan', Q24: 'Sha Tin', P25: 'Tai Po Market', Q25: 'Tai Po', P26: 'Tuen Mun Town Centre', Q26: 'Tuen Mun', ...finder },
  Settings: { B20: 22.4196, B21: 114.2068, B22: 22.4255, B23: 114.21 },
  Map_Neighbourhood: HOODS,
  Live_Routes: { A2: 'old', E2: 99, M2: 'old route' },
});

test('runCommute: 3 areas x 3 samples -> Live_Routes rows (home to school and home to work)', async () => {
  const cells = book();
  const f = fakeFetch(() => ({ json: { routes: [route(41, [step('BUS', '104', 'A', 'B', T0, T1)]), route(33, [step('SUBWAY', 'Kwun Tong Line', 'X', 'Y', T0, T1)])] } }));
  const r = await runCommute({ now: new Date('2026-11-22T10:00:00Z'), fetchImpl: f, key: KEY });
  assert.equal(r.ok, true);
  assert.equal(f.calls.length, 18);                                           // 3 areas x 3 samples x (school + work)
  assert.deepEqual(f.calls[0].body.origin.location.latLng, { latitude: 22.396, longitude: 114.198 });   // starts at the area
  assert.deepEqual(f.calls[0].body.destination.location.latLng, { latitude: 22.4196, longitude: 114.2068 }); // school coordinates from Settings
  assert.deepEqual(f.calls[0].body.transitPreferences.allowedTravelModes, ['BUS', 'LIGHT_RAIL']);
  const times = [...new Set(f.calls.map(c => c.body.departureTime))].sort();
  assert.deepEqual(times, ['2026-11-23T00:45:00.000Z', '2026-11-23T01:00:00.000Z', '2026-11-23T01:15:00.000Z', '2026-11-23T08:45:00.000Z', '2026-11-23T09:00:00.000Z', '2026-11-23T09:15:00.000Z'].sort());
  const L = a => cells.get(`Live_Routes!${a}`);
  assert.deepEqual([L('A2'), L('B2'), L('C2'), L('D2'), L('E2'), L('F2')], ['Fo Tan', 'Sha Tin', 'CUHK', 'Science Park', 33, 33]);   // best route per trip
  assert.equal(L('A10'), 'Tuen Mun Town Centre');                              // 9 rows: 3 areas x 3 samples
  assert.equal(L('A11'), '');                                                  // the old row is gone and nothing is left over
  assert.equal(L('M2'), 'Fo Tan > CUHK: MTR Kwun Tong Line (X > Y). Leaves 18:05, arrives 18:40, direct.');
  assert.equal(L('H2'), undefined);                                            // column H is a sheet formula: never written
  assert.match(L('P2'), /^Commute last run 2026-11-22 18:00 HKT\. 9 live rows, 18 requests, mode Bus\/LRT\.$/);
  assert.ok(![...cells.values()].some(v => String(v).includes(KEY)), 'the key is never written to the sheet');
});

test('asHHMM reads every shape a time cell can come back as', () => {
  assert.equal(asHHMM(0.375, 'x'), '09:00');
  assert.equal(asHHMM('1899-12-30 08:30', 'x'), '08:30');
  assert.equal(asHHMM('8:30:00', 'x'), '08:30');
  assert.equal(asHHMM('', '18:00'), '18:00');
  assert.equal(asHHMM('soon', '18:00'), '18:00');
});

test('runCommute: fewer than 3 areas works', async () => {
  const cells = book({ P25: '', Q25: '', P26: '', Q26: '' });
  const f = fakeFetch(() => ({ json: { routes: [route(20, [step('BUS', '1', 'A', 'B', T0, T1)])] } }));
  await runCommute({ now: new Date('2026-11-22T10:00:00Z'), fetchImpl: f, key: KEY });
  assert.equal(f.calls.length, 6);
  assert.equal(cells.get('Live_Routes!E2'), 20);
  assert.equal(cells.get('Live_Routes!A5'), '');
});

test('runCommute: missing area stops before any API call and empties the rows', async () => {
  const cells = book({ P24: '', P25: '', P26: '' });
  const f = fakeFetch(() => assert.fail('no API call expected'));
  const r = await runCommute({ fetchImpl: f, key: KEY });
  assert.equal(r.ok, false);
  assert.match(cells.get('Live_Routes!P2'), /the 3 areas/);
  for (const a of ['A2', 'E2', 'M2']) assert.equal(cells.get(`Live_Routes!${a}`), '', a);
});

test('runCommute: API error is reported, other trips still run, key is redacted', async () => {
  const cells = book();
  const f = fakeFetch((body, n) => (n === 3 ? { status: 403, json: { error: { message: `API key ${KEY} is not allowed` } } } : { json: { routes: [route(20, [step('BUS', '1', 'A', 'B', T0, T1)])] } }));
  const r = await runCommute({ now: new Date('2026-11-22T10:00:00Z'), fetchImpl: f, key: KEY });
  assert.equal(r.ok, false);
  assert.ok(cells.get('Live_Routes!E2') !== '');
  assert.match(cells.get('Live_Routes!P2'), /1 failed: .*API key \[key\] is not allowed/);
  assert.ok(![...cells.values()].some(v => String(v).includes(KEY)));
});
