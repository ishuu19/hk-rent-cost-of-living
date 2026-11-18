/**
 * Hong Kong live rental scraper. Runs inside the Google Sheet (Extensions > Apps Script).
 *
 * Sources
 *   Midland Realty     - every live rent listing, via the public JSON feed behind midland.com.hk/en/list/rent.
 *   Centaline Property - latest 24 listings per neighbourhood, read from the normal HTML list pages
 *                        (never /centanetapi/api/, which robots.txt disallows; 1.1 s between pages).
 *
 * First time: run setup() once and accept the permissions. It adds a daily refresh plus a 5-minute
 * "continue" trigger, because Google stops any single script run after 6 minutes.
 *
 * Tabs read:    Map_Midland_Areas, Map_Neighbourhood, Map_Building (filled by the Python project)
 * Tabs written: Live_Rentals, Rent_Summary, Rent_Snapshots, Scrape_Log (+ hidden _Stage while a refresh runs)
 */

const CFG = {
  TZ: 'Asia/Hong_Kong',
  DAILY_HOUR: 6,
  TIME_BUDGET_MS: 4.5 * 60 * 1000,
  STALE_JOB_HOURS: 6,
  MIDLAND_PAGE: 'https://www.midland.com.hk/en/list/rent',
  MIDLAND_API: 'https://data.midland.com.hk/search/v2/properties?ad=true&hash=true&lang=en&currency=HKD' +
    '&unit=feet&search_behavior=normal&tx_type=L&limit=100',
  CENTALINE_LIST: 'https://hk.centanet.com/findproperty/en/list/rent?hmas=',
  MIDLAND_DELAY_MS: 600,
  CENTALINE_DELAY_MS: 1100,
  UA: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
};

const SH = {
  LIVE: 'Live_Rentals', SUMMARY: 'Rent_Summary', SNAP: 'Rent_Snapshots', LOG: 'Scrape_Log', STAGE: '_Stage',
  AREAS: 'Map_Midland_Areas', HOODS: 'Map_Neighbourhood', BUILDINGS: 'Map_Building',
};

const COLUMNS = [
  'listing_id', 'source', 'date_collected', 'district', 'district_method', 'neighbourhood', 'neighbourhood_id',
  'estate', 'building_name', 'latitude', 'longitude', 'monthly_rent', 'size_sqft', 'area_basis', 'rent_per_sqft',
  'rvd_class', 'bedrooms', 'bathrooms', 'furnished', 'property_type', 'features', 'listing_updated', 'source_url',
];
const COL = Object.fromEntries(COLUMNS.map((c, i) => [c, i]));

const SUMMARY_COLUMNS = [
  'date', 'level', 'district', 'neighbourhood', 'listings', 'median_rent', 'p25_rent', 'p75_rent',
  'median_rent_per_sqft_saleable', 'median_size_sqft_saleable', 'median_rent_studio_1bed', 'median_rent_2bed',
  'median_rent_3bed_plus', 'midland_listings', 'centaline_listings',
];


// ------------------------------------------------------------------ menu, setup, triggers
function onOpen() {
  SpreadsheetApp.getUi().createMenu('HK Rentals')
    .addItem('Refresh listings now', 'startRefresh')
    .addItem('Continue a running refresh', 'continueRefresh')
    .addItem('Install daily triggers', 'setup')
    .addToUi();
}

function setup() {
  const ss = SpreadsheetApp.getActive();
  [SH.LIVE, SH.SUMMARY, SH.SNAP, SH.LOG].forEach(name => ss.getSheetByName(name) || ss.insertSheet(name));
  const snap = ss.getSheetByName(SH.SNAP);
  if (snap.getLastRow() === 0) writeTable(snap, [SUMMARY_COLUMNS]);
  const log = ss.getSheetByName(SH.LOG);
  if (log.getLastRow() === 0) writeTable(log, [['time_hkt', 'step', 'message']]);

  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('startRefresh').timeBased().atHour(CFG.DAILY_HOUR).everyDays(1).inTimezone(CFG.TZ).create();
  ScriptApp.newTrigger('continueRefresh').timeBased().everyMinutes(5).create();
  logStep('setup', `Triggers installed: daily refresh at ${CFG.DAILY_HOUR}:00 HKT, continue every 5 minutes`);
}


// ------------------------------------------------------------------ refresh job (resumable)
function startRefresh() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const old = loadJob();
    if (old && Date.now() - old.startedMs < CFG.STALE_JOB_HOURS * 3600e3) {
      logStep('start', 'A refresh is already running - left it alone');
      return;
    }
    const areas = readTable(SH.AREAS).map(r => String(r.dist_id)).filter(Boolean);
    const hmas = readTable(SH.HOODS).filter(r => r.source === 'Centaline').map(r => String(r.neighbourhood_id));
    if (!areas.length) throw new Error(`Tab ${SH.AREAS} is empty - it lists the Midland areas to scrape`);
    const tasks = areas.map(id => ['M', id]).concat(hmas.map(id => ['C', id.replace('CEN-', '')]));
    const stage = getOrCreate(SH.STAGE);
    stage.clear();
    writeTable(stage, [COLUMNS]);
    stage.hideSheet();
    saveJob({startedMs: Date.now(), collected: nowHkt(), tasks, i: 0, page: 1, token: null, errors: 0});
    logStep('start', `Refresh started: ${areas.length} Midland areas + ${hmas.length} Centaline neighbourhoods`);
  } finally {
    lock.releaseLock();
  }
  continueRefresh();
}

function continueRefresh() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const job = loadJob();
    if (!job) return;
    const t0 = Date.now();
    const maps = loadMaps();
    let buffer = [];
    const flush = () => {
      appendRows(SpreadsheetApp.getActive().getSheetByName(SH.STAGE), buffer);
      buffer = [];
      saveJob(job);
    };
    while (job.i < job.tasks.length && Date.now() - t0 < CFG.TIME_BUDGET_MS) {
      const [src, id] = job.tasks[job.i];
      try {
        if (src === 'M') {
          const res = midlandPage(job, id, maps);
          buffer.push(...res.rows);
          if (res.more) { job.page++; } else { job.i++; job.page = 1; }
        } else {
          buffer.push(...centalinePage(id, job.collected, maps));
          job.i++;
        }
      } catch (e) {
        job.errors++;
        logStep('error', `${src === 'M' ? 'Midland area' : 'Centaline'} ${id}: ${e.message}`);
        job.i++;
        job.page = 1;
      }
      if (buffer.length >= 2000) flush();
    }
    flush();
    if (job.i >= job.tasks.length) finishRefresh(job);
    else logStep('progress', `${job.i}/${job.tasks.length} tasks done, will continue in the next run`);
  } finally {
    lock.releaseLock();
  }
}

function finishRefresh(job) {
  const ss = SpreadsheetApp.getActive();
  const stage = ss.getSheetByName(SH.STAGE);
  const seen = new Set();
  const rows = [];
  let dropped = 0;
  stage.getDataRange().getValues().slice(1).forEach(r => {
    if (seen.has(r[COL.listing_id])) return;
    seen.add(r[COL.listing_id]);
    if (isClean(r)) rows.push(r); else dropped++;
  });
  const live = getOrCreate(SH.LIVE);
  live.clear();
  writeTable(live, [COLUMNS].concat(rows));
  live.setFrozenRows(1);

  const summary = buildSummary(rows, job.collected.slice(0, 10));
  const sumSheet = getOrCreate(SH.SUMMARY);
  sumSheet.clear();
  writeTable(sumSheet, [SUMMARY_COLUMNS].concat(summary));
  sumSheet.setFrozenRows(1);
  const snap = getOrCreate(SH.SNAP);
  if (snap.getLastRow() === 0) writeTable(snap, [SUMMARY_COLUMNS]);
  appendRows(snap, summary);

  stage.clear();
  clearJob();
  const mid = rows.filter(r => r[COL.source] === 'Midland Realty').length;
  logStep('done', `Saved ${rows.length} listings (Midland ${mid}, Centaline ${rows.length - mid}). ` +
    `Removed ${dropped} unusable rows (rent or size out of range). Errors: ${job.errors}. ` +
    `Minutes taken: ${Math.round((Date.now() - job.startedMs) / 60000)}`);
}


// ------------------------------------------------------------------ Midland
function midlandToken() {
  const html = fetchText(CFG.MIDLAND_PAGE, {}, 0);
  const m = html.match(/eyJhbGci[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+/);
  if (!m) throw new Error('Midland guest token not found in page');
  return m[0];
}

function midlandPage(job, distId, maps) {
  if (!job.token) job.token = midlandToken();
  const url = `${CFG.MIDLAND_API}&page=${job.page}&dist_ids=${distId}`;
  const headers = () => ({authorization: 'Bearer ' + job.token, referer: 'https://www.midland.com.hk/',
    accept: 'application/json'});
  let resp = fetchRaw(url, headers(), CFG.MIDLAND_DELAY_MS);
  if (resp.code === 401 || resp.code === 403) {
    job.token = midlandToken();
    resp = fetchRaw(url, headers(), CFG.MIDLAND_DELAY_MS);
  }
  if (resp.code !== 200) throw new Error(`HTTP ${resp.code}`);
  const d = JSON.parse(resp.text);
  const res = d.result || [];
  const rows = res.filter(x => x.serial_no).map(x => midlandRow(x, job.collected, maps));
  return {rows, more: res.length > 0 && job.page * 100 < (d.count || 0)};
}

function midlandRow(x, collected, maps) {
  const loc = x.location || {};
  let area = x.net_area || null;
  let basis = area ? 'saleable' : '';
  if (!area && x.area) { area = x.area; basis = 'gross'; }
  const rent = x.rent_hkd || x.rent || null;
  const misc = ((x.misc || {}).rent || []).map(m => m.name || '').join(', ');
  const sm = x.int_sm_district || {};
  const estate = (x.estate || {}).name || '';
  const building = (x.phase || {}).name || (x.building || {}).name || '';
  const hoodId = 'MID-' + (sm.id || '');
  const where = locate(maps, [estate, building], loc.lat, loc.lon, hoodId);
  const r = new Array(COLUMNS.length).fill('');
  Object.assign(r, {
    [COL.listing_id]: 'MID-' + x.serial_no, [COL.source]: 'Midland Realty', [COL.date_collected]: collected,
    [COL.district]: where.district, [COL.district_method]: where.method,
    [COL.neighbourhood]: sm.name || '', [COL.neighbourhood_id]: hoodId,
    [COL.estate]: estate, [COL.building_name]: building,
    [COL.latitude]: loc.lat || '', [COL.longitude]: loc.lon || '',
    [COL.monthly_rent]: rent || '', [COL.size_sqft]: area || '', [COL.area_basis]: basis,
    [COL.rent_per_sqft]: rent && area ? round1(rent / area) : '',
    [COL.rvd_class]: basis === 'saleable' ? rvdClass(area) : '',
    [COL.bedrooms]: x.bedroom ?? '', [COL.bathrooms]: x.bathroom ?? '',
    [COL.furnished]: /furnish/i.test(misc) ? 'Yes' : '',
    [COL.property_type]: x.hos ? 'HOS' : 'Private residential',
    [COL.features]: misc, [COL.listing_updated]: (x.update_date || '').slice(0, 10), [COL.source_url]: x.url_desc || '',
  });
  return r;
}


// ------------------------------------------------------------------ Centaline (HTML listing cards, no script execution)
function centalinePage(hmaId, collected, maps) {
  const html = fetchText(CFG.CENTALINE_LIST + hmaId, {}, CFG.CENTALINE_DELAY_MS);
  return parseCentalineCards(html, hmaId, collected, maps);
}

function parseCentalineCards(html, hmaId, collected, maps) {
  const hood = maps.hoods['CEN-' + hmaId] || {};
  const chunks = html.split('<div class="list"').slice(1);
  if (chunks.length) chunks[chunks.length - 1] = chunks[chunks.length - 1].split('<script')[0];
  const rows = [];
  chunks.forEach(card => {
    const href = (card.match(/href="(\/findproperty\/en\/detail\/[^"?]+)/) || [])[1];
    if (!href) return;
    const text = htmlText(card);
    const rent = text.match(/Rent \| \$ \| ([\d,]+)/);
    if (!rent) return;
    const sa = text.match(/S\.A\.(?: \| S\.A\.)? \| ([\d,]+) ?ft²/);
    const gfa = text.match(/GFA(?: \| GFA)? \| ([\d,]+) ?ft²/);
    const area = sa ? num(sa[1]) : (gfa ? num(gfa[1]) : null);
    const basis = sa ? 'saleable' : (gfa ? 'gross' : '');
    const rooms = text.match(/(\d+) Rooms?/);
    const title = innerText(card, 'title-lg');
    const name = innerText(card, 'area') || hood.neighbourhood || '';
    const tagBlock = (card.match(/<div class="tag"[^>]*>([\s\S]*?)<\/div>/) || [])[1] || '';
    const features = (tagBlock.match(/<span[^>]*>[\s\S]*?<\/span>/g) || []).map(htmlText).filter(Boolean).join(', ');
    const r0 = num(rent[1]);
    const estate = title.split('・')[0].trim();
    const where = locate(maps, [estate, title], null, null, 'CEN-' + hmaId);
    const r = new Array(COLUMNS.length).fill('');
    Object.assign(r, {
      [COL.listing_id]: 'CEN-' + href.split('_').pop(), [COL.source]: 'Centaline Property',
      [COL.date_collected]: collected, [COL.district]: where.district, [COL.district_method]: where.method,
      [COL.neighbourhood]: name, [COL.neighbourhood_id]: 'CEN-' + hmaId, [COL.estate]: estate, [COL.building_name]: title,
      [COL.latitude]: where.lat ?? '', [COL.longitude]: where.lon ?? '',
      [COL.monthly_rent]: r0 || '', [COL.size_sqft]: area || '', [COL.area_basis]: basis,
      [COL.rent_per_sqft]: r0 && area ? round1(r0 / area) : '',
      [COL.rvd_class]: basis === 'saleable' ? rvdClass(area) : '',
      [COL.bedrooms]: rooms ? Number(rooms[1]) : (/Studio/.test(text) ? 0 : ''),
      [COL.property_type]: 'Private residential', [COL.features]: features,
      [COL.source_url]: 'https://hk.centanet.com' + href,
    });
    rows.push(r);
  });
  return rows;
}

function innerText(html, cls) {
  const m = html.match(new RegExp(`class="${cls}"[^>]*>([\\s\\S]*?)</`));
  return m ? htmlText(m[1]) : '';
}

/** Visible text of an HTML fragment, text pieces joined with " | " (same shape as BeautifulSoup get_text(" | ")). */
function htmlText(html) {
  return html.replace(/<svg[\s\S]*?<\/svg>/g, '<x>').replace(/<!--[\s\S]*?-->/g, '')
    .split(/<[^>]*>/).map(s => decodeEntities(s).replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ');
}

function decodeEntities(s) {
  return s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
}


// ------------------------------------------------------------------ district lookup
function loadMaps() {
  const hoods = {};
  const centroids = [];
  readTable(SH.HOODS).forEach(r => {
    hoods[String(r.neighbourhood_id)] = r;
    if (r.district && r.latitude !== '' && r.longitude !== '') {
      centroids.push([Number(r.latitude), Number(r.longitude), r.district]);
    }
  });
  const buildings = {};
  readTable(SH.BUILDINGS).forEach(r => { buildings[r.estate_key] = r; });
  return {hoods, buildings, centroids};
}

/**
 * Map_Building only lists buildings whose district differs from their neighbourhood's (about 1% of listings), so:
 * building exception > neighbourhood's district > nearest neighbourhood centre (new neighbourhoods only).
 */
function locate(maps, names, lat, lon, hoodId) {
  for (const n of names) {
    const b = maps.buildings[estateKey(n)];
    if (n && b) return {district: b.district, method: 'building_match', lat: b.latitude, lon: b.longitude};
  }
  const h = maps.hoods[hoodId];
  if (h && h.district) {
    return {district: h.district, method: 'neighbourhood', lat: lat || h.latitude, lon: lon || h.longitude};
  }
  if (lat && lon && maps.centroids.length) {
    let best = null;
    let bestD = Infinity;
    const k = Math.cos(lat * Math.PI / 180);
    maps.centroids.forEach(p => {
      const d = (p[0] - lat) ** 2 + ((p[1] - lon) * k) ** 2;
      if (d < bestD) { bestD = d; best = p; }
    });
    if (best && Math.sqrt(bestD) * 111 < 3) return {district: best[2], method: 'nearest_neighbourhood', lat, lon};
  }
  return {district: '', method: 'unknown', lat, lon};
}

function estateKey(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}


// ------------------------------------------------------------------ cleaning + summary
function isClean(r) {
  const rent = Number(r[COL.monthly_rent]);
  const size = r[COL.size_sqft] === '' ? null : Number(r[COL.size_sqft]);
  const psf = r[COL.rent_per_sqft] === '' ? null : Number(r[COL.rent_per_sqft]);
  return rent >= 2000 && rent <= 1000000 && (size === null || (size >= 80 && size <= 20000)) &&
    (psf === null || (psf >= 8 && psf <= 250));
}

function buildSummary(rows, date) {
  const groups = {};
  const add = (key, level, district, hood, r) => {
    (groups[key] = groups[key] || {level, district, hood, rows: []}).rows.push(r);
  };
  rows.forEach(r => {
    const d = r[COL.district] || 'Unknown';
    add('D|' + d, 'district', d, '', r);
    add('N|' + d + '|' + r[COL.neighbourhood], 'neighbourhood', d, r[COL.neighbourhood], r);
  });
  groups.HK = {level: 'hong_kong', district: 'All', hood: '', rows};
  return Object.values(groups)
    .sort((a, b) => (a.level + a.district + a.hood).localeCompare(b.level + b.district + b.hood))
    .map(g => {
      const rents = g.rows.map(r => Number(r[COL.monthly_rent]));
      const sale = g.rows.filter(r => r[COL.area_basis] === 'saleable');
      const beds = test => median(g.rows.filter(r => r[COL.bedrooms] !== '' && test(Number(r[COL.bedrooms])))
        .map(r => Number(r[COL.monthly_rent])));
      const mid = g.rows.filter(r => r[COL.source] === 'Midland Realty').length;
      return [date, g.level, g.district, g.hood, g.rows.length, median(rents), quantile(rents, 0.25),
        quantile(rents, 0.75), round1(median(sale.map(r => Number(r[COL.rent_per_sqft])))),
        median(sale.map(r => Number(r[COL.size_sqft]))), beds(b => b <= 1), beds(b => b === 2), beds(b => b >= 3),
        mid, g.rows.length - mid];
    });
}

function quantile(values, q) {
  const v = values.filter(x => !isNaN(x)).sort((a, b) => a - b);
  if (!v.length) return '';
  const pos = (v.length - 1) * q;
  const lo = Math.floor(pos);
  return Math.round(v[lo] + (v[Math.min(lo + 1, v.length - 1)] - v[lo]) * (pos - lo));
}

function median(values) { return quantile(values, 0.5); }


// ------------------------------------------------------------------ small helpers
function rvdClass(sqft) {
  const m2 = sqft / 10.7639;
  return m2 < 40 ? 'A' : m2 < 70 ? 'B' : m2 < 100 ? 'C' : m2 < 160 ? 'D' : 'E';
}

function num(s) { const v = Number(String(s).replace(/,/g, '')); return isNaN(v) ? null : v; }
function round1(x) { return x === '' || isNaN(x) ? '' : Math.round(x * 10) / 10; }
function nowHkt() { return Utilities.formatDate(new Date(), CFG.TZ, 'yyyy-MM-dd HH:mm'); }

function fetchRaw(url, headers, delayMs) {
  for (let attempt = 1; ; attempt++) {
    Utilities.sleep(delayMs);
    const resp = UrlFetchApp.fetch(url, {headers: Object.assign({'user-agent': CFG.UA}, headers), muteHttpExceptions: true});
    const code = resp.getResponseCode();
    if ((code === 429 || code >= 500) && attempt < 3) { Utilities.sleep(3000 * attempt); continue; }
    return {code, text: resp.getContentText()};
  }
}

function fetchText(url, headers, delayMs) {
  const r = fetchRaw(url, headers, delayMs);
  if (r.code !== 200) throw new Error(`HTTP ${r.code} for ${url}`);
  return r.text;
}

function getOrCreate(name) {
  const ss = SpreadsheetApp.getActive();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function readTable(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return [];
  const [head, ...rows] = sh.getDataRange().getValues();
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

function writeTable(sheet, values) {
  if (values.length) sheet.getRange(1, 1, values.length, values[0].length).setValues(values);
}

function appendRows(sheet, values) {
  if (values.length) sheet.getRange(sheet.getLastRow() + 1, 1, values.length, values[0].length).setValues(values);
}

function logStep(step, message) {
  const sh = getOrCreate(SH.LOG);
  if (sh.getLastRow() === 0) writeTable(sh, [['time_hkt', 'step', 'message']]);
  appendRows(sh, [[nowHkt(), step, message]]);
  console.log(`[${step}] ${message}`);
}

function loadJob() {
  const s = PropertiesService.getScriptProperties().getProperty('job');
  return s ? JSON.parse(s) : null;
}

function saveJob(job) { PropertiesService.getScriptProperties().setProperty('job', JSON.stringify(job)); }
function clearJob() { PropertiesService.getScriptProperties().deleteProperty('job'); }

if (typeof module !== 'undefined') {
  module.exports = {CFG, SH, COLUMNS, startRefresh, continueRefresh, parseCentalineCards, htmlText, buildSummary,
    loadJob, setup};
}
