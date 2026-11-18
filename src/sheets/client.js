// Google Sheets I/O via a service account. Also a local-CSV fallback so everything can run offline for tests/demos.
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { CONFIG, ROOT } from '../config.js';

let _sheets = null;
let _fake = null;
/** Tests: route every read/write to an in-memory fake ({ readTable, readRange, writeTable, writeRange, appendRows }). */
export function useFakeSheets(fake) { _fake = fake; }
async function api() {
  if (_sheets) return _sheets;
  const { sheets } = await import('@googleapis/sheets');
  const { GoogleAuth } = await import('google-auth-library');
  // Vercel: put the whole service-account JSON in GOOGLE_SERVICE_ACCOUNT_JSON. Local: a key file path.
  const json = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  const auth = new GoogleAuth({
    ...(json ? { credentials: JSON.parse(json) } : { keyFile: CONFIG.googleKeyFile }),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  _sheets = sheets({ version: 'v4', auth });
  return _sheets;
}

/** Read a whole tab as array of objects (header row = keys). source: 'sheet' | 'local' */
export async function readTable(tab, { source = process.env.TABLE_SOURCE || 'sheet' } = {}) {
  if (_fake && source !== 'local') return _fake.readTable(tab);
  if (source === 'local') {
    const f = path.join(ROOT, 'data', 'raw_sheets', `${tab}.csv`);
    return parse(fs.readFileSync(f, 'utf8'), { columns: true, skip_empty_lines: true, relax_column_count: true });
  }
  const s = await api();
  const res = await s.spreadsheets.values.get({ spreadsheetId: CONFIG.spreadsheetId, range: `'${tab}'`, valueRenderOption: 'UNFORMATTED_VALUE' });
  const [header = [], ...rows] = res.data.values || [];
  return rows.map(r => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

export async function readRange(range) {
  if (_fake) return _fake.readRange(range);
  const s = await api();
  const res = await s.spreadsheets.values.get({ spreadsheetId: CONFIG.spreadsheetId, range, valueRenderOption: 'UNFORMATTED_VALUE' });
  return res.data.values || [];
}

/** Replace a tab's contents (creates the tab if missing). rows = 2D array incl. header. */
export async function writeTable(tab, rows) {
  if (_fake) return _fake.writeTable(tab, rows);
  const s = await api();
  const meta = await s.spreadsheets.get({ spreadsheetId: CONFIG.spreadsheetId, fields: 'sheets.properties' });
  let sheet = meta.data.sheets.find(x => x.properties.title === tab);
  const needRows = rows.length + 50, needCols = Math.max(...rows.map(r => r.length), 1) + 2;
  if (!sheet) {
    const r = await s.spreadsheets.batchUpdate({ spreadsheetId: CONFIG.spreadsheetId, requestBody: { requests: [{ addSheet: { properties: { title: tab, gridProperties: { rowCount: needRows, columnCount: needCols, frozenRowCount: 1 } } } }] } });
    sheet = r.data.replies[0].addSheet;
  } else {
    const gp = sheet.properties.gridProperties;
    if (gp.rowCount < needRows || gp.columnCount < needCols) {
      await s.spreadsheets.batchUpdate({ spreadsheetId: CONFIG.spreadsheetId, requestBody: { requests: [{ updateSheetProperties: { properties: { sheetId: sheet.properties.sheetId, gridProperties: { rowCount: Math.max(gp.rowCount, needRows), columnCount: Math.max(gp.columnCount, needCols) } }, fields: 'gridProperties.rowCount,gridProperties.columnCount' } }] } });
    }
  }
  await s.spreadsheets.values.clear({ spreadsheetId: CONFIG.spreadsheetId, range: `'${tab}'` });
  // chunk to stay under request size limits
  const CH = 2000;
  for (let i = 0; i < rows.length; i += CH) {
    await s.spreadsheets.values.update({
      spreadsheetId: CONFIG.spreadsheetId, range: `'${tab}'!A${i + 1}`, valueInputOption: 'RAW',
      requestBody: { values: rows.slice(i, i + CH).map(r => r.map(v => (v == null ? '' : v))) },
    });
  }
}

export async function writeRange(range, values, raw = true) {
  if (_fake) return _fake.writeRange(range, values);
  const s = await api();
  await s.spreadsheets.values.update({ spreadsheetId: CONFIG.spreadsheetId, range, valueInputOption: raw ? 'RAW' : 'USER_ENTERED', requestBody: { values } });
}

export async function appendRows(tab, values) {
  if (_fake) return _fake.appendRows(tab, values);
  const s = await api();
  await s.spreadsheets.values.append({ spreadsheetId: CONFIG.spreadsheetId, range: `'${tab}'!A1`, valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS', requestBody: { values } });
}

/** Objects -> 2D array with header. */
export function toGrid(objs, cols) {
  return [cols, ...objs.map(o => cols.map(c => {
    const v = o[c];
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return v == null ? '' : v;
  }))];
}
