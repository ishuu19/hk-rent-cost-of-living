// Daily job (cron 06:00 HKT): scrape -> normalise -> store -> dedupe/new-24h -> District_Profile -> Backend tabs -> re-score Finder.
// Usage: npm run daily [-- --sites ricacorp,28hse] [-- --dry-run]
import { SITES } from '../sites/sites.js';
import { runSite, closeBrowser } from '../sites/run.js';
import { openDb, upsertListings, markMissing, allActive, saveDerived, logRun, retireStale } from '../core/db.js';
import { loadReference, normalizeAll, postProcess, buildProfiles } from './pipeline.js';
import { publishBackend } from '../sheets/publish.js';
import { toHKTString } from '../clean/parse.js';
import { sourceKey } from '../clean/normalize.js';
import { rescoreFinder } from './rescore.js';
import { appendRows } from '../sheets/client.js';

const argv = process.argv.slice(2);
const only = (argv.find(a => a.startsWith('--sites=')) || '').replace('--sites=', '').split(',').filter(Boolean);
const dry = argv.includes('--dry-run');
// Unverified adapters are guesses; they only run when asked for by name or with --include-unverified.
const includeUnverified = argv.includes('--include-unverified');
const now = new Date();
const runId = toHKTString(now);

const db = openDb();
const { gaz, tables } = await loadReference(process.env.TABLE_SOURCE || 'sheet');
const log = [];

// Sites that already had a successful crawl with cards BEFORE this run (needed for the first-seen "new" rule).
const established = new Set(db.prepare(`SELECT DISTINCT site FROM runs WHERE status = 'ok' AND cards > 0 AND run_id < ?`).all(runId)
  .map(r => sourceKey(r.site)));

const selected = SITES.filter(s => (only.length ? only.includes(s.key) : (s.verified || includeUnverified)));
if (!selected.length) console.warn('No sites selected. Verify adapters with `npm run probe`, set verified: true, or pass --include-unverified / --sites=...');
for (const site of selected) {
  const started = toHKTString(new Date());
  const res = await runSite(site, { now });
  const rows = normalizeAll(res.cards, gaz, now);
  let stats = { inserted: 0, updated: 0 }, deactivated = 0;
  if (!res.error || rows.length) stats = upsertListings(db, rows);
  // Only a full, clean crawl that actually returned listings may mark unseen rows missing (a broken adapter returns 0).
  if (res.complete && rows.length > 0) deactivated = markMissing(db, rows[0].source, rows.map(r => r.uid));
  const rec = { run_id: runId, site: site.name, started_at: started, finished_at: toHKTString(new Date()),
    status: res.error ? (rows.length ? 'partial' : 'failed') : 'ok', pages: res.pages, cards: res.cards.length,
    new_24h: 0, errors: res.error };
  logRun(db, rec);
  log.push({ ...rec, inserted: stats.inserted, updated: stats.updated, deactivated, verified: site.verified });
  console.log(`[${site.name}] pages=${res.pages} cards=${res.cards.length} +${stats.inserted} ~${stats.updated} -${deactivated} ${res.error || ''}`);
}
await closeBrowser();

// retire rows not seen for 7 days, only for sites that scraped OK in this run
retireStale(db, Number(process.env.RETIRE_AFTER_DAYS || 7), log.filter(l => l.status === 'ok').map(l => sourceKey(l.site)), now);
// whole-set processing
const active = allActive(db);
const { reps, stats } = postProcess(active, now, established);
saveDerived(db, active);
const profiles = buildProfiles(tables, reps);
const newBySite = {};
for (const r of active) if (r.is_new_24h) newBySite[r.source] = (newBySite[r.source] || 0) + 1;
for (const l of log) l.new_24h = newBySite[l.site.toLowerCase()] ?? 0;
console.log('active', active.length, 'representatives', reps.length, stats);

// anomaly alerts (README §13): zero cards or >60% drop vs 7-day median
const alerts = [];
for (const l of log) {
  const hist = db.prepare(`SELECT cards FROM runs WHERE site = ? AND status = 'ok' ORDER BY run_id DESC LIMIT 8`).all(l.site).map(r => r.cards).slice(1);
  const med = hist.sort((a, b) => a - b)[Math.floor(hist.length / 2)];
  if (l.cards === 0) alerts.push(`${l.site}: 0 cards (${l.errors || 'selector change?'})`);
  else if (med && l.cards < 0.4 * med) alerts.push(`${l.site}: ${l.cards} cards vs 7-day median ${med}`);
}
if (alerts.length) console.warn('ALERTS:\n' + alerts.join('\n'));

if (!dry) {
  await publishBackend({ rows: active, profiles, gaz });
  await appendRows('Run_Log', log.map(l => [l.run_id, l.site, l.status, l.pages, l.cards, l.inserted, l.updated, l.deactivated, l.new_24h, l.verified ? 'yes' : 'no', l.errors || '', alerts.filter(a => a.startsWith(l.site)).join('; ')]));
  await rescoreFinder({ force: true, now, cache: { gaz, profiles, listings: reps } });
}
console.log('done');
