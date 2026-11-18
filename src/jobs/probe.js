// Phase-1 site probe. For each site: robots.txt, first list page status, rendering hints, cards found.
// Writes docs/SITE_PROBES.md and saves page 1 to test/fixtures/<site>/ so parsers can be tuned offline.
// Usage: npm run probe [-- ricacorp 28hse]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../config.js';
import { SITES } from '../sites/sites.js';
import { getRobots, isAllowed, politeGet } from '../core/http.js';
import { extractCards, embeddedJson } from '../sites/extract.js';

const only = process.argv.slice(2);
const rows = [];
for (const s of SITES.filter(x => !only.length || only.includes(x.key))) {
  const url = s.listUrl(1);
  const u = new URL(url);
  const robots = await getRobots(s.origin);
  const allowed = isAllowed(robots, u.pathname + u.search);
  const rec = { site: s.name, url, robots: robots.fetched ? `ok (${robots.disallow.length} disallow rules${robots.crawlDelay ? `, crawl-delay ${robots.crawlDelay}` : ''})` : `not fetched (${robots.status ?? robots.error})`, allowed };
  if (allowed) {
    try {
      const r = await politeGet(url);
      const blobs = embeddedJson(r.text);
      const cards = extractCards(r.text, { origin: s.origin, source: s.name, detailRe: s.detailRe });
      const dir = path.join(ROOT, 'test', 'fixtures', s.key);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'list-page-1.html'), r.text);
      Object.assign(rec, {
        status: r.status, bytes: r.text.length,
        nextData: /__NEXT_DATA__/.test(r.text), nuxt: /__NUXT__/.test(r.text), jsonLd: (r.text.match(/application\/ld\+json/g) || []).length,
        jsonBlobs: blobs.length, cards: cards.length,
        withRent: cards.filter(c => c.rent).length, withArea: cards.filter(c => c.saleable || /ft|呎|m²/.test(c.areaText || '')).length,
        withDate: cards.filter(c => c.posted).length,
        sample: cards[0] ? `${cards[0].title?.slice(0, 40)} | ${cards[0].rent} | ${cards[0].url}` : '',
        verdict: cards.length >= 5 ? 'GO (html)' : (r.text.length < 30000 || /id="__next"|id="app"/.test(r.text)) ? 'LIKELY JS-RENDERED -> try mode: browser' : 'CHECK SELECTORS',
      });
    } catch (e) { Object.assign(rec, { error: String(e.message || e), verdict: /BLOCKED|blocked/.test(String(e)) ? 'SKIP (blocked - do not bypass)' : 'ERROR' }); }
  } else rec.verdict = 'SKIP (robots.txt disallows list page)';
  rows.push(rec);
  console.log(rec);
}

const cols = ['site', 'verdict', 'robots', 'allowed', 'status', 'bytes', 'nextData', 'jsonLd', 'cards', 'withRent', 'withArea', 'withDate', 'sample', 'error', 'url'];
const md = [`# Site probes (${new Date().toISOString()})`, '', `| ${cols.join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`,
  ...rows.map(r => `| ${cols.map(c => String(r[c] ?? '').replace(/\|/g, '/')).join(' | ')} |`),
  '', 'Next: open test/fixtures/<site>/list-page-1.html, fix listUrl/detailRe/mode in src/sites/sites.js, set verified: true.'].join('\n');
fs.writeFileSync(path.join(ROOT, 'docs', 'SITE_PROBES.md'), md);
console.log('\nWrote docs/SITE_PROBES.md');
