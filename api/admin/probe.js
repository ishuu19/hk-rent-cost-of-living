// GET /api/admin/probe?key=<ADMIN_KEY>&site=<key>   — Phase-1 check FROM VERCEL'S NETWORK (what the cron will see).
import { hasKey, param, send } from '../_auth.js';
import { SITES } from '../../src/sites/sites.js';
import { getRobots, isAllowed, politeGet } from '../../src/core/http.js';
import { extractCards, embeddedJson } from '../../src/sites/extract.js';

export default async function handler(req, res) {
  if (!hasKey(req, 'ADMIN_KEY')) return send(res, 401, { error: 'unauthorized' });
  const s = SITES.find(x => x.key === param(req, 'site'));
  if (!s) return send(res, 400, { error: 'site=?', sites: SITES.map(x => x.key) });
  if (s.custom && !param(req, 'url')) {   // Midland / Centaline: run the real scraper on a small slice
    const t0 = Date.now();
    try {
      const r = await s.custom({ shard: { k: 1, n: s.key === 'midland' ? 30 : 50 }, deadline: Date.now() + 120000 });
      const good = r.cards.filter(c => c.rent && (c.url || c.siteId));
      return send(res, 200, { site: s.name, mode: 'custom scraper, small slice', ms: Date.now() - t0, pages: r.pages, cards: r.cards.length, usable: good.length,
        error: r.error, sample: r.cards.slice(0, 3), verdict: good.length ? 'GO: scraper works from Vercel' : (r.error || 'NO CARDS') });
    } catch (e) { return send(res, 200, { site: s.name, error: String(e.message), verdict: /blocked/i.test(String(e)) ? 'SKIP: site blocks Vercel (do not bypass)' : 'ERROR' }); }
  }
  // optional: ?url=<page on the same site> to try another address, &links=1 to list the site's own links on that page
  let url = s.listUrl(1);
  const custom = param(req, 'url');
  if (custom) { const cu = new URL(custom); if (cu.origin.replace('://www.', '://') !== s.origin.replace('://www.', '://')) return send(res, 400, { error: 'url must be on ' + s.origin }); url = cu.href; }
  const u = new URL(url);
  const robots = await getRobots(s.origin);
  const out = { site: s.name, url, robots: { fetched: robots.fetched, status: robots.status, disallow: robots.disallow, crawlDelay: robots.crawlDelay }, allowed: isAllowed(robots, u.pathname + u.search) };
  if (out.allowed) {
    try {
      const r = await politeGet(url);
      const cards = extractCards(r.text, { origin: s.origin, source: s.name, detailRe: s.detailRe });
      Object.assign(out, { status: r.status, bytes: r.text.length, nextData: /__NEXT_DATA__/.test(r.text), jsonBlobs: embeddedJson(r.text).length,
        cards: cards.length, usable: cards.filter(c => c.url && c.rent).length, finalUrl: r.url, title: (r.text.match(/<title>([^<]*)/) || [])[1],
        sample: cards.slice(0, 3).map(({ areaText, cardText, ...c }) => ({ ...c, text: String(cardText || areaText || '').slice(0, 200) })),
        detailLinks: (r.text.match(/href="[^"]*(?:detail|property)[^"]*"/g) || []).slice(0, 5),
        links: param(req, 'links') ? [...new Set((r.text.match(/href=["']?[^"' >#]+/g) || []).map(h => h.replace(/^href=["']?/, '')).map(h => { try { return new URL(h, r.url).href; } catch { return null; } })
          .filter(h => h && new URL(h).hostname.replace(/^www\./, '') === u.hostname.replace(/^www\./, '') && !/\.(css|js|png|jpg|svg|ico|webp|woff2?)(\?|$)/i.test(h)))].slice(0, 120) : undefined,
        around: param(req, 'around') ? (() => { const i = r.text.search(new RegExp(param(req, 'around'))); return i < 0 ? null : r.text.slice(Math.max(0, i - 300), i + Math.min(30000, Number(param(req, 'len')) || 2500)).replace(/<!--\[?-->|<!--\]-->|<!---->| data-v-[0-9a-f]{8}/g, ''); })() : undefined,
        textSample: param(req, 'links') ? r.text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 1500) : undefined, 
        verdict: cards.filter(c => c.url && c.rent).length >= 5 ? 'GO: set verified: true in src/sites/sites.js' : 'NO USABLE CARDS: adjust listUrl/detailRe (see sample/detailLinks)' });
    } catch (e) { Object.assign(out, { error: String(e.message), verdict: /blocked/i.test(String(e)) ? 'SKIP: site blocks us (do not bypass)' : 'ERROR' }); }
  } else out.verdict = 'SKIP: robots.txt disallows the list page';
  send(res, 200, out);
}
