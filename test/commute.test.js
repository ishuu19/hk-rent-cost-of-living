// Commute check: fake Google Sheet + fake Routes API. Proves our logic, not what the real Google API returns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { useFakeSheets } from '../src/sheets/client.js';
import { nextDeparture, modesFor, resolvePlace, summariseRoute, transitRoutes } from '../src/commute/routes.js';
import { runCommute, LAYOUT } from '../src/jobs/commute.js';

const KEY = 'AIza' + 'k'.repeat(35);
function fakeSheet(inputs) {
  const cells = new Map(); // "B6" -> value
  inputs.forEach((v, i) => cells.set(`B${6 + i}`, v));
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

test('runCommute: 3 trips, best 3 routes each, sorted, written to the tab', async () => {
  const cells = fakeSheet(['Lok Fu', 'Fo Tan', 'HKBU', 0.75, 'Bus/LRT']);
  const f = fakeFetch(body => ({ json: { routes: [route(41, [step('BUS', '104', 'A', 'B', T0, T1)]), route(33, [step('SUBWAY', 'Kwun Tong Line', 'X', 'Y', T0, T1)]),
    route(37, [step('BUS', '1', 'C', 'D', T0, T1)]), route(60, [])] } }));
  const r = await runCommute({ now: new Date('2026-11-22T10:00:00Z'), fetchImpl: f, key: KEY });
  assert.equal(r.ok, true);
  assert.equal(f.calls.length, 3);
  assert.deepEqual(f.calls.map(c => [c.body.origin.address ?? 'point', c.body.destination.address ?? 'point']), [['Lok Fu, Hong Kong', 'Fo Tan, Hong Kong'], ['Lok Fu, Hong Kong', 'point'], ['point', 'Fo Tan, Hong Kong']]);
  assert.equal(f.calls[0].body.departureTime, '2026-11-23T10:00:00.000Z');       // 0.75 = 18:00 HKT, next weekday
  assert.deepEqual(f.calls[0].body.transitPreferences.allowedTravelModes, ['BUS', 'LIGHT_RAIL']);
  assert.equal(f.calls[0].opts.headers['X-Goog-Api-Key'], KEY);
  for (const b of LAYOUT.blocks) {
    assert.deepEqual([0, 1, 2].map(i => cells.get(`F${b.first + i}`)), [33, 37, 41]); // sorted, only 3 kept
    assert.equal(cells.get(`C${b.first}`), '18:05');
    assert.equal(cells.get(`G${b.first}`), 'MTR Kwun Tong Line (X > Y)');
  }
  assert.equal(cells.get('B15'), 'Lok Fu > Fo Tan');
  assert.equal(cells.get('B20'), 'Lok Fu > HKBU');
  assert.equal(cells.get('B25'), 'HKBU > Fo Tan');
  assert.match(cells.get('B3'), /^Last run 2026-11-22 18:00 HKT\. Departure 2026-11-23 18:00 HKT\. Mode: Bus\/LRT\. 3 Routes API requests\.$/);
  assert.ok(![...cells.values()].some(v => String(v).includes(KEY)), 'the key is never written to the sheet');
});

test('runCommute: missing input stops before any API call', async () => {
  const cells = fakeSheet(['Mong Kok', '', 'HKBU', 0.75, '']);
  const f = fakeFetch(() => assert.fail('no API call expected'));
  const r = await runCommute({ fetchImpl: f, key: KEY });
  assert.equal(r.ok, false);
  assert.equal(cells.get('B3'), 'Fill in Home first.');
});

test('runCommute: API error is shown in the tab, other trips still run, key is redacted', async () => {
  const cells = fakeSheet(['Lok Fu', 'Fo Tan', 'HKBU', '18:00', 'Both (fastest)']);
  const f = fakeFetch((body, n) => (n === 2 ? { status: 403, json: { error: { message: `API key ${KEY} is not allowed` } } } : { json: { routes: [route(20, [step('BUS', '1', 'A', 'B', T0, T1)])] } }));
  const r = await runCommute({ now: new Date('2026-11-22T10:00:00Z'), fetchImpl: f, key: KEY });
  assert.equal(r.ok, false);
  assert.equal(cells.get('F15'), 20);
  assert.match(cells.get('G20'), /^Error: Routes API HTTP 403: API key \[key\] is not allowed$/);
  assert.equal(cells.get('F25'), 20);
  assert.match(cells.get('B3'), /1 failed\.$/);
  assert.ok(![...cells.values()].some(v => String(v).includes(KEY)));
});

test('transitRoutes retries a 429 once, then succeeds', async () => {
  let n = 0;
  const f = fakeFetch(() => (++n === 1 ? { status: 429, json: {} } : { json: { routes: [route(10, [])] } }));
  const routes = await transitRoutes({ key: KEY, from: resolvePlace('A'), to: resolvePlace('B'), departureTime: '2026-11-23T10:00:00Z', fetchImpl: f });
  assert.equal(routes.length, 1);
  assert.equal(f.calls.length, 2);
});
