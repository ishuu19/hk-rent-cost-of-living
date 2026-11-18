// GET /api/cron/scrape/<site>   (one Vercel cron per site, see vercel.json)
import { isCron, hasKey, param, send } from '../../_auth.js';
import { scrapeOne } from '../../../src/jobs/vercelJobs.js';
import { notify, esc } from '../../../src/core/notify.js';

export default async function handler(req, res) {
  if (!isCron(req) && !hasKey(req, 'ADMIN_KEY')) return send(res, 401, { error: 'unauthorized' });
  const site = req.query?.site || new URL(req.url, 'http://x').pathname.split('/').filter(Boolean).pop();
  try {
    send(res, 200, await scrapeOne(site, { force: param(req, 'force') === '1' && hasKey(req, 'ADMIN_KEY') }));
  } catch (e) {
    await notify(`❌ Scrape job for <b>${esc(site)}</b> crashed: ${esc(e.message).slice(0, 300)}`);
    send(res, 500, { error: e.message });
  }
}
