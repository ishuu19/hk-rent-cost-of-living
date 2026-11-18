// GET /api/rescore?key=<RESCORE_KEY>   — linked from the Finder ("Recalculate"). Re-scores and shows a small page.
import { hasKey, send } from './_auth.js';
import { rescoreNow } from '../src/jobs/vercelJobs.js';

export default async function handler(req, res) {
  if (!hasKey(req, 'RESCORE_KEY')) return send(res, 401, '<p>Wrong or missing key.</p>');
  try {
    const r = await rescoreNow();
    send(res, 200, `<html><body style="font-family:Arial;padding:24px"><h2>Finder updated</h2>
      <p>Top areas: <b>${r.areas.map(a => a.district).join(', ')}</b> (${r.eligibleTotal} matching listings).</p>
      <p>${r.warnings.join(' ')}</p><p>Close this tab and go back to the sheet.</p></body></html>`);
  } catch (e) { send(res, 500, `<p>Failed: ${String(e.message).replace(/</g, '&lt;')}</p>`); }
}
