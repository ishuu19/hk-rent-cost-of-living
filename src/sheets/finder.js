// Finder tab layout (README §11). Single source of truth for cell positions, used by the rescore job.
export const FINDER = {
  tab: 'Finder',
  inputs: [ // [label, key, row]
    ['Name', 'name', 5], ['Monthly income (HK$)', 'income', 6], ['University / School', 'school', 7],
    ['Custom school address (optional)', 'schoolCustom', 8], ['Working place (hub or any neighbourhood)', 'work', 9],
    ['Custom work address (optional)', 'workCustom', 10], ['Area vibe', 'vibe', 11], ['Quality of life', 'qol', 12],
    ['Rent budget (HK$/month)', 'rentBudget', 13], ['Grocery budget (HK$/month)', 'groceryBudget', 14],
    ['Household size (people)', 'household', 15], ['Min bedrooms', 'minBeds', 16], ['Min flat size (sq ft, saleable)', 'minSize', 17],
    ['Commute priority', 'priority', 18],
  ],
  runCell: 'B19', statusCell: 'C19', linkCell: 'D19', refreshedCell: 'A2', warningsCell: 'A3',
  areasHeaderRow: 22, areasFirstRow: 23,
  listingsHeaderRow: 29, listingsFirstRow: 30,
};

export const AREA_HEADERS = ['Rank', 'District', 'Match (0-100)', 'Commute to school (min, est.)', 'Commute to work (min, est.)',
  'Typical rent for you (HK$)', 'Est. groceries (HK$/mo)', 'Air quality (AQHI, 12-mo avg)', 'Matching listings', 'Why this area'];
export const LISTING_HEADERS = ['Area', 'Pick', 'District', 'Title / estate', 'Neighbourhood', 'Type', 'Rent (HK$)', 'Size (sq ft)',
  'Bedrooms', 'Posted', 'New in 24h', 'Score', 'Notes', 'Link'];

export function inputsFromGrid(values) {
  // values = rows 5..18 of columns A:B
  const out = {};
  for (const [, key, row] of FINDER.inputs) out[key] = values[row - 5]?.[1] ?? '';
  return out;
}

export function renderAreas(result) {
  const rows = result.areas.map(a => [a.rank, a.district, a.score, a.commuteSchool ?? '', a.commuteWork ?? '', a.typicalRent ?? '',
    a.estGroceries ?? '', a.aqhi ?? '', a.eligible, a.why]);
  while (rows.length < 3) rows.push(['', '', '', '', '', '', '', '', '', '']);
  return rows;
}

export function renderListings(result) {
  const rows = [];
  for (const a of result.areas) {
    a.listings.forEach((l, i) => {
      const notes = [l.overBudget ? `Over budget by HK$${l.overBudget.toLocaleString('en-US')}` : '',
        /BEDS_ESTIMATED/.test(l.quality_flags) ? 'bedrooms estimated' : '',
        /GROSS_AREA/.test(l.quality_flags) ? 'gross area converted' : '',
        /PRICE_DROP/.test(l.quality_flags) ? 'price dropped' : ''].filter(Boolean).join('; ');
      rows.push([a.rank, i + 1, a.district, l.title, l.neighbourhood ?? '', l.listing_type.replace('_', ' '), l.rent_hkd, l.area_sqft_est ?? '',
        l.bedrooms ?? '', l.posted_at || `first seen ${l.first_seen_at}`, l.is_new_24h ? 'Yes' : '', l.score, notes, l.url ?? '']);
    });
  }
  while (rows.length < 15) rows.push(new Array(LISTING_HEADERS.length).fill(''));
  return rows;
}
