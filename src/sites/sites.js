// One entry per site. EVERY entry is a best guess written without live access (the build workspace could not reach
// these sites). Run `npm run probe` first; then fix listUrl / detailRe / mode per site and set verified: true.
//
// mode: 'html'    -> plain fetch + extract
//       'browser' -> Playwright loads the page and also captures JSON XHR responses (for JS-rendered sites)
// stopWhenOlderThanHours: when the list is sorted newest-first, stop paging once a whole page is older than this.

export const SITES = [
  {
    key: 'ricacorp', name: 'Ricacorp', origin: 'https://www.ricacorp.com', mode: 'html', verified: false,
    listUrl: p => `https://www.ricacorp.com/en-hk/property/list/lease?page=${p}`,           // TO VERIFY
    detailRe: /\/en-hk\/property\/detail\//, idFrom: url => (url.match(/-([a-z]{2}\d{6,})-\d-en/i) || [])[1]?.toUpperCase(),
    sortedNewest: false,
  },
  {
    key: '28hse', name: '28Hse', origin: 'https://www.28hse.com', mode: 'html', verified: false,
    listUrl: p => `https://www.28hse.com/en/rent/apartment?page=${p}`,                       // base URL given by user; paging TO VERIFY
    detailRe: /\/en\/rent\/(apartment|room|residential)\/property-\d+/, idFrom: url => (url.match(/property-(\d+)/) || [])[1],
    sortedNewest: true,
  },
  {
    key: 'centaline', name: 'Centaline', origin: 'https://hk.centanet.com', mode: 'html', verified: false,
    // Do NOT use /centanetapi/api/ — disallowed by robots.txt (from the old Sources tab).
    listUrl: p => `https://hk.centanet.com/findproperty/en/list/rent?page=${p}`,             // TO VERIFY
    detailRe: /\/findproperty\/en\/detail\/[^?]+_[A-Z]{3}\d{3}/, idFrom: url => (url.match(/_([A-Z]{3}\d{3})/) || [])[1],
    sortedNewest: false,
  },
  {
    key: 'midland', name: 'Midland', origin: 'https://www.midland.com.hk', mode: 'browser', verified: false,
    // Old notes: list page is backed by public JSON; browser mode captures it without calling private APIs directly.
    listUrl: p => `https://www.midland.com.hk/en/list/rent?page=${p}`,                       // TO VERIFY
    detailRe: /\/en\/(?:property|estate|list)\/.*(?:rent|lease)/i, idFrom: null,
    sortedNewest: false,
  },
  {
    key: 'spacious', name: 'Spacious', origin: 'https://www.spacious.hk', mode: 'html', verified: false,
    listUrl: p => `https://www.spacious.hk/en/hong-kong/rent?page=${p}`,                     // TO VERIFY
    detailRe: /\/en\/hong-kong\/[\w-]+\/\d+--[\w-]+\/\d{6,}-/, idFrom: url => (url.match(/\/(\d{6,})-[^/]*$/) || [])[1],
    sortedNewest: false,
  },
  {
    key: 'squarefoot', name: 'Squarefoot', origin: 'https://www.squarefoot.com.hk', mode: 'html', verified: false,
    listUrl: p => `https://www.squarefoot.com.hk/en/rent/apartment?page=${p}`,               // TO VERIFY
    detailRe: /\/en\/rent\/apartment\/property-\d+/, idFrom: url => (url.match(/property-(\d+)/) || [])[1],
    sortedNewest: true,
  },
  {
    key: 'uhomes', name: 'uhomes', origin: 'https://en.uhomes.com', mode: 'browser', verified: false,
    listUrl: p => `https://en.uhomes.com/hk/hong-kong?page=${p}`,                            // TO VERIFY (student housing)
    detailRe: /\/hk\/hong-kong\/[\w-]+/, idFrom: null, section: 'student', sortedNewest: false,
  },
  {
    key: 'youhouse', name: 'YouHouse', origin: 'https://youhousehk.com', mode: 'html', verified: false,
    listUrl: p => (p === 1 ? 'https://youhousehk.com/' : null),                               // TO VERIFY (co-living)
    detailRe: /youhousehk\.com\/(?:room|property|listing|rooms?)\//i, idFrom: null, section: 'coliving', sortedNewest: false,
  },
  {
    key: 'flatio', name: 'Flatio', origin: 'https://www.flatio.com', mode: 'browser', verified: false,
    listUrl: p => `https://www.flatio.com/s/hong-kong?page=${p}`,                            // TO VERIFY (may have no HK stock)
    detailRe: /\/rent\/|\/en\/\d+-/i, idFrom: null, sortedNewest: false,
  },
];
