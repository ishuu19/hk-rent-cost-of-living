import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCards } from '../src/sites/extract.js';
import { parseRobots, isAllowed } from '../src/core/http.js';

const cfg = { origin: 'https://www.example.hk', source: 'Example', detailRe: /\/rent\/property-\d+/ };

test('anchor cards from server-rendered HTML', () => {
  const html = `<ul>
    <li class="card"><a href="/rent/property-111">Tai Hing Building</a><span>HK$6,500</span><span>Saleable 654 ft²</span><span>3 hours ago</span></li>
    <li class="card"><a href="/rent/property-222">Park Island</a><div>$17,000 · 2 beds · 480 sq ft</div></li>
    <li><a href="/about">About</a></li></ul>`;
  const cards = extractCards(html, cfg);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].url, 'https://www.example.hk/rent/property-111');
  assert.match(cards[0].rent, /6,500/);
  assert.equal(cards[0].posted, '3 hours ago');
});

test('listings inside __NEXT_DATA__', () => {
  const data = { props: { pageProps: { list: [
    { id: 9, name: 'Le Mont', rentPrice: 13500, saleableArea: 319, bedroom: 1, district: 'Tai Po', url: '/rent/property-9', updatedAt: '2026-11-18 08:00' },
    { id: 10, name: 'Tivoli', rentPrice: 26000, saleableArea: 706, bedroom: 3, url: '/rent/property-10' },
  ] } } };
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`;
  const cards = extractCards(html, cfg);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].rent, 13500);
  assert.equal(cards[0].saleable, 319);
  assert.equal(cards[0].bedrooms, 1);
  assert.equal(cards[0].url, 'https://www.example.hk/rent/property-9');
});

test('robots parsing', () => {
  const r = parseRobots('User-agent: *\nDisallow: /centanetapi/api/\nAllow: /findproperty/\nCrawl-delay: 2\n');
  assert.equal(isAllowed(r, '/findproperty/en/list/rent?page=1'), true);
  assert.equal(isAllowed(r, '/centanetapi/api/Post/Search'), false);
  assert.equal(r.crawlDelay, 2);
});
