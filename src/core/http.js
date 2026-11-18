// Polite HTTP client: robots.txt check, >= MIN_DELAY_MS per host (+ jitter), retries with backoff, identifiable UA.
// Never bypasses CAPTCHAs or blocks: a 403/429/challenge page stops the site run (README §4).
import { CONFIG } from '../config.js';

const lastHit = new Map();
const robotsCache = new Map();

export class BlockedError extends Error {}

async function wait(host, minMs = 0) {
  const prev = lastHit.get(host) || 0;
  const gap = Math.max(CONFIG.minDelayMs, minMs) + Math.random() * (CONFIG.minDelayMs ? 600 : 0);
  const delta = Date.now() - prev;
  if (delta < gap) await new Promise(r => setTimeout(r, gap - delta));
  lastHit.set(host, Date.now());
}

export async function getRobots(origin) {
  if (robotsCache.has(origin)) return robotsCache.get(origin);
  let rules = { disallow: [], allow: [], crawlDelay: null, fetched: false, status: null };
  try {
    const r = await fetch(`${origin}/robots.txt`, { headers: { 'User-Agent': CONFIG.userAgent }, signal: AbortSignal.timeout(15000) });
    rules.status = r.status;
    if (r.ok) rules = { ...parseRobots(await r.text()), fetched: true, status: r.status };
    if (r.status >= 500) rules.unreachable = true; // treat server errors as "disallow all" (Google's convention)
  } catch (e) { rules.error = String(e.message || e); rules.unreachable = true; }
  robotsCache.set(origin, rules);
  return rules;
}

/** Minimal robots.txt parser: groups for '*' (and our bot name). Longest-match wins; Allow beats Disallow on tie. */
export function parseRobots(txt) {
  const lines = txt.split(/\r?\n/).map(l => l.replace(/#.*/, '').trim()).filter(Boolean);
  const groups = []; let cur = null, lastWasUA = false;
  for (const l of lines) {
    const [k, ...v] = l.split(':'); const key = k.trim().toLowerCase(), val = v.join(':').trim();
    if (key === 'user-agent') {
      if (!lastWasUA || !cur) { cur = { agents: [], allow: [], disallow: [], crawlDelay: null }; groups.push(cur); }
      cur.agents.push(val.toLowerCase()); lastWasUA = true; continue;
    }
    lastWasUA = false;
    if (!cur) continue;
    if (key === 'disallow' && val) cur.disallow.push(val);
    if (key === 'allow' && val) cur.allow.push(val);
    if (key === 'crawl-delay') cur.crawlDelay = Number(val);
  }
  const mine = groups.filter(g => g.agents.some(a => a.includes('hkhomefinderbot')));
  const use = mine.length ? mine : groups.filter(g => g.agents.includes('*'));
  return {
    allow: use.flatMap(g => g.allow), disallow: use.flatMap(g => g.disallow),
    crawlDelay: use.map(g => g.crawlDelay).filter(Boolean)[0] ?? null,
    sitemaps: lines.filter(l => /^sitemap:/i.test(l)).map(l => l.replace(/^sitemap:\s*/i, '')),
  };
}

export function isAllowed(rules, pathAndQuery) {
  if (rules.unreachable) return false; // could not read robots.txt -> do not crawl this run
  const match = (pat) => {
    const re = new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    return re.test(pathAndQuery) ? pat.length : -1;
  };
  const a = Math.max(-1, ...rules.allow.map(match));
  const d = Math.max(-1, ...rules.disallow.map(match));
  return d < 0 || a >= d;
}

/** GET with robots + rate limit. Returns { status, text, url }. Throws BlockedError when the site refuses us. */
export async function politeGet(url, { accept = 'text/html,application/json', retries = 2, headers = {}, delayMs = 0, allowStatus = [] } = {}) {
  const u = new URL(url);
  const robots = await getRobots(u.origin);
  if (!isAllowed(robots, u.pathname + u.search)) throw new BlockedError(`robots.txt disallows ${u.pathname}`);
  if (robots.crawlDelay && robots.crawlDelay * 1000 > CONFIG.minDelayMs) CONFIG.minDelayMs = Math.min(robots.crawlDelay * 1000, 15000);
  for (let attempt = 0; ; attempt++) {
    await wait(u.host, delayMs);
    let r;
    try {
      r = await fetch(url, { headers: { 'User-Agent': CONFIG.userAgent, Accept: accept, 'Accept-Language': 'en-HK,en;q=0.9,zh-HK;q=0.6', ...headers }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
    } catch (e) {
      if (attempt < retries) { await new Promise(res => setTimeout(res, 3000 * (attempt + 1))); continue; }
      throw e;
    }
    const text = await r.text();
    if (allowStatus.includes(r.status)) return { status: r.status, text, url: r.url };
    if (r.status === 403 || r.status === 429 || isChallengePage(text)) {
      throw new BlockedError(`blocked (${r.status}) at ${url}`);
    }
    if (r.status >= 500 && attempt < retries) { await new Promise(res => setTimeout(res, 5000 * (attempt + 1))); continue; }
    return { status: r.status, text, url: r.url };
  }
}

/** Interstitial challenge pages only (a page that merely loads a reCAPTCHA script for a contact form is fine). */
export function isChallengePage(html) {
  const head = html.slice(0, 8000);
  return /<title>\s*(Just a moment|Attention Required|Access denied|Security check)/i.test(head)
    || /cf-chl-|\/cdn-cgi\/challenge-platform\/|_Incapsula_Resource|px-captcha|geo\.captcha-delivery\.com/i.test(head);
}
