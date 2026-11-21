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

test('runCommute: 3 areas -> 9 results on the Finder', async () => {
  const cells = fakeSheet({ B7: 'HKBU', B8: 'Lok Fu', B17: 'Bus/LRT', B18: 0.375, B19: '17:00', B24: 'Fo Tan', B25: 'Tai Po', B26: 'Tuen Mun' });
  const f = fakeFetch(() => ({ json: { routes: [route(41, [step('BUS', '104', 'A', 'B', T0, T1)]), route(33, [step('SUBWAY', 'Kwun Tong Line', 'X', 'Y', T0, T1)]),
    route(37, [step('BUS', '1', 'C', 'D', T0, T1)]), route(60, [])] } }));
  const r = await runCommute({ now: new Date('2026-11-22T10:00:00Z'), fetchImpl: f, key: KEY });
  assert.equal(r.ok, true);
  assert.equal(f.calls.length, 7); // 3 areas x 2 trips + 1 work-to-school
  assert.equal(f.calls[0].body.departureTime, '2026-11-23T01:00:00.000Z');   // 0.375 = 09:00 HKT
  assert.equal(f.calls[1].body.departureTime, '2026-11-23T09:00:00.000Z');   // school 17:00 HKT
  assert.deepEqual(f.calls[0].body.transitPreferences.allowedTravelModes, ['BUS', 'LIGHT_RAIL']);
  assert.equal(f.calls[0].opts.headers['X-Goog-Api-Key'], KEY);
  assert.deepEqual([0, 1, 2].map(i => cells.get(`F${LAYOUT.workToHome.first + i}`)), [33, 33, 33]);  // best route per area
  assert.deepEqual([0, 1, 2].map(i => cells.get(`B${LAYOUT.workToHome.first + i}`).split(':')[0]), ['Lok Fu > Fo Tan', 'Lok Fu > Tai Po', 'Lok Fu > Tuen Mun']);
  assert.deepEqual([0, 1, 2].map(i => cells.get(`B${LAYOUT.schoolToHome.first + i}`).split(':')[0]), ['HKBU > Fo Tan', 'HKBU > Tai Po', 'HKBU > Tuen Mun']);
  assert.deepEqual([0, 1, 2].map(i => cells.get(`F${LAYOUT.workToSchool.first + i}`)), [33, 37, 41]);  // 3 alternatives, sorted
  assert.equal(cells.get(`B${LAYOUT.workToHome.first}`), 'Lok Fu > Fo Tan: MTR Kwun Tong Line (X > Y). Leaves 18:05, arrives 18:40, direct.');
  assert.deepEqual([LAYOUT.workToHome.first, LAYOUT.workToSchool.first, LAYOUT.schoolToHome.first], [53, 58, 63]);
  assert.match(cells.get('C18'), /^Commute last run 2026-11-22 18:00 HKT\. From work 2026-11-23 09:00, from school 2026-11-23 17:00 HKT\. Mode: Bus\/LRT\. 7 requests\.$/);
  assert.ok(![...cells.values()].some(v => String(v).includes(KEY)), 'the key is never written to the sheet');
});

test('asHHMM reads every shape a time cell can come back as', () => {
  assert.equal(asHHMM(0.375, 'x'), '09:00');
  assert.equal(asHHMM('1899-12-30 08:30', 'x'), '08:30');
  assert.equal(asHHMM('8:30:00', 'x'), '08:30');
  assert.equal(asHHMM('', '18:00'), '18:00');
  assert.equal(asHHMM('soon', '18:00'), '18:00');
});

test('runCommute: fewer than 3 areas works; blank rows stay blank', async () => {
  const cells = fakeSheet({ B7: 'HKBU', B8: 'Lok Fu', B24: 'Fo Tan' });
  const f = fakeFetch(() => ({ json: { routes: [route(20, [step('BUS', '1', 'A', 'B', T0, T1)])] } }));
  await runCommute({ now: new Date('2026-11-22T10:00:00Z'), fetchImpl: f, key: KEY });
  assert.equal(f.calls.length, 3);
  assert.equal(cells.get(`F${LAYOUT.workToHome.first}`), 20);
  assert.equal(cells.get(`F${LAYOUT.workToHome.first + 1}`), '');
});

test('runCommute: missing area stops before any API call and empties the commute rows', async () => {
  const cells = fakeSheet({ B7: 'HKBU', B8: 'Lok Fu', B53: 'old', F53: 30, B59: 'old', F60: 20, B64: 'old', F65: 10 });
  const f = fakeFetch(() => assert.fail('no API call expected'));
  const r = await runCommute({ fetchImpl: f, key: KEY });
  assert.equal(r.ok, false);
  assert.match(cells.get('C18'), /the 3 area names/);
  for (const a of ['B53', 'F53', 'B59', 'F60', 'B64', 'F65']) assert.equal(cells.get(a), '', a);
});

test('runCommute: API error is shown, other trips still run, key is redacted', async () => {
  const cells = fakeSheet({ B7: 'HKBU', B8: 'Lok Fu', B24: 'Fo Tan', B25: 'Tai Po', B26: 'Tuen Mun', B17: 'Both (fastest)' });
  const f = fakeFetch((body, n) => (n === 3 ? { status: 403, json: { error: { message: `API key ${KEY} is not allowed` } } } : { json: { routes: [route(20, [step('BUS', '1', 'A', 'B', T0, T1)])] } }));
  const r = await runCommute({ now: new Date('2026-11-22T10:00:00Z'), fetchImpl: f, key: KEY });
  assert.equal(r.ok, false);
  assert.equal(cells.get(`F${LAYOUT.workToHome.first}`), 20);
  assert.match(cells.get(`B${LAYOUT.workToHome.first + 1}`), /^Lok Fu > Tai Po: Error: Routes API HTTP 403: API key \[key\] is not allowed$/);
  assert.match(cells.get('C18'), /1 failed\.$/);
  assert.ok(![...cells.values()].some(v => String(v).includes(KEY)));
});

test('transitRoutes retries a 429 once, then succeeds', async () => {
  let n = 0;
  const f = fakeFetch(() => (++n === 1 ? { status: 429, json: {} } : { json: { routes: [route(10, [])] } }));
  const routes = await transitRoutes({ key: KEY, from: resolvePlace('A'), to: resolvePlace('B'), departureTime: '2026-11-23T10:00:00Z', fetchImpl: f });
  assert.equal(routes.length, 1);
  assert.equal(f.calls.length, 2);
});
