// GET /api/admin/telegram-test?key=<ADMIN_KEY>   — sends a test alert.
import { hasKey, send } from '../_auth.js';
import { notify } from '../../src/core/notify.js';
export default async function handler(req, res) {
  if (!hasKey(req, 'ADMIN_KEY')) return send(res, 401, { error: 'unauthorized' });
  send(res, 200, { sent: await notify('✅ HK Home Finder: Telegram alerts are working.') });
}
