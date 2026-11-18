// POST /api/ingest  {key, site, page, at, cards[]}  — listings sent by the "Send to Finder" bookmark from your own browser.
import { send } from './_auth.js';
import { ingestCards } from '../src/jobs/vercelJobs.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  let body = req.body;
  if (!body || typeof body === 'string') {
    try { body = JSON.parse(body || await new Promise(r => { let s = ''; req.on('data', c => { s += c; }); req.on('end', () => r(s)); })); }
    catch { return send(res, 400, { error: 'bad JSON' }); }
  }
  const expected = process.env.INGEST_KEY;
  if (!expected || body.key !== expected) return send(res, 401, { error: 'wrong collect key' });
  try { send(res, 200, await ingestCards(body)); }
  catch (e) { send(res, 400, { error: e.message }); }
}
