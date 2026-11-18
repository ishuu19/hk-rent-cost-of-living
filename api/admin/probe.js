// GET /api/admin/probe?key=<ADMIN_KEY>&site=<key>   — Phase-1 check FROM VERCEL'S NETWORK (what the cron will see).
import { hasKey, param, send } from '../_auth.js';
import { SITES } from '../../src/sites/sites.js';
import { getRobots, isAllowed, politeGet } from '../../src/core/http.js';
import { extractCards, embeddedJson } from '../../src/sites/extract.js';

export default async function handler(req, res) {
  if (!hasKey(req, 'ADMIN_KEY')) return send(res, 401, { error: 'unauthorized' });
  const s = SITES.find(x => x.key === param(req, 'site'));
  if (!s) return send(res, 400, { error: 'site=?', sites: SITES.map(x => x.key) });
  const url = s.listUrl(1), u = new URL(url);
  const robots = await getRobots(s.origin);
  const out = { site: s.name, url, robots: { fetched: robots.fetched, status: robots.status, disallow: robots.disallow, crawlDelay: robots.crawlDelay }, allowed: isAllowed(robots, u.pathname + u.search) };
  if (out.allowed) {
    try {
      const r = await politeGet(url);
      const cards = extractCards(r.text, { origin: s.origin, source: s.name, detailRe: s.detailRe });
      Object.assign(out, { status: r.status, bytes: r.text.length, nextData: /__NEXT_DATA__/.test(r.text), jsonBlobs: embeddedJson(r.text).length,
        cards: cards.length, sample: cards.slice(0, 3), htmlHead: r.text.slice(0, 1500),
        verdict: cards.length >= 5 ? 'GO: set verified: true in src/sites/sites.js' : 'NO CARDS: adjust listUrl/detailRe (see htmlHead/sample)' });
    } catch (e) { Object.assign(out, { error: String(e.message), verdict: /blocked/i.test(String(e)) ? 'SKIP: site blocks us (do not bypass)' : 'ERROR' }); }
  } else out.verdict = 'SKIP: robots.txt disallows the list page';
  send(res, 200, out);
}
