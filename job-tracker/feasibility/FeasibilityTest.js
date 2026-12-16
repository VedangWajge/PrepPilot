/**
 * THROWAWAY. Paste this into the Apps Script project of a COPY of the tracker Sheet, never into
 * the live one. It is the Apps Script half of the scripts.run feasibility test (spec 8.7, #36).
 *
 * It relies on `COL`, `CFG` and `STATUSES` from the copy's own Code.js, so paste it as a second
 * file next to Code.js. It writes only to the "Salary / CTC" cell (column O) of one row, only
 * through feasibilityWrite, and only in the copy.
 *
 * In the copy, NEVER run setup(): it would install the 7 AM trigger, so the copy would read your
 * Gmail and email you every day. Use feasibilityInstallEditTrigger() for the trigger check. The
 * runbook allows ONE manual dailyRun() in the copy (check 4); never schedule it.
 */

const FEASIBILITY_VERSION = 'feasibility-1';
const FEASIBILITY_LOCK_MS = 30000;   // the same wait the spec gives the real api* functions
// The one column this test may write. A function, because Apps Script may load this file before Code.js.
function feasibilityCol_() { return COL.SAL; }

/** Like the real apiPing: no lock, no writes. */
function feasibilityPing() {
  const present = ['dailyRun', 'recordManualEdit', 'setup'].filter(n => typeof globalThis[n] === 'function');
  const sheet = SpreadsheetApp.getActive().getSheetByName(CFG.SHEET);
  return {
    ok: true,
    scriptVersion: FEASIBILITY_VERSION,
    functions: present,
    sheetName: sheet ? sheet.getName() : null,
    staleDays: typeof staleDays === 'function' ? staleDays() : null,
  };
}

function findRowByAppId_(sheet, appId) {
  const last = sheet.getLastRow();
  if (last < 2) return 0;
  const ids = sheet.getRange(2, COL.APP_ID, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]).trim() === String(appId)) return i + 2;
  return 0;
}

/** Reads the test cell, so the caller knows what to expect. Takes no lock. */
function feasibilityRead(appId) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(CFG.SHEET);
  const row = findRowByAppId_(sheet, appId);
  if (!row) return { ok: false, error: 'not_found' };
  return { ok: true, value: sheet.getRange(row, feasibilityCol_()).getValue() };
}

/**
 * Optimistic write: changes the cell only if it still holds `expected`. Same lock as dailyRun.
 * Returns {ok:false, error:'busy'} after 30 s without the lock, and {ok:false, error:'conflict'}
 * with the live value, and writes nothing in either case.
 */
function feasibilityWrite(appId, expected, value) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(FEASIBILITY_LOCK_MS)) return { ok: false, error: 'busy' };
  try {
    const sheet = SpreadsheetApp.getActive().getSheetByName(CFG.SHEET);
    const row = findRowByAppId_(sheet, appId);
    if (!row) return { ok: false, error: 'not_found' };
    const cell = sheet.getRange(row, feasibilityCol_());
    const actual = cell.getValue();
    if (String(actual) !== String(expected)) {
      return { ok: false, error: 'conflict', conflicts: [{ col: feasibilityCol_(), expected: expected, actual: actual }] };
    }
    cell.setValue(value);
    return { ok: true, value: value };
  } finally {
    lock.releaseLock();
  }
}

/** Holds the script lock for `seconds` (at most 60), to test what a caller sees while dailyRun runs. */
function feasibilityHoldLock(seconds) {
  const hold = Math.max(1, Math.min(60, Number(seconds) || 10));
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return { ok: false, error: 'busy' };
  try {
    Utilities.sleep(hold * 1000);
    return { ok: true, heldSeconds: hold };
  } finally {
    lock.releaseLock();
  }
}

/** Can a Script Property be written and removed (what the onEdit trigger needs for manual:<appId>)? */
function feasibilityProps() {
  const props = PropertiesService.getScriptProperties();
  props.setProperty('feasibility_probe', 'x');
  const wrote = props.getProperty('feasibility_probe') === 'x';
  props.deleteProperty('feasibility_probe');
  return { ok: wrote && props.getProperty('feasibility_probe') === null };
}

/** Installs only the onEdit trigger (recordManualEdit). Run it from the editor, then edit a cell. */
function feasibilityInstallEditTrigger() {
  const have = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'recordManualEdit');
  if (!have) ScriptApp.newTrigger('recordManualEdit').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
  return { ok: true, alreadyInstalled: have };
}

/**
 * Does Spreadsheet.copy work when called through the API? It makes one copy named "feasibility
 * probe copy" and returns its URL. Delete that file by hand afterwards.
 */
function feasibilityCopyProbe() {
  const copy = SpreadsheetApp.getActive().copy('feasibility probe copy');
  return { ok: true, url: copy.getUrl() };
}

/**
 * Run from the editor, not through the API. Prints the scopes this script's token has been
 * granted, which are the scopes a scripts.run caller must hold. It adds the external_request
 * scope to THIS COPY (the live script is untouched). Read the log, then delete this function.
 */
function feasibilityListScopes() {
  const token = ScriptApp.getOAuthToken();
  const reply = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token));
  const scopes = String(JSON.parse(reply.getContentText()).scope || '').split(' ').filter(Boolean).sort();
  console.log(scopes.join('\n'));
  return { ok: true, scopes: scopes };
}
