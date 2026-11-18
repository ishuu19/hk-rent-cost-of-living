import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRent, parseArea, parseBedrooms, parsePosted, classifyType, splitMultiUnit, scrubText, normEstate } from '../src/clean/parse.js';
import { isNew24h } from '../src/clean/freshness.js';
import { hktToDate } from '../src/clean/parse.js';

test('rent parsing', () => {
  assert.equal(parseRent('HK$18,000').rent, 18000);
  assert.equal(parseRent('$18k').rent, 18000);
  assert.deepEqual(parseRent('HK$11,000 - 14,500'), { rent: 11000, flags: ['RENT_RANGE'] });
  assert.equal(parseRent('$4,000/week').rent, 17333);
  assert.ok(parseRent('HK$850,000').flags.includes('OUTLIER_RENT_HIGH'));
  assert.equal(parseRent('').rent, null);
  assert.equal(parseRent('Toto 12000').flags.includes('RENT_RANGE'), false);
});

test('multi-unit ads', () => {
  const u = splitMultiUnit('Brand new unit - 1 bedroom $11k, 2 bedrooms $14.5k3 bedrooms $22.5k');
  assert.deepEqual(u, [{ beds: 1, rent: 11000 }, { beds: 2, rent: 14500 }, { beds: 3, rent: 22500 }]);
  assert.deepEqual(splitMultiUnit('Park Island 2-bed sea view'), []);
});

test('area parsing', () => {
  assert.equal(parseArea({ saleable: '654' }).est, 654);
  const g = parseArea({ gross: 1000 });
  assert.equal(g.est, 750); assert.ok(g.flags.includes('GROSS_AREA'));
  assert.equal(parseArea({ text: 'Saleable 432 sq ft' }).est, 432);
  assert.equal(parseArea({ text: '40 m²' }).est, 431);
});

test('bedrooms', () => {
  assert.equal(parseBedrooms({ url: 'https://www.spacious.hk/x/15117875-4-beds' }).beds, 4);
  assert.equal(parseBedrooms({ title: 'Belgravia Place 1-bed (266 sq ft)' }).beds, 1);
  assert.equal(parseBedrooms({ title: 'Cosy studio near MTR' }).beds, 0);
  assert.equal(parseBedrooms({ value: '' , title: 'nothing' }).beds, null);
});

test('posted dates', () => {
  const ref = hktToDate('2026-11-18 20:00');
  assert.deepEqual(parsePosted('3 hours ago', ref), { at: '2026-11-18 17:00', precision: 'minute' });
  assert.equal(parsePosted('2 days ago', ref).at, '2026-11-16 20:00');
  assert.equal(parsePosted('14 minutes', ref).at, '2026-11-18 19:46');
  assert.deepEqual(parsePosted('2026-11-13 00:00'), { at: '2026-11-13 12:00', precision: 'day' });
  assert.equal(parsePosted('46339').at, '2026-11-13 00:00');
  assert.equal(parsePosted('whenever').at, null);
});

test('type classification', () => {
  assert.equal(classifyType({ source: '28Hse room', title: 'Direct landlord private room' }), 'room');
  assert.equal(classifyType({ source: '28Hse', title: 'Mong Kok bed space for rent 床位' }), 'bedspace');
  assert.equal(classifyType({ source: 'Ricacorp', title: 'TAI HING BUILDING' }), 'whole_flat');
  assert.equal(classifyType({ source: 'uhomes', title: 'Studio' }), 'student');
});

test('privacy + estate normalisation', () => {
  assert.equal(scrubText('Call 9123 4567 now'), 'Call [phone] now');
  assert.equal(normEstate('The Royale Phase 1 Seacoast Royale Tower 5'), 'ROYALE SEACOAST ROYALE');
});

test('24h rule', () => {
  const T = hktToDate('2026-11-18 20:00');
  const g = new Map();
  assert.equal(isNew24h({ canonical_id: 'a', source: 'x', first_seen_at: '2026-11-18 08:50', posted_at: null }, T, g), true);
  assert.equal(isNew24h({ canonical_id: 'b', source: 'x', first_seen_at: '2026-11-16 08:50', posted_at: null }, T, g), false);
  // repost: same site group first seen days ago -> not new even with a fresh posted date
  g.set('c|x', '2026-11-10 09:00');
  assert.equal(isNew24h({ canonical_id: 'c', source: 'x', first_seen_at: '2026-11-18 09:00', posted_at: '2026-11-18 09:00' }, T, g), false);
});

test('living room is not a room for rent', () => {
  assert.equal(classifyType({ source: '28Hse room', title: 'High floor 3 bedrooms with helper room' }), 'whole_flat');
  assert.equal(classifyType({ source: '28Hse room', title: '*L-shaped living room* full furniture', area: 650 }), 'whole_flat');
  assert.equal(classifyType({ source: '28Hse', title: 'Quiet share hse: single room for professional' }), 'room');
});

test('first crawl of a site does not mark everything new', () => {
  const T = hktToDate('2026-11-18 20:00');
  const row = { canonical_id: 'n', source: 'midland', first_seen_at: '2026-11-18 06:05', posted_at: null };
  assert.equal(isNew24h(row, T, new Map(), new Set(['ricacorp'])), false);   // midland not established yet
  assert.equal(isNew24h(row, T, new Map(), new Set(['midland'])), true);
});

test('over-budget fallback stays close to budget', async () => {
  const { readTable } = await import('../src/sheets/client.js');
  const { loadReference, historyRowToRaw, normalizeAll, postProcess, buildProfiles } = await import('../src/jobs/pipeline.js');
  const { parseInputs, recommend, setUniverse } = await import('../src/score/score.js');
  const { resolveDestination } = await import('../src/reference/commute.js');
  const now = hktToDate('2026-11-18 21:30');
  const { gaz, tables } = await loadReference('local');
  const rows = normalizeAll((await readTable('Listings_History', { source: 'local' })).map(historyRowToRaw), gaz, now);
  const { reps } = postProcess(rows, now);
  const profiles = buildProfiles(tables, reps); setUniverse(reps);
  const inp = parseInputs({ income: 12000, school: 'HKBU', work: 'Science Park', vibe: 'Quiet', qol: 'Balanced', rentBudget: 3000, groceryBudget: 2500, household: 1, minBeds: 1, minSize: 100, priority: 'Both' });
  const dest = { school: await resolveDestination({ choice: 'HKBU' }, gaz, { allowNetwork: false }), work: await resolveDestination({ choice: 'Science Park' }, gaz, { allowNetwork: false }) };
  const r = recommend(inp, { listings: reps, profiles, gaz, dest, now });
  const maxRent = Math.max(...r.areas.flatMap(a => a.listings.map(l => l.rent_hkd)));
  assert.ok(maxRent <= 3000 * 3, `max rent ${maxRent} should stay within 3x budget`);
});

test('Ricacorp card text: room count, ad date, title cleanup, area', async () => {
  const { SITES } = await import('../src/sites/sites.js');
  const rica = SITES.find(s => s.key === 'ricacorp');
  const text = 'OCEAN PRIDE PHASE 3 - Tower 81Rooms1Living Room(s) Very High Floor Zone Flat CLive ChatBuilding Age8 YearsSaleable391sq.ft.@ $61Advertisment Date18/11/2026|Property No. CI95000365 $24,000';
  assert.equal(rica.cleanTitle(text), 'OCEAN PRIDE PHASE 3 - Tower 8');
  assert.equal(parseBedrooms({ title: text }).beds, 1);
  assert.deepEqual(parsePosted('18/11/2026'), { at: '2026-11-18 12:00', precision: 'day' });
  assert.equal(parseArea({ text }).est, 391);
  assert.equal(rica.idFrom('https://www.ricacorp.com/en-hk/property/detail/tsuen-wan-west-hma-ocean-pride-phase-3-tower-8-ci95000365-5-en'), 'CI95000365');
});
