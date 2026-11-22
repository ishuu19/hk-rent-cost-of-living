/**
 * Commute auto-run for the Finder sheet. Paste as a NEW file in Extensions > Apps Script (next to Relay.gs).
 * Edit the two PASTE_ lines, then run installCommuteAuto() ONCE (Run button, allow access).
 * After that the commute table fills by itself whenever any of these change:
 *   Finder B7 school, B8 work, B17 commute mode, B18 time to go to work, B19 time to go to school, B24:B26 the 3 area names.
 * It reacts to typed edits at once and also checks every minute, so areas filled in by formulas are caught too.
 */
const COMMUTE_URL = 'https://hk-home-finder-ishuu19s-projects.vercel.app/api/commute?key=PASTE_COMMUTE_KEY';
const COMMUTE_BYPASS = 'PASTE_VERCEL_BYPASS';           // same value as in Relay.gs
const COMMUTE_WATCH = ['B6', 'B7', 'B16', 'B17', 'B18', 'P24', 'P25', 'P26'];

function installCommuteAuto() {
  ScriptApp.getProjectTriggers().filter(t => ['commuteOnEdit', 'commuteTick'].indexOf(t.getHandlerFunction()) >= 0).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('commuteOnEdit').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
  ScriptApp.newTrigger('commuteTick').timeBased().everyMinutes(1).create();
  PropertiesService.getScriptProperties().deleteProperty('commuteSig');
  commuteTick();
  SpreadsheetApp.getActive().toast('Commute auto-run is on.');
}

function commuteSignature_() {
  const sh = SpreadsheetApp.getActive().getSheetByName('Finder');
  return COMMUTE_WATCH.map(a => String(sh.getRange(a).getDisplayValue()).trim().toLowerCase()).join('|');
}

function commuteOnEdit(e) { commuteTick(); }

function commuteTick() {
  const props = PropertiesService.getScriptProperties();
  const sig = commuteSignature_();
  if (sig === props.getProperty('commuteSig')) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;                       // another run is in progress; the next tick retries
  try {
    if (sig === props.getProperty('commuteSig')) return;
    const sh = SpreadsheetApp.getActive().getSheetByName('Finder');
    // also runs when the areas are cleared: the server then empties the commute rows
    SpreadsheetApp.getActive().getSheetByName('Live_Routes').getRange('P2').setValue('Commute: calculating…');
    SpreadsheetApp.flush();
    const res = UrlFetchApp.fetch(COMMUTE_URL, { headers: { 'x-vercel-protection-bypass': COMMUTE_BYPASS }, muteHttpExceptions: true });
    if (res.getResponseCode() === 200 || res.getResponseCode() === 422) props.setProperty('commuteSig', sig);
    else SpreadsheetApp.getActive().getSheetByName('Live_Routes').getRange('P2').setValue('Commute failed (HTTP ' + res.getResponseCode() + '): ' + res.getContentText().replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 200));
  } finally { lock.releaseLock(); }
}
