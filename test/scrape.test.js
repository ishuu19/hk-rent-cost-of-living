// The cron scrape path (scrapeOne -> runSite -> normalise -> Postgres -> alerts) with a stubbed network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { PGlite } from '@electric-sql/pglite';
import * as pg from '../src/core/pg.js';
import { useFakeSheets } from '../src/sheets/client.js';
import { CONFIG } from '../src/config.js';

CONFIG.minDelayMs = 0;
fs.writeFileSync('/tmp/hkhf-not-a-dir', 'x');
CONFIG.rawDir = '/tmp/hkhf-not-a-dir/raw';        // parent is a file -> mkdir fails -> raw capture must fail silently
process.env.TELEGRAM_BOT_TOKEN = 't'; process.env.TELEGRAM_CHAT_ID = 'c';

const sent = [];
let page = () => '';
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url?.url ?? url);
  if (!/^https?:/.test(u)) return realFetch(url, opts);       // PGlite loads its wasm through fetch(file://...)
  if (u.includes('api.telegram.org')) { sent.push(JSON.parse(opts.body).text); return new Response('{}', { status: 200 }); }
  if (u.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow: /private/\n', { status: 200 });
  const p = Number(new URL(u).searchParams.get('page') || 1);
  return new Response(page(p), { status: 200, headers: { 'content-type': 'text/html' } });
};

const cards = n => `<ul>${Array.from({ length: n }, (_, i) =>
  `<li><a href="/en-hk/property/detail/mong-kok-hma-test-building-cm9${String(1000000 + i)}-5-en">TEST BUILDING ${i}</a>
   <span>HK$${(9000 + i * 100).toLocaleString('en-US')}</span><span>Saleable ${300 + i} ft²</span><span>Mong Kok</span><span>${i + 1} hours ago</span></li>`).join('')}</ul>`;

function fakeSheets() {
  const tabs = new Map();
  const num = v => (v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v); // real Sheets API returns numbers (UNFORMATTED_VALUE)
  for (const f of fs.readdirSync('data/raw_sheets')) tabs.set(f.replace(/\.csv$/, ''), parse(fs.readFileSync(path.join('data/raw_sheets', f), 'utf8'), { relax_column_count: true }).map((r, i) => (i ? r.map(num) : r)));
  return { readTable: async t => { const [h, ...r] = tabs.get(t) || [[]]; return r.map(x => Object.fromEntries(h.map((k, i) => [k, x[i] ?? '']))); },
    readRange: async () => [], writeTable: async () => {}, writeRange: async () => {}, appendRows: async () => {} };
}

test('scrapeOne: stores listings, survives read-only raw dir, alerts on block and on zero cards', async () => {
  const db = new PGlite(); pg.usePg((t, p) => db.query(t, p));
  useFakeSheets(fakeSheets());
  const { scrapeOne } = await import('../src/jobs/vercelJobs.js');

  page = p => (p === 1 ? cards(8) : cards(8));                // page 2 repeats -> end of list
  const ok = await scrapeOne('ricacorp', { force: true });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.cards, 8);
  assert.equal(ok.inserted, 8);
  const rows = (await db.query("SELECT * FROM listings WHERE source = 'ricacorp'")).rows;
  assert.equal(rows.length, 8);
  assert.equal(rows[0].district, 'Yau Tsim Mong');
  assert.equal(rows[0].rent_hkd, 9000);
  assert.ok(rows[0].posted_at);

  sent.length = 0;
  page = () => '<html><head><title>Just a moment...</title></head><body>cf-chl-widget</body></html>';
  const blocked = await scrapeOne('centaline', { force: true });
  assert.equal(blocked.status, 'failed');
  assert.match(sent.join('\n'), /blocked the scraper today/);
  assert.match(sent.join('\n'), /does not attempt CAPTCHAs/);

  sent.length = 0;
  page = () => '<html><body><p>No results</p></body></html>';
  const empty = await scrapeOne('squarefoot', { force: true });
  assert.equal(empty.cards, 0);
  assert.equal(empty.deactivated, 0);
  assert.match(sent.join('\n'), /returned 0 listings/);

  assert.match((await scrapeOne('28hse')).skipped, /blocked/);       // blocked sites are never requested
  assert.match((await scrapeOne('flatio')).skipped, /blocked/);       // robots-disallowed listing feed
});
