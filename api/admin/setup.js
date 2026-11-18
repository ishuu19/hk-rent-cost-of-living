// GET /api/admin/setup?key=<ADMIN_KEY>   — one-time: create tables, import Listings_History, fill Backend tabs.
import { hasKey, send } from '../_auth.js';
import { setup } from '../../src/jobs/vercelJobs.js';
export default async function handler(req, res) {
  if (!hasKey(req, 'ADMIN_KEY')) return send(res, 401, { error: 'unauthorized' });
  try { send(res, 200, await setup()); } catch (e) { send(res, 500, { error: e.message, stack: e.stack?.split('\n').slice(0, 5) }); }
}
