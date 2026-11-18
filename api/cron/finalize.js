// GET /api/cron/finalize   (daily, after the site crons)
import { isCron, hasKey, send } from '../_auth.js';
import { finalize } from '../../src/jobs/vercelJobs.js';
import { notify, esc } from '../../src/core/notify.js';

export default async function handler(req, res) {
  if (!isCron(req) && !hasKey(req, 'ADMIN_KEY')) return send(res, 401, { error: 'unauthorized' });
  try { send(res, 200, await finalize()); }
  catch (e) { await notify(`❌ Daily finalize crashed: ${esc(e.message).slice(0, 300)}`); send(res, 500, { error: e.message }); }
}
