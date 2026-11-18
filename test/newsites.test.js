import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUhomesCards, parseYouhouseCards } from '../src/sites/custom.js';

const UH = `<a class="house-card cv-house-card list cv-auto" href="/hk/hongkong/detail-apartments-1507058" target="_blank" data-house-id="1507058" data-module="property_listing_page_list"><div class="img-box"><img alt="x"></div><div class="house-card-info"><h2 class="title ellipsis2" title="The Grand Blossom  whole rental">The Grand Blossom  whole rental</h2><div class="location">123 Bulkeley Street, Hong Kong(China)</div><div class="tags"><span class="item" style="a"><i class="mfont"></i> Verified</span><span class="item" style="b"> Gym</span></div></div><div class="price-box">From <span class="original-price"></span> <div><span class="current-price">HK$28,000</span>/month</div></div><div class="btn">Enquire</div></div></a><span></span>`;

test('uhomes card parser', () => {
  const [c] = parseUhomesCards('<div>' + UH + UH.replace(/1507058/g, '1') + '</div>');
  assert.equal(c.uid, 'UH-1507058');
  assert.equal(c.rent, '28,000');
  assert.equal(c.url, 'https://en.uhomes.com/hk/hongkong/detail-apartments-1507058');
  assert.match(c.title, /Grand Blossom.*Bulkeley Street/);
  assert.equal(c.section, 'student');
  assert.equal(parseUhomesCards(UH + UH).length, 2);
});

const YH = `<article class="listing-card group flex"
          data-district="Yau Tsim Mong" data-rent="7800" data-type="Shared room" data-lease="long">
  <span>Shared room</span><p>编号 YH-0731</p>
  <h3 class="mt-1.5 font-display">Prince Edward · Cherry Court</h3>
  <p><svg></svg><span>3 min walk from MTR Prince Edward</span></p>
  <span>HK$7,800</span>
  <dl><div><dt>面积</dt><dd class="x">approx. 120 sq ft</dd></div><div><dt>租期</dt><dd class="x">12-month tenancy</dd></div></dl>
  <button type="button" data-listing-code="YH-0731" class="btn-dark">微信咨询这套</button>
</article>
<article class="listing-card group" data-district="Wan Chai / Central &amp; Western" data-rent="16500" data-type="Whole 1-bed flat" data-lease="long">
  <h3>Wan Chai · Star Street</h3><dl><div><dd>approx. 300 sq ft</dd></div></dl><button data-listing-code="YH-0800">x</button></article>`;

test('YouHouse card parser', () => {
  const [a, b] = parseYouhouseCards(YH);
  assert.equal(a.uid, 'YH-0731');
  assert.equal(a.rent, '7800');
  assert.equal(a.saleable, '120');
  assert.equal(a.district, 'Yau Tsim Mong');
  assert.equal(a.bedrooms, 1);
  assert.equal(a.section, 'coliving');
  assert.equal(b.bedrooms, 1);
  assert.equal(b.district, null);
  assert.equal(b.neighbourhood, 'Wan Chai');
});

import { hasBlocking } from '../src/clean/normalize.js';
test('offices and shops never reach the Finder', () => {
  assert.equal(hasBlocking({ url: 'https://www.28hse.com/en/rent/office/property-4103815', quality_flags: '' }), true);
  assert.equal(hasBlocking({ url: 'https://www.28hse.com/en/rent/apartment/property-4070912', quality_flags: '' }), false);
});

import { assignCanonical } from '../src/clean/dedupe.js';
test('same-site repost without size is merged', () => {
  const rows = [
    { uid: 'A', source: '28hse', district: 'Kwun Tong', estate: 'hoi chu mansion', title: 'Hoi Chu Mansion suite', rent_hkd: 3800, area_sqft_est: null, bedrooms: 1, first_seen_at: '1' },
    { uid: 'B', source: '28hse', district: 'Kwun Tong', estate: 'hoi chu mansion', title: 'Hoi Chu Mansion suite', rent_hkd: 3800, area_sqft_est: null, bedrooms: 1, first_seen_at: '2' },
  ];
  rows.forEach(r => { r.canonical_id = r.uid; });
  assert.equal(assignCanonical(rows), 1);
  assert.equal(rows[1].canonical_id, 'A');
});
