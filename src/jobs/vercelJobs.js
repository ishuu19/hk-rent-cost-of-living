// Job logic for the Vercel deployment (Neon Postgres + Google Sheet + Telegram). Each export fits in one function call (<300 s).
import { SITES } from '../sites/sites.js';
import { runSite } from '../sites/run.js';
import * as pg from '../core/pg.js';
import { notify, esc } from '../core/notify.js';
import { loadReference, normalizeAll, postProcess, buildProfiles, historyRowToRaw } from './pipeline.js';
import { publishBackend, publishStatic } from '../sheets/publish.js';
import { readTable, appendRows } from '../sheets/client.js';
import { pickRepresentatives } from '../clean/dedupe.js';
import { sourceKey } from '../clean/normalize.js';
import { toHKTString } from '../clean/parse.js';
import { rescoreFinder } from './rescore.js';

const today = (d = new Date()) => toHKTString(d).slice(0, 10); // run_id = HK date

/** Scrape ONE site (called by a per-site cron). Alerts on block / failure / suspicious drop. */
export async function scrapeOne(keyIn, { force = false } = {}) {
  // "midland-1of2" -> site midland, shard 1 of 2
  const m = String(keyIn).match(/^(.+?)-(\d+)of(\d+)$/);
  const key = m ? m[1] : keyIn;
  const shard = m ? { k: Number(m[2]), n: Number(m[3]) } : null;
  const site = SITES.find(s => s.key === key);
  if (!site) throw new Error(`unknown site ${keyIn}`);
  const runName = shard ? `${site.name} ${shard.k}/${shard.n}` : site.name;
  if (site.blocked && !force) return { site: site.name, skipped: `blocked: ${site.blocked}` };
  if (!site.verified && !force && process.env.INCLUDE_UNVERIFIED !== '1') {
    return { site: site.name, skipped: 'unverified adapter: run /api/admin/probe for this site, then set verified: true' };
  }
  if (site.mode === 'browser') {
    await notify(`ℹ️ <b>${esc(site.name)}</b> needs a headless browser, which this Vercel setup doesn't run. Skipped.`);
    return { site: site.name, skipped: 'browser mode not supported on Vercel' };
  }
  await pg.migrate();
  const now = new Date(), runId = today(now), started = toHKTString(now);
  const { gaz } = await loadReference('sheet');
  const res = await runSite(site, { now, shard, maxPages: Number(process.env.MAX_PAGES || 25) });
  const rows = normalizeAll(res.cards, gaz, now);
  const stats = rows.length ? await pg.upsertListings(rows) : { inserted: 0, updated: 0 };
  // Sharded or partial crawls never mark rows missing (another shard holds them); retireStale handles old rows.
  const deactivated = !shard && res.complete && rows.length > 0 ? await pg.markMissing(rows[0].source, rows.map(r => r.uid)) : 0;
  const status = res.error ? (rows.length ? 'partial' : 'failed') : (rows.length ? 'ok' : 'empty');
  await pg.logRun({ run_id: runId, site: runName, started_at: started, finished_at: toHKTString(new Date()), status, pages: res.pages, cards: res.cards.length, errors: res.error });

  // ---- alerts
  const listUrl = site.listUrl(1);
  if (res.error?.startsWith('BLOCKED')) {
    await notify(`⛔ <b>${esc(site.name)}</b> blocked the scraper today (${esc(res.error.replace('BLOCKED: ', ''))}).\n` +
      `It was skipped; the scraper does not attempt CAPTCHAs. You can browse it yourself: ${esc(listUrl)}\n` +
      `If this repeats, consider dropping the site or asking the site for permission/API access.`);
  } else if (res.error && !rows.length) {
    await notify(`❌ <b>${esc(site.name)}</b> scrape failed: ${esc(res.error).slice(0, 300)}\nCheck: ${esc(listUrl)}`);
  } else if (!rows.length) {
    await notify(`⚠️ <b>${esc(site.name)}</b> returned 0 listings. The page layout probably changed; re-run /api/admin/probe?site=${site.key}.`);
  } else {
    const med = await pg.medianCards(runName, runId);
    if (med && res.cards.length < 0.4 * med) await notify(`⚠️ <b>${esc(runName)}</b>: ${res.cards.length} listings vs usual ~${med}. Possible partial block or layout change.`);
  }
  if (res.error && !res.error.startsWith('BLOCKED') && rows.length) await notify(`⚠️ <b>${esc(runName)}</b> stopped early: ${esc(res.error).slice(0, 200)} (kept ${rows.length} listings)`);
  return { site: runName, status, pages: res.pages, cards: res.cards.length, ...stats, deactivated, error: res.error };
}

/** After all site crons: dedupe, new-24h, District_Profile, Backend tabs, Finder re-score, daily Telegram summary. */
export async function finalize() {
  await pg.migrate();
  const now = new Date(), runId = today(now);
  const established = new Set((await pg.establishedSites(runId)).map(sourceKey));
  const okToday = (await pg.runsFor(runId)).filter(r => r.status === 'ok').map(r => sourceKey(r.site));
  const retired = await pg.retireStale(Number(process.env.RETIRE_AFTER_DAYS || 7), okToday, now);
  const { gaz, tables } = await loadReference('sheet');
  const active = await pg.allActive();
  const { reps, stats } = postProcess(active, now, established);
  await pg.saveDerived(active);
  const profiles = buildProfiles(tables, reps);
  await publishBackend({ rows: active, profiles, gaz });
  const runs = await pg.runsFor(runId);
  if (runs.length) await appendRows('Run_Log', runs.map(r => [r.run_id, r.site, r.status, r.pages, r.cards, '', '', '', active.filter(a => a.is_new_24h && a.source === sourceKey(r.site)).length, SITES.find(s => r.site === s.name || r.site.startsWith(s.name + ' '))?.verified ? 'yes' : 'no', r.errors || '', '']));
  const result = await rescoreFinder({ force: true, now, cache: { gaz, profiles, listings: reps } });
  const newCount = active.filter(a => a.is_new_24h).length;
  await notify(`🏠 <b>HK Home Finder daily run</b> (${runId})\n` +
    `${runs.map(r => `${r.status === 'ok' ? '✅' : r.status === 'failed' ? '❌' : '⚠️'} ${esc(r.site)}: ${r.cards} listings`).join('\n') || 'No site scraped today.'}\n` +
    `Collect by hand with the Send to Finder bookmark (they block automated access): ${SITES.filter(s => s.blocked).map(s => esc(s.name)).join(', ')}\n` +
    `Active listings: ${active.length} · new in 24h: ${newCount}\nFinder top areas: ${result.areas.map(a => esc(a.district)).join(', ')}`);
  return { active: active.length, representatives: reps.length, ...stats, newCount, retired, runs: runs.length };
}

/** After browser sends: rewrite the Backend listings tab and the Finder from the database (no retiring, no Telegram). */
export async function refreshSheets() {
  await pg.migrate();
  const now = new Date();
  const { gaz, tables } = await loadReference('sheet');
  const active = await pg.allActive();
  const established = new Set((await pg.establishedSites(today(now))).map(sourceKey));
  const { reps } = postProcess(active, now, established);
  await pg.saveDerived(active);
  const profiles = buildProfiles(tables, reps);
  const pub = await publishBackend({ rows: active, profiles, gaz });
  const result = await rescoreFinder({ force: true, now, cache: { gaz, profiles, listings: reps } });
  return { active: active.length, uniqueFlats: pub.listings, duplicatesRemoved: pub.duplicatesRemoved, newIn24h: active.filter(a => a.is_new_24h).length, topAreas: result.areas.map(a => a.district) };
}

/** Finder "Recalculate" link. */
export async function rescoreNow() {
  const now = new Date();
  const { gaz } = await loadReference('sheet');
  const profiles = (await readTable('District_Profile')).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === '' ? null : v])));
  const listings = pickRepresentatives(await pg.allActive());
  return rescoreFinder({ force: true, now, cache: { gaz, profiles, listings } });
}

/** One-time: import Listings_History, write static Backend tabs, then finalize. */
export async function setup() {
  await pg.migrate();
  const now = new Date();
  const { gaz } = await loadReference('sheet');
  const hist = await readTable('Listings_History');
  const s = await pg.upsertListings(normalizeAll(hist.map(historyRowToRaw), gaz, now));
  await publishStatic(gaz);
  const f = await finalize();
  return { imported: s, ...f };
}

const INGEST_HOSTS = { '28hse.com': '28Hse', 'squarefoot.com.hk': 'Squarefoot', 'spacious.hk': 'Spacious' };

/** Listings sent from the user's own browser by the "Send to Finder" bookmark (public/bookmarklet.js). */
export async function ingestCards(payload) {
  const site = String(payload.site || '').replace(/^www\./, '');
  const source = INGEST_HOSTS[site];
  if (!source) throw new Error(`site not accepted: ${site}`);
  const cards = Array.isArray(payload.cards) ? payload.cards.slice(0, 200) : [];
  const at = payload.at && !Number.isNaN(Date.parse(payload.at)) ? new Date(payload.at) : new Date();
  const clean = [];
  for (const c of cards) {
    let host = '';
    try { host = new URL(c.url).hostname.replace(/^www\./, ''); } catch { continue; }
    if (host !== site) continue;                                   // only listings from the page's own site
    clean.push({
      source: c.source === 'Spacious' ? 'Spacious' : source, siteId: String(c.siteId || '').replace(/\D/g, '') || undefined,
      url: c.url, title: String(c.title || '').slice(0, 180), rent: String(c.rent || ''), saleable: c.saleable || null,
      bedrooms: c.bedrooms === '' ? null : c.bedrooms, neighbourhood: String(c.neighbourhood || '').slice(0, 80) || null,
      posted: String(c.posted || '').replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}):\d{2} \+0800$/, '$1 $2'), section: c.section || '',
      areaText: String(c.areaText || '').slice(0, 600), scrapedAt: at.toISOString(),
    });
  }
  await pg.migrate();
  const { gaz } = await loadReference('sheet');
  const rows = normalizeAll(clean, gaz, at);
  const stats = rows.length ? await pg.upsertListings(rows) : { inserted: 0, updated: 0 };
  const runId = today(at);
  // one run row per site per day, adding up every page sent that day
  const prev = (await pg.runsFor(runId)).find(r => r.site === `${source} (browser)`);
  await pg.logRun({ run_id: runId, site: `${source} (browser)`, started_at: prev?.started_at || toHKTString(at), finished_at: toHKTString(new Date()),
    status: rows.length || prev?.cards ? 'ok' : 'empty', pages: (prev?.pages || 0) + 1, cards: (prev?.cards || 0) + rows.length, errors: null });
  const win = at.getTime() - 24 * 3600e3;
  const newIn24h = rows.filter(r => r.posted_at && new Date(r.posted_at.replace(' ', 'T') + ':00+08:00').getTime() > win).length;
  return { received: cards.length, kept: rows.length, ...stats, withDistrict: rows.filter(r => r.district).length, newIn24h };
}
