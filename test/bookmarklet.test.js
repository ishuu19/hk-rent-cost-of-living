// The "Send to Finder" bookmark: card extraction on 28Hse-style and Spacious-style pages, then ingest into Postgres.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseHTML } from 'linkedom';
import { parse } from 'csv-parse/sync';
import { PGlite } from '@electric-sql/pglite';
import * as pg from '../src/core/pg.js';
import { useFakeSheets } from '../src/sheets/client.js';

const src = fs.readFileSync('public/bookmarklet.js', 'utf8');
const hkhfCollect = new Function('window', `${src}; return hkhfCollect;`)({ __HKHF_TEST__: true });

const HSE = `<html><body>
 <div class="property_item"><div class="header">Tai Kok Tsui<a class="detail_page" href="/en/rent/apartment/property-4077930">Bright 2-room suite near MTR</a></div>
   <div>HK$ 6,800</div><div>Saleable Area: 210 ft</div><div>1 Bedrooms</div><div>3 hours ago</div></div>
 <div class="property_item"><div class="district_area"><a href="/x">Mong Kok</a></div><a class="detail_page" href="/en/rent/apartment/property-4011871?ref=1">Mong Kok studio</a>
   <span>HK$ 7,200</span><span>180 ft²</span><span>2 days ago</span></div>
 <div class="property_item"><a href="https://i1.28hse.com/x.jpg">img</a></div>
</body></html>`;
const SPACIOUS = `<html><body><div class="cell--listings--row--card">
 <a class="GTM-tracking-listing-link" href="/en/hong-kong/27-central/111243--winner-building/15117821-2-beds-1-bath">x</a>
 <time datetime="2026-11-18 09:30:00 +0800"></time><span>HK$ 32,000</span><span>620 / 800 Sqft</span><span>Winner Building</span><span>Central</span><span>2 beds</span></div></body></html>`;

test('bookmark extracts 28Hse cards (and skips image links)', () => {
  const { document } = parseHTML(HSE);
  const p = hkhfCollect(document, new URL('https://www.28hse.com/en/rent/a2'));
  assert.equal(p.site, '28hse.com');
  assert.equal(p.cards.length, 2);
  assert.deepEqual([p.cards[0].siteId, p.cards[0].rent, p.cards[0].saleable, p.cards[0].bedrooms, p.cards[0].posted, p.cards[0].neighbourhood],
    ['4077930', 'HK$ 6,800', '210', '1', '3 hours ago', 'Tai Kok Tsui']);
  assert.equal(p.cards[1].url, 'https://www.28hse.com/en/rent/apartment/property-4011871');
  assert.equal(p.cards[1].neighbourhood, 'Mong Kok');
});

test('bookmark extracts Spacious cards with the exact posted time', () => {
  const { document } = parseHTML(SPACIOUS);
  const p = hkhfCollect(document, new URL('https://www.spacious.hk/en/hong-kong/for-rent'));
  assert.equal(p.cards.length, 1);
  assert.equal(p.cards[0].siteId, '15117821');
  assert.equal(p.cards[0].saleable, '620');
  assert.equal(p.cards[0].posted, '2026-11-18 09:30:00 +0800');
});

test('ingest stores bookmark cards, rejects foreign urls, keeps 28Hse ids compatible', async () => {
  const db = new PGlite(); pg.usePg((t, p) => db.query(t, p));
  const tabs = new Map();
  for (const f of fs.readdirSync('data/raw_sheets')) tabs.set(f.replace(/\.csv$/, ''), parse(fs.readFileSync(path.join('data/raw_sheets', f), 'utf8'), { relax_column_count: true }));
  useFakeSheets({ readTable: async t => { const [h, ...r] = tabs.get(t) || [[]]; return r.map(x => Object.fromEntries(h.map((k, i) => [k, x[i] ?? '']))); },
    readRange: async () => [], writeTable: async () => {}, writeRange: async () => {}, appendRows: async () => {} });
  const { ingestCards } = await import('../src/jobs/vercelJobs.js');
  const { document } = parseHTML(HSE);
  const payload = hkhfCollect(document, new URL('https://www.28hse.com/en/rent/a2'));
  payload.at = '2026-11-18T12:00:00Z';
  payload.cards.push({ ...payload.cards[0], url: 'https://evil.example/property-1', siteId: '1' });
  const r = await ingestCards(payload);
  assert.equal(r.received, 3);
  assert.equal(r.kept, 2);                 // foreign url dropped
  assert.equal(r.inserted, 2);
  assert.equal(r.newIn24h, 1);             // "3 hours ago" yes, "2 days ago" no
  const rows = (await db.query('SELECT uid, district, rent_hkd FROM listings ORDER BY uid')).rows;
  assert.deepEqual(rows.map(x => x.uid), ['HSE-4011871', 'HSE-4077930']);
  assert.equal(rows.find(x => x.uid === 'HSE-4077930').district, 'Yau Tsim Mong');
  await assert.rejects(ingestCards({ site: 'evil.example', cards: [] }), /not accepted/);
});

test('a card whose area name is a district still gets that district', async () => {
  const { Gazetteer } = await import('../src/clean/district.js');
  const g = new Gazetteer([{ neighbourhood: 'Tai Wai', district: 'Sha Tin', latitude: 22.37, longitude: 114.18 }]);
  assert.equal(g.resolve({ neighbourhood: 'Yuen Long', text: '' }).district, 'Yuen Long');
  assert.equal(g.resolve({ neighbourhood: 'Tuen Mun Town Centre', text: '' }).district, 'Tuen Mun');
});
