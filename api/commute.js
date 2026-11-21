// GET /api/commute?key=<COMMUTE_KEY>  — called by the Apps Script auto-run (apps-script/CommuteAuto.gs). Also callable by the Vercel cron (CRON_SECRET).
import { hasKey, isCron, send } from './_auth.js';
import { runCommute, LAYOUT, TAB } from '../src/jobs/commute.js';
import { writeRange } from '../src/sheets/client.js';

const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const page = (title, body) => `<html><body style="font-family:Arial;padding:24px"><h2>${title}</h2><p>${esc(body)}</p><p>Close this tab and go back to the sheet.</p></body></html>`;

export default async function handler(req, res) {
  if (!hasKey(req, 'COMMUTE_KEY') && !isCron(req)) return send(res, 401, '<p>Wrong or missing key.</p>');
  try {
    const r = await runCommute();
    send(res, r.ok ? 200 : 422, page(r.ok ? 'Commute check done' : 'Commute check needs attention', [r.message, ...(r.failures || [])].join(' ')));
  } catch (e) {
    console.error('commute failed:', e.stack || e.message);
    try { await writeRange(`'${TAB}'!${LAYOUT.statusCell}`, [[`Commute error: ${String(e.message).slice(0, 200)}`]]); } catch { /* the sheet itself may be the problem */ }
    send(res, 500, page('Commute check failed', e.message));
  }
}
