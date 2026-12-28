'use strict';
// Loads Code.js into a Node vm context with fake Google services, so the
// Apps Script can be tested without Google. Code.js itself has no test code.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

// CODE_JS lets the same tests run against another copy, for example the pre-refactor file.
const CODE_PATH = process.env.CODE_JS || path.join(__dirname, '..', 'Code.js');
const TZ = 'Asia/Kolkata';
const MY_EMAIL = 'me@example.com';

// Names Code.js defines with const/function that the tests need.
const EXPORTS = [
  'CFG', 'COL', 'RANK', 'LOCKED', 'ACTIVE',
  'REJECT_RE', 'ASSESS_RE', 'INTERVIEW_RE', 'OFFER_RE', 'IGNORE_FROM_RE', 'IGNORE_SUBJECT_RE', 'ATS_DOMAINS',
  'dailyRun', 'readRows', 'addNote', 'addApplication', 'setStatus', 'handleMessage', 'markStale',
  'parseWellfoundDigest', 'parseWellfoundConfirmation', 'roleFromSubject', 'displayName', 'senderDomainWord', 'matchRow', 'norm', 'buildTodo',
  'esc', 'dayNum', 'today', 'toDay', 'toSerial', 'fmtDay',
];
// Pure functions added by the refactor. Exported only when present, so the
// same harness runs against the code before and after the refactor.
const OPTIONAL_EXPORTS = [
  'parseApplicationSubject', 'classifyStatusEmail', 'wellfoundUpdateCompany', 'isDuplicate',
  // #35: Review column, notes, duplicate rule
  'duplicateCheck', 'normUrl', 'setCell', 'flagReview', 'NOTE_MAX',
  'canAutoSetStatus', 'appendNoteText', 'isStale', 'buildTodoData',
  // #34: statuses and safeguards
  'STATUSES', 'LEGACY_STATUS', 'AUTO_SET', 'INTERVIEWING', 'canonicalStatus', 'isKnownStatus', 'emailBlockReason',
  'parseStaleDays', 'setup', 'recordManualEdit', 'recordManualStatus', 'loadManual', 'ensureAppIds',
  // #34: status migration
  'planStatusMigration', 'fingerprintText', 'migrateStatuses', 'migrateStatusesDryRun', 'migrateStatusesApply',
  // #24: Indeed parser
  'parseIndeedConfirmation', 'htmlToText',
];

/** Day number (days since 1970-01-01) of a calendar date. */
function dayOf(y, m, d) { return Math.round(Date.UTC(y, m - 1, d) / 86400000); }
function serialOf(day) { return day + 25569; }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Enough of Utilities.formatDate for the two patterns Code.js uses. */
function formatDate(d, tz, pattern) {
  const parts = {};
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(d).forEach(p => { parts[p.type] = p.value; });
  if (pattern === 'yyyy-MM-dd') return parts.year + '-' + parts.month + '-' + parts.day;
  if (pattern === 'dd-MMM-yy') {
    return parts.day + '-' + MONTHS[Number(parts.month) - 1] + '-' + parts.year.slice(2);
  }
  throw new Error('formatDate: unsupported pattern ' + pattern);
}

/** A range on a fake sheet. Formatting calls are recorded and chain. */
function makeRange(sheet, row, col, nRows, nCols) {
  const range = {
    getValues() {
      const out = [];
      for (let r = 0; r < nRows; r++) {
        const line = [];
        for (let c = 0; c < nCols; c++) line.push(sheet.cell(row + r, col + c));
        out.push(line);
      }
      return out;
    },
    getValue() { return sheet.cell(row, col); },
    getRow() { return row; },
    getColumn() { return col; },
    getNumRows() { return nRows; },
    getNumColumns() { return nCols; },
    getSheet() { return sheet.self; },
    setValue(v) { sheet.write(row, col, v); return range; },
    setValues(vals) {
      vals.forEach((line, r) => line.forEach((v, c) => sheet.write(row + r, col + c, v)));
      return range;
    },
  };
  const proxy = new Proxy(range, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return () => proxy; // setFontSize, setBackground, ... : no-ops that chain
    },
  });
  return proxy;
}

/** A fake sheet backed by a 2-D array. Row and column numbers start at 1. */
function makeSheet(name, rows, maxRows) {
  const data = rows.map(r => r.slice());
  const writes = [];
  let max = maxRows || Math.max(data.length + 5, 10);
  const sheet = {
    name,
    data,
    writes,
    cell(r, c) { const line = data[r - 1]; return line && line[c - 1] !== undefined ? line[c - 1] : ''; },
    write(r, c, v) {
      while (data.length < r) data.push([]);
      const line = data[r - 1];
      while (line.length < c) line.push('');
      line[c - 1] = v;
      writes.push({ row: r, col: c, value: v });
    },
    getMaxRows() { return max; },
    insertRowsAfter(after, n) { max += n; },
    getRange(row, col, nRows, nCols) { return makeRange(sheet, row, col, nRows || 1, nCols || 1); },
    clear() { data.length = 0; },
    getName() { return name; },
    getLastRow() { let n = data.length; while (n > 0 && !(data[n - 1] || []).some(v => v !== '')) n--; return n; },
  };
  sheet.self = new Proxy(sheet, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return () => sheet; // setColumnWidth, setFrozenRows, ... : no-ops
    },
  });
  return sheet.self;
}

/** One Sheet1 row (19 columns) from named fields. Dates are day numbers. appId defaults to 'app-<n>'. */
function sheetRow(f, i) {
  const r = new Array(19).fill('');
  r[0] = '=ROW()-1';          // A: formula, must never be written
  r[1] = f.company || '';
  r[2] = f.role || '';
  r[5] = f.source || '';
  r[6] = f.link || '';
  r[7] = f.applied != null ? serialOf(f.applied) : '';
  r[8] = f.status || '';
  r[11] = f.last != null ? serialOf(f.last) : '';
  r[12] = f.next != null ? serialOf(f.next) : '';
  r[13] = '=TODAY()-H';       // N: formula
  r[15] = f.notes || '';
  r[16] = '=IF(...)';         // Q: formula
  r[17] = f.appId !== undefined ? f.appId : 'app-' + (i + 1);
  r[18] = f.review || '';
  return r;
}

const HEADER = ['#', 'Company', 'Role', 'Location', 'Work mode', 'Source', 'Job link', 'Applied', 'Status',
  'Resume', 'Contact', 'Last', 'Next follow-up', 'Days', 'Salary', 'Notes', 'Flag', 'App ID', 'Review'];

/** A fake Gmail message. `daysAgo` is relative to the fixed "today". */
function message(env, m) {
  const when = new env.Date((env.todayDay - (m.daysAgo || 0)) * 86400000 + 6 * 3600000);
  return {
    getId: () => m.id,
    spam: !!m.spam,
    getTo: () => m.to || '',
    getAttachments: () => (m.attachments ? [{}] : []),
    getFrom: () => m.from,
    getSubject: () => m.subject,
    getDate: () => when,
    getPlainBody: () => m.body || '',
    getBody: () => m.html || m.body || '',
  };
}

/**
 * Builds a fresh environment: a vm context with Code.js loaded and fakes for
 * every Google service it uses.
 *   rows:   Sheet1 rows as field objects (see sheetRow)
 *   emails: { query-substring: [message fields] }, or a flat list matched to every query
 *   today:  [y, m, d] in Asia/Kolkata (default 2026-12-15)
 */
function load(opts) {
  const o = opts || {};
  const [y, mo, d] = o.today || [2026, 12, 15];
  const todayDay = dayOf(y, mo, d);
  const fixedMs = todayDay * 86400000 + 9 * 3600000; // 09:00 UTC = 14:30 IST, same calendar day

  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(fixedMs); else super(...args); }
    static now() { return fixedMs; }
  }

  const header = o.header || HEADER;
  const sheet1 = makeSheet('Sheet1', [header].concat((o.rows || []).map(sheetRow)), o.maxRows);
  const sheets = { Sheet1: sheet1 };
  const props = Object.assign({}, o.props || {});
  const sentMail = [];
  const searches = [];
  const env = { todayDay, fixedMs, Date: FixedDate, sheet1, sheets, props, sentMail, searches, triggers: [], uuids: 0,
                copies: [], lockBusy: !!o.lockBusy };

  const allMessages = (o.emails || []).map(m => message(env, m));
  const gmail = {
    search(q) {
      searches.push(q);
      // Each message is returned once, by the first query whose subject filter fits it.
      return [{ getMessages: () => allMessages.filter(m => !m._served && queryFits(q, m) && (m._served = true)) }];
    },
  };

  const context = {
    console,
    Date: FixedDate,
    Math, JSON, String, Number, Array, Object, RegExp, parseInt, decodeURIComponent,
    SpreadsheetApp: {
      getActive: () => ({
        id: 'ss',
        getSheetByName: n => sheets[n] || null,
        insertSheet: n => (sheets[n] = makeSheet(n, [])),
        getUrl: () => 'https://docs.google.com/spreadsheets/d/TEST',
        copy: n => { env.copies.push({ name: n, sheet1: JSON.parse(JSON.stringify(sheet1.data)) });
          return { getUrl: () => 'https://docs.google.com/spreadsheets/d/COPY' + env.copies.length }; },
      }),
    },
    GmailApp: gmail,
    MailApp: { sendEmail: m => sentMail.push(m) },
    Session: { getEffectiveUser: () => ({ getEmail: () => MY_EMAIL }) },
    Utilities: {
      formatDate,
      getUuid: () => 'uuid-' + (++env.uuids),
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      // Like Apps Script: an array of signed bytes.
      computeDigest: (alg, text) => Array.from(crypto.createHash(alg).update(text, 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (k in props ? props[k] : null),
        getProperties: () => Object.assign({}, props),
        setProperty: (k, v) => { props[k] = v; },
        deleteProperty: k => { delete props[k]; },
      }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => !env.lockBusy, releaseLock: () => {} }) },
    ScriptApp: {
      getProjectTriggers: () => env.triggers,
      deleteTrigger: () => {},
      newTrigger: name => {
        const kinds = [];
        const b = new Proxy({}, { get: (t, p) => (p === 'create' ? () => env.triggers.push({ name, kinds }) : (() => { kinds.push(p); return b; })) });
        return b;
      },
    },
  };
  vm.createContext(context);
  const src = fs.readFileSync(CODE_PATH, 'utf8');
  const exportLine = '\n;globalThis.__exports = {' +
    EXPORTS.join(',') + ',' +
    OPTIONAL_EXPORTS.map(n => n + ': typeof ' + n + " === 'undefined' ? undefined : " + n).join(',') + '};';
  vm.runInContext(src + exportLine, context, { filename: 'Code.js' });
  env.code = context.__exports;
  return env;
}

/** Which of Code.js's Gmail queries a message would be found by. */
function queryFits(q, m) {
  if (q.indexOf('in:sent') === 0) return m.getFrom().toLowerCase().indexOf(MY_EMAIL.toLowerCase()) >= 0;
  if (m.getFrom().toLowerCase().indexOf(MY_EMAIL.toLowerCase()) >= 0) return false;
  if (q.indexOf('in:spam') === 0) return !!m.spam;
  if (m.spam) return false;
  const from = m.getFrom().toLowerCase();
  if (q.indexOf('from:jobs-noreply@linkedin.com') === 0) return from.indexOf('jobs-noreply@linkedin.com') >= 0;
  if (q.indexOf('from:hi.wellfound.com') === 0) return from.indexOf('hi.wellfound.com') >= 0;
  if (q.indexOf('from:indeedapply@indeed.com') === 0) return from.indexOf('indeedapply@indeed.com') >= 0;
  return from.indexOf('linkedin.com') < 0 && from.indexOf('wellfound.com') < 0 && from.indexOf('indeedapply@indeed.com') < 0;
}

/** Sheet1 data rows (without the header) as field objects, for assertions. */
function rowsOf(env) {
  return env.sheet1.data.slice(1).filter(r => String(r[1] || '').trim() !== '').map(r => ({
    company: r[1], role: r[2], source: r[5],
    applied: typeof r[7] === 'number' ? r[7] - 25569 : null,
    status: r[8],
    last: typeof r[11] === 'number' ? r[11] - 25569 : null,
    next: typeof r[12] === 'number' ? r[12] - 25569 : null,
    notes: r[15] === undefined ? '' : r[15], // a never-written cell reads as '' in a real Sheet
  }));
}

/** The Review flags in column S of the data rows, in row order. */
function reviewsOf(env) { return env.sheet1.data.slice(1).map(r => (r[18] === undefined ? '' : r[18])); }

/** The App IDs in column R of the data rows, in row order. */
function appIdsOf(env) { return env.sheet1.data.slice(1).map(r => (r[17] === undefined ? '' : r[17])); }

/** A fake installable-onEdit event for a hand edit of `value` into Sheet1 (row, col), applied first. */
function editEvent(env, row, col, value) {
  env.sheet1.write(row, col, value);
  env.sheet1.writes.pop(); // a hand edit, not a script write
  return { range: env.sheet1.getRange(row, col), value };
}

/** Copies a value made inside the vm into plain Node objects, for deepEqual. */
function plain(v) { return JSON.parse(JSON.stringify(v)); }

module.exports = { load, plain, dayOf, serialOf, rowsOf, appIdsOf, reviewsOf, editEvent, sheetRow, TZ, MY_EMAIL };
