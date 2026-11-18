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
