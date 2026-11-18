/**
 * Runs LiveRentals.gs on this computer with stand-ins for the Google services, so it can be tested before pasting
 * it into the Sheet. Web requests go through curl; sheets are in-memory tables loaded from / saved to CSV.
 *
 *   node apps_script/test_harness.js                       full run
 *   TEST_AREAS=3 TEST_HMAS=3 TEST_BUDGET_MS=15000 node ... small run that also forces the resume-across-runs path
 *
 * Reads output/maps/*.csv (written by `python -m hk_living_cost.build_maps`); writes output/apps_script_test/*.csv.
 */
const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const MAPS = path.join(ROOT, 'output', 'maps');
const OUT = path.join(ROOT, 'output', 'apps_script_test');

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.map(r => r.map(v => (v !== '' && !isNaN(v) && !/^0\d/.test(v) ? Number(v) : v)));
}

function toCsv(values) {
  return values.map(r => r.map(v => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\n');
}

class Range {
  constructor(sheet, r, c, nr, nc) { Object.assign(this, {sheet, r, c, nr, nc}); }
  setValues(v) {
    if (v.length !== this.nr || v[0].length !== this.nc) throw new Error('setValues size mismatch');
    v.forEach((row, i) => { this.sheet.data[this.r - 1 + i] = this.sheet.data[this.r - 1 + i] || []; 
      row.forEach((x, j) => { this.sheet.data[this.r - 1 + i][this.c - 1 + j] = x; }); });
  }
  getValues() {
    return Array.from({length: this.nr}, (_, i) => Array.from({length: this.nc},
      (_, j) => { const v = (this.sheet.data[this.r - 1 + i] || [])[this.c - 1 + j]; return v === undefined ? '' : v; }));
  }
}

class Sheet {
  constructor(name, data = []) { this.name = name; this.data = data; this.hidden = false; }
  getName() { return this.name; }
  getLastRow() { return this.data.length; }
  getLastColumn() { return Math.max(0, ...this.data.map(r => r.length)); }
  getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
  getDataRange() { return new Range(this, 1, 1, this.getLastRow(), this.getLastColumn()); }
  clear() { this.data = []; return this; }
  hideSheet() { this.hidden = true; }
  setFrozenRows() {}
}

const sheets = {};
const spreadsheet = {
  getSheetByName: n => sheets[n] || null,
  insertSheet: n => (sheets[n] = new Sheet(n)),
};
for (const f of fs.existsSync(MAPS) ? fs.readdirSync(MAPS) : []) {
  if (f.endsWith('.csv')) sheets[f.slice(0, -4)] = new Sheet(f.slice(0, -4), parseCsv(fs.readFileSync(path.join(MAPS, f), 'utf8')));
}
const limit = (name, n, keep) => {
  if (!n || !sheets[name]) return;
  const [head, ...rows] = sheets[name].data;
  const k = head.indexOf('source');
  const picked = rows.filter(r => keep(r, k)).slice(0, n);
  sheets[name].data = [head, ...picked, ...rows.filter(r => !keep(r, k))];
};
limit('Map_Midland_Areas', Number(process.env.TEST_AREAS), () => true);
limit('Map_Neighbourhood', Number(process.env.TEST_HMAS), (r, k) => r[k] === 'Centaline');

const props = {};
let fetches = 0;
global.SpreadsheetApp = {getActive: () => spreadsheet, getUi: () => ({createMenu: () => ({})})};
global.PropertiesService = {getScriptProperties: () => ({
  getProperty: k => (k in props ? props[k] : null),
  setProperty: (k, v) => { if (v.length > 9000) throw new Error(`property ${k} too large: ${v.length}`); props[k] = v; },
  deleteProperty: k => { delete props[k]; },
})};
global.LockService = {getScriptLock: () => ({tryLock: () => true, releaseLock: () => {}})};
global.ScriptApp = {getProjectTriggers: () => [], deleteTrigger: () => {}};
global.Utilities = {
  sleep: ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
  formatDate: (d, tz, fmt) => {
    const t = new Date(d.getTime() + 8 * 3600e3).toISOString();
    return fmt.replace('yyyy', t.slice(0, 4)).replace('MM', t.slice(5, 7)).replace('dd', t.slice(8, 10))
      .replace('HH', t.slice(11, 13)).replace('mm', t.slice(14, 16));
  },
};
global.UrlFetchApp = {fetch: (url, opts = {}) => {
  fetches++;
  const args = ['-sS', '-L', '--compressed', '--max-time', '60', '-w', '\n%{http_code}'];
  for (const [k, v] of Object.entries(opts.headers || {})) args.push('-H', `${k}: ${v}`);
  args.push(url);
  const out = execFileSync('curl', args, {maxBuffer: 64 * 1024 * 1024}).toString('utf8');
  const cut = out.lastIndexOf('\n');
  const code = Number(out.slice(cut + 1));
  const body = out.slice(0, cut);
  return {getResponseCode: () => code, getContentText: () => body};
}};

const gs = require('./LiveRentals.gs');
if (process.env.TEST_BUDGET_MS) gs.CFG.TIME_BUDGET_MS = Number(process.env.TEST_BUDGET_MS);

const t0 = Date.now();
gs.startRefresh();
let runs = 1;
while (gs.loadJob()) { gs.continueRefresh(); runs++; }

fs.mkdirSync(OUT, {recursive: true});
for (const name of ['Live_Rentals', 'Rent_Summary', 'Rent_Snapshots', 'Scrape_Log']) {
  if (sheets[name]) fs.writeFileSync(path.join(OUT, name + '.csv'), '\uFEFF' + toCsv(sheets[name].data));
}
console.log(`script runs: ${runs}, web requests: ${fetches}, seconds: ${Math.round((Date.now() - t0) / 1000)}`);
console.log(`Live_Rentals rows: ${sheets.Live_Rentals.getLastRow() - 1}, Rent_Summary rows: ${sheets.Rent_Summary.getLastRow() - 1}`);
