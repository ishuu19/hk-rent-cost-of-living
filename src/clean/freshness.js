// "Posted in the last 24 hours" — see README §6.
import { hktToDate } from './parse.js';
import { CONFIG } from '../config.js';

/**
 * A listing is new at run time T when:
 *  1) the site gives posted_at and T-24h < posted_at <= T, and its canonical group was not seen > 24h ago (reposts are not new); or
 *  2) no posted_at, and first_seen_at >= T-24h (never seen before this window).
 * `groupFirstSeen` maps canonical_id -> earliest first_seen_at across the group.
 */
export function isNew24h(row, T, groupFirstSeen, established = null) {
  const windowStart = T.getTime() - CONFIG.newWindowHours * 3600e3;
  // Only same-site reposts suppress "new"; a cross-site match only collapses the display (big estates have identical units).
  const gfs = hktToDate(groupFirstSeen.get(`${row.canonical_id}|${row.source}`) || row.first_seen_at);
  if (gfs && gfs.getTime() < windowStart) return false; // seen before the window -> repost / old
  if (row.posted_at) {
    const p = hktToDate(row.posted_at);
    // day-precision dates count as noon; allow them if the day is today or yesterday within the window
    return p.getTime() > windowStart - (row.posted_precision === 'day' ? 12 * 3600e3 : 0) && p.getTime() <= T.getTime() + 3600e3;
  }
  // No site date: "first seen" only means new once this site has had an earlier successful crawl.
  // On a site's first crawl every row is first-seen "now", so nothing counts as new from that alone.
  if (established && !established.has(row.source)) return false;
  const fs = hktToDate(row.first_seen_at);
  return fs.getTime() >= windowStart;
}

export function markNew(rows, T = new Date(), established = null) {
  const gfs = new Map();
  for (const r of rows) {
    const k = `${r.canonical_id}|${r.source}`;
    const cur = gfs.get(k);
    if (!cur || r.first_seen_at < cur) gfs.set(k, r.first_seen_at);
  }
  let n = 0;
  for (const r of rows) { r.is_new_24h = isNew24h(r, T, gfs, established); if (r.is_new_24h) n++; }
  return n;
}

/** Freshness score: 1 if new in 24h, linear decay to 0 at 14 days since posted (or first seen). */
export function freshness(row, T = new Date()) {
  if (row.is_new_24h) return 1;
  const d = hktToDate(row.posted_at || row.first_seen_at);
  if (!d) return 0;
  const days = (T.getTime() - d.getTime()) / 86400e3;
  return Math.max(0, Math.min(1, 1 - days / 14));
}
