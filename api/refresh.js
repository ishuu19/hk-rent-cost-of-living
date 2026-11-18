// GET|POST /api/refresh?key=<INGEST_KEY>  — the extension calls this about a minute after your last send,
// so listings you collected show up in the Backend sheet and the Finder without waiting for the nightly run.
import { send } from './_auth.js';
import { refreshSheets } from '../src/jobs/vercelJobs.js';
export default async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  const key = url.searchParams.get('key') || req.headers['x-ingest-key'];
  if (!process.env.INGEST_KEY || key !== process.env.INGEST_KEY) return send(res, 401, { error: 'wrong collect key' });
  try { send(res, 200, await refreshSheets()); }
  catch (e) { send(res, 500, { error: e.message }); }
}
