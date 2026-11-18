// Postgres store for the Vercel deployment (Neon). Same behaviour as core/db.js (SQLite), but async and serverless-friendly.
// Works with any client exposing query(text, params): Neon's HTTP driver in production, PGlite in tests.
import { COLUMNS } from './schema.js';
import { CONFIG } from '../config.js';

let _q = null;
export function usePg(queryFn) { _q = queryFn; }

async function q(text, params = []) {
  if (!_q) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error('DATABASE_URL is not set (add Neon from the Vercel Marketplace)');
    const { neon } = await import('@neondatabase/serverless');
    const sql = neon(url);
    _q = (t, p) => sql.query(t, p);
  }
  const r = await _q(text, params);
  return Array.isArray(r) ? r : r.rows;
}

const INT_COLS = new Set(['rent_hkd', 'area_saleable_sqft', 'area_gross_sqft', 'area_sqft_est', 'bedrooms', 'bathrooms', 'is_active', 'missed_runs', 'is_new_24h']);
const REAL_COLS = new Set(['lat', 'lon', 'hkd_per_sqft']);
const colType = c => (c === 'price_history' ? 'JSONB' : INT_COLS.has(c) ? 'INTEGER' : REAL_COLS.has(c) ? 'DOUBLE PRECISION' : 'TEXT');

export async function migrate() {
  await q(`CREATE TABLE IF NOT EXISTS listings (${COLUMNS.map(c => `${c} ${colType(c)}${c === 'uid' ? ' PRIMARY KEY' : ''}`).join(', ')})`);
  await q('CREATE INDEX IF NOT EXISTS ix_src ON listings(source, is_active)');
  await q(`CREATE TABLE IF NOT EXISTS runs (run_id TEXT, site TEXT, started_at TEXT, finished_at TEXT, status TEXT, pages INTEGER,
    cards INTEGER, new_24h INTEGER, errors TEXT, PRIMARY KEY (run_id, site))`);
}

/** Upsert normalised rows: keeps first_seen_at, appends price changes to price_history, flags PRICE_DROP. */
export async function upsertListings(rowsIn) {
  // Postgres rejects the same key twice in one INSERT ... ON CONFLICT, so keep the last copy of each uid.
  const rows = [...new Map(rowsIn.map(r => [r.uid, r])).values()];
  let inserted = 0, updated = 0;
  const CH = 500;
  for (let i = 0; i < rows.length; i += CH) {
    const batch = rows.slice(i, i + CH).map(r => {
      const o = {};
      for (const c of COLUMNS) o[c] = r[c] === undefined ? null : (typeof r[c] === 'boolean' ? (r[c] ? 1 : 0) : r[c]);
      o.is_active = 1; o.missed_runs = 0; o.is_new_24h = o.is_new_24h ?? 0; o.price_history = null;
      return o;
    });
    const sets = COLUMNS.filter(c => !['uid', 'first_seen_at', 'price_history', 'quality_flags'].includes(c)).map(c => `${c} = EXCLUDED.${c}`).join(', ');
    const res = await q(`
      INSERT INTO listings SELECT * FROM json_populate_recordset(NULL::listings, $1::json)
      ON CONFLICT (uid) DO UPDATE SET ${sets},
        first_seen_at = listings.first_seen_at,
        price_history = CASE WHEN listings.rent_hkd IS NOT NULL AND EXCLUDED.rent_hkd IS NOT NULL AND listings.rent_hkd <> EXCLUDED.rent_hkd
          THEN COALESCE(listings.price_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('date', left(EXCLUDED.last_seen_at, 10), 'rent', EXCLUDED.rent_hkd, 'prev', listings.rent_hkd))
          ELSE listings.price_history END,
        quality_flags = CASE WHEN listings.rent_hkd > EXCLUDED.rent_hkd THEN concat_ws('|', NULLIF(EXCLUDED.quality_flags, ''), 'PRICE_DROP') ELSE EXCLUDED.quality_flags END
      RETURNING (xmax = 0) AS inserted`, [JSON.stringify(batch)]);
    for (const r of res) (r.inserted ? inserted++ : updated++);
  }
  return { inserted, updated };
}

export async function markMissing(source, seenUids) {
  const res = await q(`UPDATE listings SET missed_runs = missed_runs + 1,
      is_active = CASE WHEN missed_runs + 1 >= $3 THEN 0 ELSE 1 END
    WHERE source = $1 AND is_active = 1 AND NOT (uid = ANY($2::text[])) RETURNING is_active`, [source, seenUids, CONFIG.inactiveAfterMissedRuns]);
  return res.filter(r => r.is_active === 0).length;
}

export async function allActive() {
  return q('SELECT * FROM listings WHERE is_active = 1');
}

export async function saveDerived(rows) {
  const CH = 1000;
  for (let i = 0; i < rows.length; i += CH) {
    const batch = rows.slice(i, i + CH).map(r => ({ uid: r.uid, canonical_id: r.canonical_id, quality_flags: r.quality_flags || null, is_new_24h: r.is_new_24h ? 1 : 0 }));
    await q(`UPDATE listings l SET canonical_id = x.canonical_id, quality_flags = x.quality_flags, is_new_24h = x.is_new_24h
      FROM json_to_recordset($1::json) AS x(uid TEXT, canonical_id TEXT, quality_flags TEXT, is_new_24h INTEGER) WHERE l.uid = x.uid`, [JSON.stringify(batch)]);
  }
}

export async function logRun(rec) {
  await q(`INSERT INTO runs VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT (run_id, site) DO UPDATE SET finished_at = EXCLUDED.finished_at, status = EXCLUDED.status, pages = EXCLUDED.pages,
      cards = EXCLUDED.cards, new_24h = EXCLUDED.new_24h, errors = EXCLUDED.errors`,
  [rec.run_id, rec.site, rec.started_at, rec.finished_at, rec.status, rec.pages ?? 0, rec.cards ?? 0, rec.new_24h ?? 0, rec.errors ?? null]);
}

export async function runsFor(day) {
  return q('SELECT * FROM runs WHERE run_id = $1 ORDER BY site', [day]);
}

/** Site names with an earlier successful crawl that returned cards (for the first-seen "new" rule). */
export async function establishedSites(beforeRunId) {
  return (await q(`SELECT DISTINCT site FROM runs WHERE status = 'ok' AND cards > 0 AND run_id < $1`, [beforeRunId])).map(r => r.site);
}

export async function medianCards(site, beforeRunId) {
  const r = await q(`SELECT cards FROM runs WHERE site = $1 AND status = 'ok' AND run_id < $2 ORDER BY run_id DESC LIMIT 7`, [site, beforeRunId]);
  const v = r.map(x => x.cards).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : null;
}

/** Retire listings not seen for `days` days, but only for sites that scraped successfully today (a failing site keeps its rows). */
export async function retireStale(days, okSources, now = new Date()) {
  if (!okSources.length) return 0;
  const cutoff = new Date(now.getTime() - days * 86400e3 + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
  const r = await q(`UPDATE listings SET is_active = 0 WHERE is_active = 1 AND last_seen_at < $1 AND source = ANY($2::text[]) RETURNING uid`, [cutoff, okSources]);
  return r.length;
}

/** For /api/admin/status: recent runs and active listings per source. */
export async function statusSummary() {
  const runs = await q('SELECT * FROM runs ORDER BY finished_at DESC NULLS LAST LIMIT 25');
  const bySource = await q(`SELECT source, COUNT(*)::int AS active, MAX(last_seen_at) AS last_seen FROM listings WHERE is_active = 1 GROUP BY source ORDER BY source`);
  return { runs, bySource };
}

export async function allListings() {
  return q('SELECT * FROM listings');
}
