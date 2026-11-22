// Listings_History is the one listings tab. The server only keeps listing FACTS here; all analysis is sheet formulas.
// Rules: old rows are never dropped; a flat already in the tab is updated in place; a new flat is added once.
// Duplicate copies (same flat on another site / reposted) are not added as new rows: they are named in also_listed_at
// on the main row, and an old row that turns out to be a copy is marked duplicate_of + usable 0.
import { readTable, writeTableKeepRight } from './client.js';
import { hasBlocking } from '../clean/normalize.js';
import { pickRepresentatives } from '../clean/dedupe.js';

export const ORIGINAL_COLS = ['id', 'source', 'title', 'district', 'neighbourhood', 'rent_hkd', 'saleable_sqft', 'bedrooms',
  'hkd_per_sqft', 'url', 'posted', 'first_seen', 'listing_date'];
export const FACT_COLS = ['listing_type', 'area_sqft', 'estate', 'is_active', 'last_seen', 'new_24h', 'usable', 'duplicate_of',
  'also_listed_at', 'quality_flags'];
const COLS = [...ORIGINAL_COLS, ...FACT_COLS];

export const keyOf = id => String(id || '').replace(/^HSR-/, 'HSE-').replace(/^SPR-/, 'SP-');
const SOURCE_NAME = { midland: 'Midland', centaline: 'Centaline', ricacorp: 'Ricacorp', '28hse': '28Hse', squarefoot: 'Squarefoot',
  spacious: 'Spacious', uhomes: 'uhomes', youhouse: 'YouHouse', flatio: 'Flatio' };

function facts(r, { usable, duplicateOf, also }) {
  return {
    source: SOURCE_NAME[r.source] || r.source, title: r.title || '', district: r.district || '', neighbourhood: r.neighbourhood || '',
    rent_hkd: r.rent_hkd ?? '', saleable_sqft: r.area_saleable_sqft ?? '', bedrooms: r.bedrooms ?? '', hkd_per_sqft: r.hkd_per_sqft ?? '',
    url: r.url || '', posted: r.posted_at || '', first_seen: r.first_seen_at || '', listing_date: (r.posted_at || '').slice(0, 10),
    listing_type: r.listing_type || '', area_sqft: r.area_sqft_est ?? '', estate: r.estate || '', is_active: r.is_active === 0 ? 0 : 1,
    last_seen: r.last_seen_at || '', new_24h: r.is_new_24h ? 1 : 0, usable: usable ? 1 : 0, duplicate_of: duplicateOf || '',
    also_listed_at: also || '', quality_flags: r.quality_flags || '',
  };
}

/** all = every DB row; active = the active rows AFTER postProcess (canonical_id + is_new_24h set). */
export async function publishHistory(all, active) {
  // the tab may carry sheet formulas beside the facts (helper columns): trailing rows with no id are not listings
  const existing = await readTable('Listings_History');
  while (existing.length && !String(existing[existing.length - 1].id ?? '').trim()) existing.pop();
  const index = new Map(existing.map((row, i) => [keyOf(row.id), i]));
  const reps = new Map(pickRepresentatives(active).map(r => [r.canonical_id, r]));
  const copies = new Map();
  for (const r of active) { const rep = reps.get(r.canonical_id); if (rep && rep.uid !== r.uid) { if (!copies.has(rep.uid)) copies.set(rep.uid, []); copies.get(rep.uid).push(r.url || r.uid); } }
  const activeByUid = new Map(active.map(r => [r.uid, r]));

  const rows = existing.map(r => ({ ...r }));
  let added = 0, updated = 0, skippedCopies = 0;
  const fresh = [];
  for (const dbRow of all) {
    const r = activeByUid.get(dbRow.uid) || { ...dbRow, is_active: 0 };
    const rep = r.is_active === 0 ? null : reps.get(r.canonical_id);
    const isMain = rep && rep.uid === r.uid;
    const f = facts(r, {
      usable: isMain && !hasBlocking(r), duplicateOf: rep && !isMain ? rep.uid : '', also: isMain ? (copies.get(r.uid) || []).join(' ') : '',
    });
    const at = index.get(r.uid);
    if (at != null) { Object.assign(rows[at], f); updated++; }
    else if (rep && !isMain) skippedCopies++;          // a copy of a flat that is already listed: don't add a second row
    else { fresh.push({ id: r.uid, ...f }); added++; }
  }
  fresh.sort((a, b) => String(a.first_seen).localeCompare(String(b.first_seen)));
  const grid = [COLS, ...[...rows, ...fresh].map(o => COLS.map(c => o[c] ?? ''))];
  if (grid.length - 1 < existing.length) throw new Error('refusing to write Listings_History with fewer rows than before');
  await writeTableKeepRight('Listings_History', grid);   // keeps the helper formulas to the right of the facts (columns X onward)
  return { rows: grid.length - 1, kept: existing.length, updated, added, duplicatesNotAdded: skippedCopies };
}
