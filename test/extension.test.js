// Extension card reader: same pages as the bookmark, plus the fallback for unknown 28Hse layouts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseHTML } from 'linkedom';
// collect.js is a plain browser script (not a module); load it the way Chrome does.
const hkhfCollect = new Function(`${fs.readFileSync('extension/collect.js', 'utf8')}; return hkhfCollect;`)();

test('extension reads 28Hse cards with the known layout', () => {
  const { document } = parseHTML(`<div class="property_item"><div class="district_area"><a>Mong Kok</a></div>
    <a class="detail_page" href="/en/rent/apartment/property-123">Studio near MTR</a><span>HK$ 7,200</span><span>180 ft²</span><span>2 hours ago</span></div>`);
  const p = hkhfCollect(document, new URL('https://www.28hse.com/en/rent/a2'));
  assert.equal(p.cards.length, 1);
  assert.equal(p.cards[0].siteId, '123');
  assert.equal(p.cards[0].neighbourhood, 'Mong Kok');
});

test('extension falls back to listing links + HK$ when the card class changes', () => {
  const { document } = parseHTML(`<main><section class="new-card"><a href="/en/rent/apartment/property-555">Tai Koo flat</a>
    <p>HK$ 18,000</p><p>Saleable Area: 450 ft</p><p>2 Bedrooms</p><p>5 hours ago</p></section>
    <section class="new-card"><a href="/en/rent/apartment/property-556">Shek Tong Tsui room</a><p>HK$ 6,000</p></section></main>`);
  const p = hkhfCollect(document, new URL('https://www.28hse.com/en/rent/a1'));
  assert.equal(p.cards.length, 2);
  assert.deepEqual([p.cards[0].siteId, p.cards[0].rent, p.cards[0].saleable, p.cards[0].bedrooms, p.cards[0].posted], ['555', 'HK$ 18,000', '450', '2', '5 hours ago']);
});

const detectSrc = fs.readFileSync('extension/detect.js', 'utf8');
const D = new Function(`${detectSrc}; return { hkhfDetectTables, hkhfFindNext, hkhfFindTableAgain, hkhfSelectorFor, hkhfClickNext, hkhfGoNext };`)();

test('table detection finds the 24 listing cards on a real saved Centaline page', () => {
  const { document } = parseHTML(fs.readFileSync('test/fixtures/centaline/list-page.html', 'utf8'));
  const loc = new URL('https://hk.centanet.com/findproperty/en/list/rent');
  const tables = D.hkhfDetectTables(document, loc);
  assert.ok(tables.length >= 1);
  const best = tables.find(t => t.rows.length >= 20 && t.rows.length <= 30);
  assert.ok(best, `a ~24-row table among: ${tables.map(t => t.rows.length).join(',')}`);
  assert.ok(best.columns.length >= 3);
  assert.ok(best.columns.some(c => /link/.test(c)), 'has a link column');
  const again = D.hkhfFindTableAgain(document, loc, best.selector, best.rowSig);
  assert.equal(again.rows.length, best.rows.length);
});

test('generic list + next link', () => {
  const items = Array.from({ length: 6 }, (_, i) => `<li class="item"><a href="/p/${i}">Item ${i}</a><span class="price">$${i}00</span></li>`).join('');
  const { document } = parseHTML(`<html><body><nav><a href="/">Home</a><a href="/a">A</a></nav><ul class="results">${items}</ul><a class="page" href="?page=2">Next ›</a></body></html>`);
  const t = D.hkhfDetectTables(document, new URL('https://example.com/list'))[0];
  assert.equal(t.rows.length, 6);
  assert.deepEqual(t.columns.slice(0, 3), ['a link', 'a', 'price']);
  assert.equal(t.rows[2][0], 'https://example.com/p/2');
  assert.equal(D.hkhfFindNext(document, new URL('https://example.com/list')).href, 'https://example.com/list?page=2');
});

test('selected Next button is found again and clicked', () => {
  const { document } = parseHTML('<html><body><div class="pager"><button class="pg-btn">1</button><button class="pg-btn next-btn">Next</button></div></body></html>');
  globalThis.document = document;
  const btn = document.querySelector('.next-btn');
  const sel = D.hkhfSelectorFor(btn);
  assert.equal(sel.css, 'div.pager > button.pg-btn.next-btn');
  assert.equal(sel.text, 'Next');
  let clicked = 0; btn.click = () => { clicked++; };
  assert.equal(D.hkhfClickNext(document, new URL('https://example.com/'), sel), true);
  assert.equal(clicked, 1);
  btn.setAttribute('disabled', ''); btn.disabled = true;
  assert.equal(D.hkhfClickNext(document, new URL('https://example.com/'), sel), false);   // last page: disabled Next
  delete globalThis.document;
});

test('Next clicks the page control (keeps filters) instead of jumping to its href', () => {
  const { document } = parseHTML('<html><body><ul class="r"><li>a</li><li>b</li><li>c</li></ul><a class="nx" href="/en/rent/a1/page-2">Next</a></body></html>');
  const a = document.querySelector('.nx'); let clicked = 0; a.click = () => { clicked++; };
  globalThis.location = { assign: () => { throw new Error('should click, not navigate'); } };
  assert.equal(D.hkhfGoNext(document, new URL('https://www.28hse.com/en/rent/apartment?price=5000')), true);
  assert.equal(clicked, 1);
  delete globalThis.location;
});

test('28Hse fallback keeps the current URL and filters: /page-N+1', () => {
  const { document } = parseHTML('<html><body><p>no pager</p></body></html>');
  let went = ''; globalThis.location = { assign: u => { went = u; } };
  D.hkhfGoNext(document, new URL('https://www.28hse.com/en/rent/apartment/page-3?sortBy=new'));
  assert.equal(went, 'https://www.28hse.com/en/rent/apartment/page-4?sortBy=new');
  D.hkhfGoNext(document, new URL('https://www.28hse.com/en/rent/apartment'));
  assert.equal(went, 'https://www.28hse.com/en/rent/apartment/page-2');
  delete globalThis.location;
});

test('28Hse: monthly rent is not the per-sq-ft price; unknown card class still read by the link fallback', () => {
  const { document } = parseHTML(`<div class="property_item"><div class="district_area"><a>Kai Tak</a></div>
    <a class="detail_page" href="/en/rent/apartment/property-9001">Park Nova</a><span>HK$ 25/sq ft</span><span>HK$ 18,500</span>
    <span>Saleable Area: 520 ft²</span><span>2 Bedrooms</span><span>3 hours ago</span></div>
    <div class="other"><a href="/en/rent/apartment/property-9002">Studio</a><p>HK$ 9,800</p></div>`);
  const p = hkhfCollect(document, new URL('https://www.28hse.com/en/rent/a1'));
  assert.deepEqual(p.cards.map(c => [c.siteId, c.rent, c.saleable, c.bedrooms]), [['9001', 'HK$ 18,500', '520', '2'], ['9002', 'HK$ 9,800', '', '0']]);
});
