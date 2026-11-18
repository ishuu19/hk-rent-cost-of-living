// Run one site: page through list pages, save raw captures, extract cards.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { CONFIG } from '../config.js';
import { politeGet, getRobots, isAllowed, BlockedError, isChallengePage } from '../core/http.js';
import { extractCards } from './extract.js';
import { parsePosted } from '../clean/parse.js';

let browser = null;
async function getBrowser() {
  if (browser) return browser;
  let pw;
  try { pw = await import('playwright'); } catch { throw new Error('Playwright not installed: run `npm i playwright && npx playwright install chromium`'); }
  browser = await pw.chromium.launch({ headless: true });
  return browser;
}
export async function closeBrowser() { if (browser) { await browser.close(); browser = null; } }

async function fetchWithBrowser(url) {
  const u = new URL(url);
  const robots = await getRobots(u.origin);
  if (!isAllowed(robots, u.pathname + u.search)) throw new BlockedError(`robots.txt disallows ${u.pathname}`);
  const b = await getBrowser();
  const ctx = await b.newContext({ userAgent: CONFIG.userAgent, locale: 'en-HK', timezoneId: CONFIG.timeZone });
  const page = await ctx.newPage();
  const captured = [];
  page.on('response', async res => {
    try {
      const ct = res.headers()['content-type'] || '';
      if (!ct.includes('json')) return;
      const ru = new URL(res.url());
      if (!isAllowed(await getRobots(ru.origin), ru.pathname + ru.search)) return; // never use disallowed endpoints
      captured.push(await res.json());
    } catch { /* ignore */ }
  });
  await new Promise(r => setTimeout(r, CONFIG.minDelayMs));
  const resp = await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  const html = await page.content();
  await ctx.close();
  if (resp && (resp.status() === 403 || resp.status() === 429) || isChallengePage(html)) throw new BlockedError(`blocked at ${url}`);
  return { status: resp?.status() ?? 0, text: html, captured };
}

function saveRaw(site, page, text, runDate) {
  // Debug capture only. On Vercel the project folder is read-only, so use /tmp; a capture failure never fails a scrape.
  try {
    const base = process.env.VERCEL ? path.join('/tmp', 'raw') : CONFIG.rawDir;
    const dir = path.join(base, site, runDate);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `page-${page}.html.gz`), zlib.gzipSync(text));
  } catch (e) { console.warn('[raw capture skipped]', e.message); }
}

/**
 * Returns { cards, pages, complete, error }.
 * complete=true means we reached the natural end of the list (safe to mark unseen listings as missing).
 */
export async function runSite(site, { maxPages = CONFIG.maxPagesPerSite, now = new Date(), shard = null, budgetMs = 240000 } = {}) {
  const runDate = now.toISOString().slice(0, 10);
  if (site.custom) {
    try {
      const r = await site.custom({ shard, deadline: Date.now() + budgetMs, now });
      for (const c of r.cards) c.scrapedAt = now.toISOString();
      return r;
    } catch (e) {
      return { cards: [], pages: 0, complete: false, error: e instanceof BlockedError ? `BLOCKED: ${e.message}` : String(e.message || e) };
    }
  }
  const all = new Map();
  let pages = 0, complete = false, error = null;
  try {
    for (let p = 1; p <= (site.maxPages || maxPages); p++) {
      const url = site.listUrl(p);
      if (!url) { complete = all.size > 0; break; }
      const res = site.mode === 'browser' ? await fetchWithBrowser(url) : await politeGet(url);
      pages++;
      saveRaw(site.key, p, res.text, runDate);
      if (res.status === 404) { complete = all.size > 0; break; } // 404 on page 1 = wrong URL, not an empty market
      const cards = extractCards(res.text, { origin: site.origin, source: site.name, detailRe: site.detailRe }, res.captured || []);
      let fresh = 0, oldest = Infinity;
      for (const c of cards) {
        if (site.idFrom && c.url && !c.siteId) c.siteId = site.idFrom(c.url);
        if (site.section) c.section = site.section;
        if (site.cleanTitle && c.title) c.title = site.cleanTitle(c.title);
        c.scrapedAt = now.toISOString();
        const key = c.url || `${c.siteId}`;
        if (!all.has(key)) { all.set(key, c); fresh++; }
        const pAt = parsePosted(c.posted, now).at;
        if (pAt) oldest = Math.min(oldest, (now - new Date(pAt.replace(' ', 'T') + ':00+08:00')) / 3600e3);
      }
      if (fresh === 0) { complete = all.size > 0 && p > 1; break; } // page repeated/empty after real pages -> end of list
      if (site.sortedNewest && oldest !== Infinity && oldest > 48) break; // older than the window; not a full crawl
    }
  } catch (e) {
    error = e instanceof BlockedError ? `BLOCKED: ${e.message}` : String(e.message || e);
  }
  return { cards: [...all.values()], pages, complete: complete && !error, error };
}
