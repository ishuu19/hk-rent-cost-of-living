// Public website API.  GET /api/finder?meta=1  -> dropdown lists.   POST /api/finder {inputs..., commute?: true}  -> ranked areas, listings, evidence.
import { send } from './_auth.js';
import { analyse, loadData, meta, computeCommute } from '../src/web/finder.js';
import { readFinder, runFinder, refreshCommute } from '../src/web/sheetFinder.js';

const hits = new Map();               // ip -> [timestamps]; in memory, per warm function instance (a soft limit, not a guarantee)
const limited = (ip, max, windowMs) => { const now = Date.now(), v = (hits.get(ip) || []).filter(t => now - t < windowMs); v.push(now); hits.set(ip, v); return v.length > max; };
const commuteCache = new Map();       // inputs -> { at, value }; saves Routes API requests when the same trip is asked again

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const text = typeof req.body === 'string' ? req.body : await new Promise(r => { let s = ''; req.on('data', c => { s += c; if (s.length > 20000) req.destroy(); }); req.on('end', () => r(s)); });
  return JSON.parse(text || '{}');
}
const clip = (v, n = 80) => String(v ?? '').slice(0, n);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  try {
    if (new URL(req.url, 'http://x').searchParams.get('sheet')) {         // ?sheet=1: the Google Sheet's own Finder results (the site's main view)
      if (req.method === 'GET') return send(res, 200, await readFinder());
      if (req.method !== 'POST') return send(res, 405, { error: 'GET or POST only' });
      if (limited(ip, 60, 3600e3)) return send(res, 429, { error: 'Too many searches. Try again in an hour.' });
      if (new URL(req.url, 'http://x').searchParams.get('commute')) {      // fill the live Google Maps routes for the current areas
        if (limited(`c:${ip}`, 20, 3600e3)) return send(res, 429, { error: 'Live routes are limited to 20 refreshes an hour.' });
        return send(res, 200, await refreshCommute());
      }
      return send(res, 200, await runFinder(await readBody(req)));
    }
    if (req.method === 'GET') return send(res, 200, meta(await loadData()));
    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
    if (limited(ip, 40, 3600e3)) return send(res, 429, { error: 'Too many searches from this connection. Try again in an hour.' });
    const b = await readBody(req);
    const raw = {
      name: clip(b.name, 40), income: b.income, school: clip(b.school), schoolCustom: clip(b.schoolCustom), work: clip(b.work), workCustom: clip(b.workCustom),
      vibe: b.vibe, qol: b.qol, rentBudget: b.rentBudget, groceryBudget: b.groceryBudget, household: b.household, minBeds: b.minBeds, minSize: b.minSize, priority: b.priority,
    };
    const data = await loadData();
    const out = await analyse(raw, data);
    out.commute = null;
    if (b.commute && process.env.GOOGLE_MAPS_API_KEY && out.destinations.work && out.destinations.school) {
      const args = { work: raw.work || raw.workCustom, school: raw.school || raw.schoolCustom, areas: out.areas.map(a => a.district), mode: clip(b.mode, 20), workTime: clip(b.workTime, 8) || '08:30', schoolTime: clip(b.schoolTime, 8) || '08:00' };
      const ck = JSON.stringify(args), hit = commuteCache.get(ck);
      if (hit && Date.now() - hit.at < 6 * 3600e3) out.commute = hit.value;
      else if (limited(`c:${ip}`, 8, 3600e3)) out.commute = { error: 'Live transit times are limited to 8 searches an hour. Try again later.' };
      else {
        try {
          const c = await computeCommute(args), plain = t => (t.error ? { label: t.label, error: 'unavailable' } : t);   // no raw API messages on a public page
          out.commute = { ...c, w2h: c.w2h.map(plain), w2s: c.w2s.map(plain), s2h: c.s2h.map(plain), failures: c.failures.map(() => 'trip could not be routed') };
          commuteCache.set(ck, { at: Date.now(), value: out.commute });
        }
        catch (e) { out.commute = { error: 'Transit times are not available right now.' }; console.error('commute failed:', e.message); }
      }
    }
    send(res, 200, out);
  } catch (e) {
    console.error('finder failed:', e.stack || e.message);
    send(res, 500, { error: 'The finder could not run. Please try again in a minute.' });
  }
}
