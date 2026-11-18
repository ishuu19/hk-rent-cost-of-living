/**
 * HK Home Finder: Sheets relay. Lets the Vercel app read and write THIS spreadsheet without a Google Cloud
 * service account. Every request must carry the secret key below (also stored in Vercel as SHEETS_RELAY_KEY).
 *
 * Install (once): Extensions > Apps Script > paste this file > Deploy > New deployment > type "Web app",
 * Execute as: Me, Who has access: Anyone > Deploy > copy the Web app URL into Vercel as SHEETS_RELAY_URL.
 */
const RELAY_KEY = 'PASTE_SHEETS_RELAY_KEY';   // same value as SHEETS_RELAY_KEY in Vercel

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out({ error: 'bad JSON' }); }
  if (req.key !== RELAY_KEY) return out({ error: 'unauthorized' });
  try {
    const ss = SpreadsheetApp.getActive();
    const tz = ss.getSpreadsheetTimeZone();
    const clean = rows => rows.map(r => r.map(v => (v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd HH:mm') : v)));
    switch (req.op) {
      case 'readTable': {
        const sh = ss.getSheetByName(req.tab);
        if (!sh || sh.getLastRow() === 0) return out({ values: [] });
        return out({ values: clean(sh.getDataRange().getValues()) });
      }
      case 'readRange':
        return out({ values: clean(ss.getRange(req.range).getValues()) });
      case 'writeTable': {
        const rows = req.rows || [];
        let sh = ss.getSheetByName(req.tab) || ss.insertSheet(req.tab);
        const width = Math.max(1, ...rows.map(r => r.length));
        const grid = rows.map(r => { const x = r.slice(); while (x.length < width) x.push(''); return x; });
        if (sh.getMaxRows() < grid.length + 1) sh.insertRowsAfter(sh.getMaxRows(), grid.length + 1 - sh.getMaxRows());
        if (sh.getMaxColumns() < width) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns());
        sh.clearContents();
        if (grid.length) sh.getRange(1, 1, grid.length, width).setValues(grid);
        if (grid.length) sh.setFrozenRows(1);
        return out({ ok: true, rows: grid.length });
      }
      case 'writeRange': {
        const v = req.values || [];
        if (!v.length) return out({ ok: true });
        const width = Math.max(...v.map(r => r.length));
        const grid = v.map(r => { const x = r.slice(); while (x.length < width) x.push(''); return x; });
        ss.getRange(req.range).offset(0, 0, grid.length, width).setValues(grid);
        return out({ ok: true });
      }
      case 'appendRows': {
        const v = req.values || [];
        const sh = ss.getSheetByName(req.tab) || ss.insertSheet(req.tab);
        if (v.length) {
          const width = Math.max(...v.map(r => r.length));
          sh.getRange(sh.getLastRow() + 1, 1, v.length, width).setValues(v.map(r => { const x = r.slice(); while (x.length < width) x.push(''); return x; }));
        }
        return out({ ok: true });
      }
      case 'ping':
        return out({ ok: true, title: ss.getName() });
      default:
        return out({ error: 'unknown op' });
    }
  } catch (err) {
    return out({ error: String(err && err.message || err) });
  }
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------- Auto-recalculate the Finder when an input changes ----------------
// Run installAutoRecalc() ONCE from the Apps Script editor (Run button, then allow access).
// After that, editing any yellow input cell (Finder!B5:B18) recalculates the Finder by itself.
const RESCORE_URL = 'https://hk-home-finder-ishuu19s-projects.vercel.app/api/rescore?key=PASTE_RESCORE_KEY';
const VERCEL_BYPASS = 'PASTE_VERCEL_BYPASS';

function installAutoRecalc() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'autoRecalc').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('autoRecalc').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
  SpreadsheetApp.getActive().toast('Auto-recalculate is on. Change any yellow cell on Finder.');
}

function autoRecalc(e) {
  const r = e && e.range;
  if (!r || r.getSheet().getName() !== 'Finder') return;
  if (r.getColumn() > 2 || r.getLastColumn() < 2 || r.getLastRow() < 5 || r.getRow() > 18) return; // inputs only
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(90000)) return;
  try {
    const status = r.getSheet().getRange('C19');
    status.setValue('Calculating…');
    SpreadsheetApp.flush();
    const res = UrlFetchApp.fetch(RESCORE_URL, { headers: { 'x-vercel-protection-bypass': VERCEL_BYPASS }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) status.setValue('Update failed (' + res.getResponseCode() + ')');
  } finally { lock.releaseLock(); }
}
