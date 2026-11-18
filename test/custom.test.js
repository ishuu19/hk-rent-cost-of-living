// Midland (JSON feed) and Centaline (HTML cards) scrapers, against saved pages from the working repo + a stubbed feed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CONFIG } from '../src/config.js';
import { parseCentalineCards, scrapeMidland, shardOf } from '../src/sites/custom.js';
import { normalize } from '../src/clean/normalize.js';
import { Gazetteer } from '../src/clean/district.js';
import { readTable } from '../src/sheets/client.js';

CONFIG.minDelayMs = 0;

test('Centaline: 24 cards from a real saved list page, districts resolve from the card area', async () => {
  const cards = parseCentalineCards(fs.readFileSync('test/fixtures/centaline/list-page.html', 'utf8'), 'HMA001');
  assert.equal(cards.length, 24);
  assert.equal(cards[0].uid, 'CEN-CZE092');
  const gaz = new Gazetteer(await readTable('Map_Neighbourhood', { source: 'local' }));
  const rows = cards.flatMap(c => normalize(c, gaz, new Date()));
  assert.ok(rows.filter(r => r.district).length >= 20, 'most cards get a district');
  const taiWai = rows.find(r => r.neighbourhood === 'Tai Wai');
  assert.equal(taiWai?.district, 'Sha Tin');            // card area beats the page's hmas id
  assert.equal(rows[0].rent_hkd, 14000);
  assert.equal(rows[0].area_sqft_est, 412);
});

test('Midland: token from the real page, then the JSON feed (stubbed), mapped to cards', async () => {
  const page = fs.readFileSync('test/fixtures/midland/list-page.html', 'utf8');
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url); calls.push(u);
    if (u.endsWith('/robots.txt')) return new Response('', { status: 404 });
    if (u.startsWith('https://www.midland.com.hk/en/list/rent')) return new Response(page);
    if (u.startsWith('https://data.midland.com.hk/')) {
      assert.match(opts.headers.authorization, /^Bearer eyJ/);
      const pg = Number(new URL(u).searchParams.get('page'));
      const result = pg === 1 ? [{ serial_no: 'M1', rent: 18000, net_area: 450, bedroom: 2, bathroom: 1,
        location: { lat: 22.2807, lon: 114.1720 }, int_sm_district: { id: '130ND10006', name: 'Mid-Levels Central' },
        estate: { name: 'Convention Plaza' }, building: { name: 'Apartment Tower' }, update_date: '2026-11-18T09:30:00',
        url_desc: 'https://www.midland.com.hk/en/property/x-M1', misc: { rent: [{ name: 'Furnished' }] } }] : [];
      return new Response(JSON.stringify({ result, count: 1 }), { headers: { 'content-type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
  try {
    const r = await scrapeMidland({ shard: { k: 1, n: 67 }, deadline: Date.now() + 60000 });
    assert.equal(r.cards.length, 1);
    assert.equal(r.cards[0].uid, 'MID-M1');
    assert.equal(r.cards[0].hoodId, 'MID-130ND10006');
    assert.equal(r.cards[0].posted, '2026-11-18 09:30');
    const gaz = new Gazetteer(await readTable('Map_Neighbourhood', { source: 'local' }));
    const [row] = normalize(r.cards[0], gaz, new Date());
    assert.equal(row.district, 'Wan Chai');               // Convention Plaza is in Wan Chai (matches the working repo's building map)
    assert.equal(row.furnished, 'yes');
  } finally { globalThis.fetch = realFetch; }
});

test('sharding splits ids without overlap', () => {
  const ids = Array.from({ length: 7 }, (_, i) => i);
  assert.deepEqual([...shardOf(ids, { k: 1, n: 2 }), ...shardOf(ids, { k: 2, n: 2 })].sort(), ids);
});
