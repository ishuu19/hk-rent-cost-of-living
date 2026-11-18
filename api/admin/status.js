// GET /api/admin/status?key=<ADMIN_KEY>  — recent runs (incl. extension sends) and active listings per site.
import { hasKey, send } from '../_auth.js';
import * as pg from '../../src/core/pg.js';
export default async function handler(req, res) {
  if (!hasKey(req, 'ADMIN_KEY')) return send(res, 401, { error: 'unauthorized' });
  try { await pg.migrate(); send(res, 200, await pg.statusSummary()); }
  catch (e) { send(res, 500, { error: e.message }); }
}
