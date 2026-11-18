// SQLite source of truth (Node's built-in node:sqlite, no native build needed). Keeps full history + first/last seen.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from '../config.js';

export { COLUMNS } from './schema.js';
import { COLUMNS } from './schema.js';

export function openDb(file = CONFIG.dbPath) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS listings (
      uid TEXT PRIMARY KEY, canonical_id TEXT, source TEXT, url TEXT, title TEXT, estate TEXT, listing_type TEXT,
      rent_hkd INTEGER, area_saleable_sqft INTEGER, area_gross_sqft INTEGER, area_sqft_est INTEGER,
      bedrooms INTEGER, bedrooms_source TEXT, bathrooms INTEGER, furnished TEXT,
      district TEXT, neighbourhood TEXT, district_method TEXT, lat REAL, lon REAL,
      posted_at TEXT, posted_precision TEXT, first_seen_at TEXT, last_seen_at TEXT,
      is_active INTEGER DEFAULT 1, missed_runs INTEGER DEFAULT 0, is_new_24h INTEGER DEFAULT 0,
      hkd_per_sqft REAL, quality_flags TEXT, raw_hash TEXT, price_history TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_src ON listings(source, is_active);
    CREATE INDEX IF NOT EXISTS ix_dist ON listings(district, is_active);
    CREATE TABLE IF NOT EXISTS runs (
      run_id TEXT, site TEXT, started_at TEXT, finished_at TEXT, status TEXT, pages INTEGER, cards INTEGER,
      new_24h INTEGER, errors TEXT, PRIMARY KEY (run_id, site)
    );
  `);
  return db;
}

/**
 * Upsert today's normalised rows for one site. Keeps first_seen_at, tracks price changes, resets missed_runs.
 * Returns { inserted, updated, priceChanges }.
 */
export function upsertListings(db, rows) {
  const get = db.prepare('SELECT first_seen_at, rent_hkd, price_history, posted_at FROM listings WHERE uid = ?');
  const cols = COLUMNS;
  const ins = db.prepare(`INSERT OR REPLACE INTO listings (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
  let inserted = 0, updated = 0, priceChanges = 0;
  db.exec('BEGIN');
  try {
    for (const r of rows) {
      const prev = get.get(r.uid);
      const row = { ...r, is_active: 1, missed_runs: 0 };
      if (prev) {
        row.first_seen_at = prev.first_seen_at;
        let hist = prev.price_history ? JSON.parse(prev.price_history) : [];
        if (prev.rent_hkd != null && r.rent_hkd != null && prev.rent_hkd !== r.rent_hkd) {
          hist.push({ date: r.last_seen_at.slice(0, 10), rent: r.rent_hkd, prev: prev.rent_hkd });
          priceChanges++;
          if (r.rent_hkd < prev.rent_hkd) row.quality_flags = [row.quality_flags, 'PRICE_DROP'].filter(Boolean).join('|');
        }
        row.price_history = hist.length ? JSON.stringify(hist) : null;
        updated++;
      } else { inserted++; row.price_history = null; }
      ins.run(...cols.map(c => (row[c] === undefined ? null : row[c])));
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { inserted, updated, priceChanges };
}

/** After a SUCCESSFUL site run, rows of that site not seen this run get missed_runs+1; inactive after N misses. */
export function markMissing(db, source, seenUids) {
  const seen = new Set(seenUids);
  const rows = db.prepare('SELECT uid, missed_runs FROM listings WHERE source = ? AND is_active = 1').all(source);
  const upd = db.prepare('UPDATE listings SET missed_runs = ?, is_active = ? WHERE uid = ?');
  let deactivated = 0;
  db.exec('BEGIN');
  for (const r of rows) {
    if (seen.has(r.uid)) continue;
    const m = (r.missed_runs || 0) + 1;
    const active = m >= CONFIG.inactiveAfterMissedRuns ? 0 : 1;
    if (!active) deactivated++;
    upd.run(m, active, r.uid);
  }
  db.exec('COMMIT');
  return deactivated;
}

export function allActive(db) {
  return db.prepare('SELECT * FROM listings WHERE is_active = 1').all();
}

/** Write recomputed fields (canonical_id, flags, is_new_24h) back after dedupe. */
export function saveDerived(db, rows) {
  const upd = db.prepare('UPDATE listings SET canonical_id = ?, quality_flags = ?, is_new_24h = ? WHERE uid = ?');
  db.exec('BEGIN');
  for (const r of rows) upd.run(r.canonical_id, r.quality_flags || null, r.is_new_24h ? 1 : 0, r.uid);
  db.exec('COMMIT');
}

export function logRun(db, rec) {
  db.prepare(`INSERT OR REPLACE INTO runs VALUES (?,?,?,?,?,?,?,?,?)`).run(
    rec.run_id, rec.site, rec.started_at, rec.finished_at, rec.status, rec.pages ?? 0, rec.cards ?? 0, rec.new_24h ?? 0, rec.errors ?? null);
}

/** Same rule as pg.retireStale: only for sites that scraped OK in this run. */
export function retireStale(db, days, okSources, now = new Date()) {
  if (!okSources.length) return 0;
  const cutoff = new Date(now.getTime() - days * 86400e3 + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
  const ph = okSources.map(() => '?').join(',');
  return db.prepare(`UPDATE listings SET is_active = 0 WHERE is_active = 1 AND last_seen_at < ? AND source IN (${ph})`).run(cutoff, ...okSources).changes;
}
