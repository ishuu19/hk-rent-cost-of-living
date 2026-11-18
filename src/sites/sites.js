// One entry per site. EVERY entry is a best guess written without live access (the build workspace could not reach
// these sites). Run `npm run probe` first; then fix listUrl / detailRe / mode per site and set verified: true.
//
// mode: 'html'    -> plain fetch + extract
//       'browser' -> Playwright loads the page and also captures JSON XHR responses (for JS-rendered sites)
// stopWhenOlderThanHours: when the list is sorted newest-first, stop paging once a whole page is older than this.

import { scrapeMidland, scrapeCentaline, scrapeUhomes, scrapeYouhouse } from './custom.js';

// blocked: the site refuses plain automated requests (403 / Cloudflare check) per the tests logged in
// ishuu19/hk-rent-cost-of-living (PROJECT_LOG.md, 13 Nov 2026). Blocked sites are not requested; the daily
// summary lists them. The scraper never works around a block or CAPTCHA.
export const SITES = [
  {
    key: 'midland', name: 'Midland', origin: 'https://www.midland.com.hk', mode: 'html', verified: true, shards: 2,
    custom: scrapeMidland,                       // public JSON feed + page guest token (worked in LiveRentals.gs)
    listUrl: () => 'https://www.midland.com.hk/en/list/rent', detailRe: /midland\.com\.hk/, sortedNewest: false,
  },
  {
    key: 'centaline', name: 'Centaline', origin: 'https://hk.centanet.com', mode: 'html', verified: true, shards: 2,
    custom: scrapeCentaline,                     // per-neighbourhood HTML cards, never /centanetapi/api/
    listUrl: () => 'https://hk.centanet.com/findproperty/en/list/rent', detailRe: /\/findproperty\/en\/detail\//, sortedNewest: false,
  },
  {
    key: 'ricacorp', name: 'Ricacorp', origin: 'https://www.ricacorp.com', mode: 'html', verified: true,  // probed from Vercel 18 Nov 2026: 10 cards/page
    maxPages: 1, cleanTitle: t => String(t).split(/\d\s*Rooms?|\d\s*Living|Live Chat| (?:Very High|High|Medium|Low) Floor/)[0].trim(),
    listUrl: p => (p === 1 ? 'https://www.ricacorp.com/en-hk/property/list/rent' : null),  // later pages load only via /property/api/ (robots-disallowed): newest 10 a day
    detailRe: /\/property\/detail\//, idFrom: url => (url.match(/-([a-z]{2}\d{6,})-\d-en/i) || [])[1]?.toUpperCase(),
    sortedNewest: false,
  },
  {
    key: '28hse', name: '28Hse', origin: 'https://www.28hse.com', mode: 'html', verified: false,
    blocked: 'HTTP 403 to automated requests (tested 13 Nov 2026)',
    listUrl: p => `https://www.28hse.com/en/rent/a1${p > 1 ? `/page-${p}` : ''}`,
    detailRe: /\/rent\/(?:apartment|residential)\/property-\d+/, idFrom: url => (url.match(/property-(\d+)/) || [])[1],
    sortedNewest: true,
  },
  {
    key: 'squarefoot', name: 'Squarefoot', origin: 'https://www.squarefoot.com.hk', mode: 'html', verified: false,
    blocked: 'Cloudflare browser check (tested 13 Nov 2026)',
    listUrl: p => `https://www.squarefoot.com.hk/en/rent/apartment${p > 1 ? `/page-${p}` : ''}`,
    detailRe: /\/en\/rent\/apartment\/property-\d+/, idFrom: url => (url.match(/property-(\d+)/) || [])[1],
    sortedNewest: true,
  },
  {
    key: 'spacious', name: 'Spacious', origin: 'https://www.spacious.hk', mode: 'html', verified: false,
    blocked: 'Cloudflare browser check (tested 13 Nov 2026)',
    listUrl: p => `https://www.spacious.hk/en/hong-kong/for-rent?page=${p}`,
    detailRe: /\/en\/hong-kong\/[\w-]+\/\d+--[\w-]+\/\d{6,}-/, idFrom: url => (url.match(/\/(\d{6,})-[^/]*$/) || [])[1],
    sortedNewest: false,
  },
  {
    key: 'uhomes', name: 'uhomes', origin: 'https://en.uhomes.com', mode: 'html', verified: true,
    custom: scrapeUhomes,                        // server-rendered cards at /hk/hongkong; "From" price = cheapest room
    listUrl: () => 'https://en.uhomes.com/hk/hongkong', detailRe: /\/hk\/hongkong\/detail-/, section: 'student', sortedNewest: false,
  },
  {
    key: 'youhouse', name: 'YouHouse', origin: 'https://youhousehk.com', mode: 'html', verified: true,
    custom: scrapeYouhouse,                      // agency's own current list on its home page (about 10 rooms)
    listUrl: () => 'https://youhousehk.com/index-en', detailRe: /youhousehk\.com/, section: 'coliving', sortedNewest: false,
  },
  {
    key: 'flatio', name: 'Flatio', origin: 'https://www.flatio.com', mode: 'html', verified: false,
    blocked: 'Listings load only through /api/ and /search/offer-card, which flatio.com robots.txt disallows. Use the extension while browsing.',
    listUrl: () => 'https://www.flatio.com/s/Hong_Kong', detailRe: /flatio\.com/, sortedNewest: false,
  },
];
