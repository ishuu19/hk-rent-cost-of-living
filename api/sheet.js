// GET /api/sheet  -> what the Google Sheet's Finder shows now.   POST /api/sheet {inputs} -> writes the inputs into the sheet, returns the recalculated results.
import { send } from './_auth.js';
import { readFinder, runFinder } from '../src/web/sheetFinder.js';

const hits = new Map();
const limited = (ip, max, windowMs) => { const now = Date.now(), v = (hits.get(ip) || []).filter(t => now - t < windowMs); v.push(now); hits.set(ip, v); return v.length > max; };
async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const text = typeof req.body === 'string' ? req.body : await new Promise(r => { let s = ''; req.on('data', c => { s += c; if (s.length > 20000) req.destroy(); }); req.on('end', () => r(s)); });
  return JSON.parse(text || '{}');
}
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  try {
    if (req.method === 'GET') return send(res, 200, await readFinder());
    if (req.method !== 'POST') return send(res, 405, { error: 'GET or POST only' });
    if (limited(ip, 60, 3600e3)) return send(res, 429, { error: 'Too many searches. Try again in an hour.' });
    send(res, 200, await runFinder(await readBody(req)));
  } catch (e) {
    console.error('sheet finder failed:', e.stack || e.message);
    send(res, 500, { error: 'Could not reach the sheet. Please try again in a minute.' });
  }
}
