/**
 * JOB TRACKER AUTOMATION (Google Apps Script)
 * Runs daily: reads Gmail -> updates this sheet -> builds a "Today" to-do tab -> emails it to you.
 *
 * SETUP (5 min)
 *  1. In your tracker sheet: Extensions > Apps Script. Delete any code, paste this file, Save.
 *  2. Project Settings (gear icon) > set Time zone to (GMT+05:30) India Standard Time.
 *  3. Pick function "setup" in the toolbar > Run. Approve the permissions
 *     (Google shows an "unverified app" warning because it's your own script: Advanced > Go to project).
 *  4. Done. It syncs now, then every day at ~7 AM. Run "dailyRun" any time to sync on demand.
 *  After pasting a new version, run "setup" once more: it reinstalls both triggers (the daily run and
 *  the onEdit trigger that records your hand edits to Status).
 *
 * SAFE BY DESIGN
 *  - Never writes to columns A, N, Q (your formulas): setCell refuses them. On existing rows it fills
 *    in only a missing App ID (column R), plus the status, dates, Review flag (S) and notes it changes.
 *  - Notes (column P) are only ever appended to, never cut or overwritten.
 *  - Rows that need your eye get Review = "Needs Review" in column S, with the reason added to Notes.
 *  - Never changes rows that are On Hold / Technical Interview / HR Interview / Offer / Accepted /
 *    Withdrawn. Emails about those rows are listed under "Review" instead.
 *  - Only moves a status "up" (Applied -> Assessment -> Interview Scheduled). Never downgrades.
 *  - When you change a status by hand (column I), emails dated before that change are skipped
 *    and listed under "Review", so the script never undoes your edit.
 *  - Emails it can't match to a row are listed under "Review" in the to-do instead of guessed.
 *  - Old status names (Referral Asked, Online Assessment, Interview) are read as their new names
 *    until migrateStatuses renames them in the Sheet.
 *
 * TESTS
 *  The "PURE LOGIC" section uses no Google services. The tests in job-tracker/apps-script/tests
 *  run this whole file in Node with fake Google services: node --test job-tracker/apps-script/tests
 */

const CFG = {
  SHEET: 'Sheet1',
  TODAY_TAB: 'Today',
  LOOKBACK: 'newer_than:3d',   // Gmail window scanned each run (already-seen emails are skipped)
  STALE_DAYS: 45,              // default; Script Property STALE_DAYS (7-365) overrides it
  FOLLOWUP_GAP_DAYS: 7,        // New applications get Next Follow-up = applied + this
  UPCOMING_DAYS: 3,            // "Coming up" window in the to-do
  SEND_EMAIL: true,
  RUN_HOUR: 7,                 // daily trigger hour (script time zone)
  TZ: 'Asia/Kolkata'
};

const COL = { COMPANY: 2, ROLE: 3, LOC: 4, MODE: 5, SRC: 6, LINK: 7, APPLIED: 8, STATUS: 9, RESUME: 10,
              CONTACT: 11, LAST: 12, NEXT: 13, DAYS: 14, SAL: 15, NOTES: 16, FLAG: 17, APP_ID: 18, REVIEW: 19 };
const FORMULA_COLS = [1, 14, 17];   // A, N, Q: never written
const NEEDS_REVIEW = 'Needs Review';
const NOTE_MAX = 50000;             // Google Sheets cell limit

// The 15 statuses, in display order (spec 6.3).
const STATUSES = ['Wishlist', 'Applied', 'Referral Requested', 'Assessment', 'Assessment Submitted', 'Shortlisted',
                  'Interview Scheduled', 'Technical Interview', 'HR Interview', 'On Hold', 'Offer', 'Accepted', 'Rejected', 'Withdrawn', 'Ghosted'];
// Old Sheet values and their new names. Read as the new name until migrateStatuses rewrites column I.
const LEGACY_STATUS = { 'Referral Asked': 'Referral Requested', 'Online Assessment': 'Assessment', 'Interview': 'Interview Scheduled' };
// Automation only moves a row up this ladder. Rejected and Ghosted are outcomes, handled separately.
const RANK = { 'Wishlist': 0, 'Applied': 1, 'Referral Requested': 1, 'Ghosted': 1, 'Assessment': 2, 'Assessment Submitted': 2,
               'Shortlisted': 3, 'Interview Scheduled': 3, 'Technical Interview': 4, 'HR Interview': 4,
               'Offer': 5, 'Accepted': 6 };
// Never changed by automation. An email about one of these rows goes to Review.
const LOCKED = ['On Hold', 'Technical Interview', 'HR Interview', 'Offer', 'Accepted', 'Withdrawn'];
// The only statuses automation may set.
const AUTO_SET = ['Applied', 'Assessment', 'Interview Scheduled', 'Offer', 'Rejected', 'Ghosted'];
// Get follow-ups and appear in the to-do.
const ACTIVE = ['Applied', 'Referral Requested', 'Assessment', 'Assessment Submitted', 'Shortlisted',
                'Interview Scheduled', 'Technical Interview', 'HR Interview'];
const INTERVIEWING = ['Interview Scheduled', 'Technical Interview', 'HR Interview'];

const REJECT_RE = /(unfortunately|not moving forward|other candidates|not been selected|not selected|regret to inform|will not be proceeding|decided not to (move|proceed|continue)|unable to (offer|proceed|move))/i;
const ASSESS_RE = /(assessment|coding test|online test|hackerrank|codility|take-home|aptitude test|screening call|coding round)/i;
const INTERVIEW_RE = /(interview|shortlisted|next round|schedule a call|invite you to (a|an|the)|call with (our|the) (team|recruiter|hiring))/i;
// "Thank you for applying", "we received your application": an acknowledgement, not news about the application.
const CONFIRM_RE = /(thank(s| you) for (applying|your (application|interest))|(received|got) your application|confirmation of your application|application (has been )?(received|submitted)|successfully (received|submitted))/i;
// Wording that really is an invite or an assessment request, not a description of the process.
const INVITE_RE = /(invite[sd]? you|(you (have been|are|were|'ve been)|you've been) shortlisted|(schedule|scheduled|book|booked|confirm|confirmed)\b[^.\n]{0,40}\b(interview|call|round)|interview (is|has been) (scheduled|confirmed)|interview (on|at|for) |your interview|next round|(complete|attempt|take|link to)\b[^.\n]{0,40}\b(assessment|test|round)|(hackerrank|codility))/i;
// A sentence that only says what might happen ("if you are shortlisted, we will reach out").
const CONDITIONAL_RE = /\b(if|in case|unless|whether|once|should you|should your|when your|may be|might be|could be|will be contacted)\b/i;
const OFFER_RE = /(offer letter|pleased to offer|delighted to offer|we would like to offer)/i;
const IGNORE_FROM_RE = /(leetcode|steampowered|simplilearn|getjobcopilot|match\.indeed|jobalert\.indeed|alert@indeed|medium\.com|substack|workafy|piripiricv|onwingspan|groww|newsletter)/i;
const IGNORE_SUBJECT_RE = /(job alert|new jobs?|jobs? you might like|recommended|webinar|digest|reset password|welcome to|your copilot|weekly)/i;
// Indeed Apply sends the application confirmations; match.indeed and jobalert.indeed only send job alerts.
const INDEED_APPLY_FROM_RE = /indeedapply@indeed\.com/i;
const ATS_DOMAINS = /^(greenhouse|lever|ashbyhq|smartrecruiters|myworkday|workday|wellfound|linkedin|gmail|google|recooty|workable|pinpoint|pinpointhq|icims|taleo|deel|hirevue|hackerrank|internshala|indeed|naukri|mail|email|noreply|no-reply|jobs|careers|talent)$/i;

/* ============================== ENTRY POINTS ============================== */

function setup() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('dailyRun').timeBased().everyDays(1).atHour(CFG.RUN_HOUR).nearMinute(0).inTimezone(CFG.TZ).create();
  // Records hand edits to Status. Installable, so it may write Script Properties; it never fires for the script's own writes.
  ScriptApp.newTrigger('recordManualEdit').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
  dailyRun();
}

/** Installable onEdit trigger: records the time of every hand edit to column I of Sheet1. */
function recordManualEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (sheet.getName() !== CFG.SHEET) return;
  const c0 = e.range.getColumn(), c1 = c0 + e.range.getNumColumns() - 1;
  if (COL.STATUS < c0 || COL.STATUS > c1) return;
  const r0 = Math.max(e.range.getRow(), 2), r1 = e.range.getRow() + e.range.getNumRows() - 1;
  if (r1 < r0) return;
  const at = Date.now();
  const vals = sheet.getRange(r0, COL.STATUS, r1 - r0 + 1, 1).getValues();
  const ids = sheet.getRange(r0, COL.APP_ID, r1 - r0 + 1, 1).getValues();
  let lock = null;
  try {
    for (let i = 0; i < vals.length; i++) {
      let appId = String(ids[i][0]).trim();
      if (!appId) {
        // A row typed by hand since the last run has no App ID yet. Give it one, under the run's lock.
        if (!lock) {
          lock = LockService.getScriptLock();
          if (!lock.tryLock(120000)) { lock = null; console.error('recordManualEdit: lock busy, row ' + (r0 + i) + ' not recorded'); return; }
        }
        appId = assignAppId(sheet, r0 + i);
        if (!appId) continue; // no company: not an application row
      }
      recordManualStatus(appId, canonicalStatus(vals[i][0]), at);
    }
  } finally {
    if (lock) lock.releaseLock();
  }
}

function dailyRun() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    const sheet = SpreadsheetApp.getActive().getSheetByName(CFG.SHEET);
    ensureHeaders(sheet);
    ensureAppIds(sheet);
    const ctx = { sheet: sheet, rows: readRows(sheet), changes: [], review: [], seen: loadSeen(),
                  manual: loadManual(), staleDays: staleDays() };
    syncGmail(ctx);
    syncSpam(ctx);
    syncSent(ctx);
    markStale(ctx);
    flagUnknownStatuses(ctx);
    saveSeen(ctx.seen);
    const todo = buildTodo(ctx);
    writeTodoTab(todo);
    if (CFG.SEND_EMAIL) { try { sendEmail(todo); } catch (e) { console.error('email failed: ' + e); } }
  } finally {
    lock.releaseLock();
  }
}

/* ===================== PURE LOGIC: no Google services ===================== */
// Plain functions of their arguments (and the constants above). Keep Google calls out of this
// section so the tests can run it in Node. Days are day numbers (days since 1970-01-01).

/** An application-confirmation subject -> { company, role, source }, or null. */
function parseApplicationSubject(from, subject) {
  if (/linkedin\.com/i.test(from)) {
    let mt = subject.match(/your application was sent to (.+)$/i);
    if (mt) return { company: mt[1].trim(), role: '', source: 'LinkedIn' };
    mt = subject.match(/^Your application to (.+?) at (.+)$/i);
    if (mt) return { company: mt[2].trim(), role: mt[1].trim(), source: 'LinkedIn' };
    return null;
  }
  if (/wellfound\.com/i.test(from)) {
    const mt = subject.match(/^Application to (.+?) successfully submitted/i);
    if (mt) return { company: mt[1].trim(), role: '', source: 'Wellfound' };
  }
  return null;
}

/**
 * An Indeed Apply confirmation -> { company, role, location, link, source }, or null when the email
 * is not a confirmation (for example a "Complete your application" reminder). The subject carries
 * only the job title; the company and location are in the HTML body. company is '' when the body
 * doesn't name one. link is the employer's job page when the email gives one, never Indeed's own
 * tracking link (it carries account tokens).
 */
function parseIndeedConfirmation(subject, html) {
  const mt = String(subject || '').match(/^Indeed Application:\s*(.*)$/i);
  if (!mt) return null;
  const role = mt[1].trim();
  const lines = htmlToText(html);
  const c = lines.join('\n').match(/items were sent to\s+([\s\S]+?)\.\s*Good luck/i);
  const company = c ? c[1].replace(/\s+/g, ' ').trim() : '';
  let location = '';
  const at = company ? lines.indexOf(company) : -1;
  if (at >= 0 && at + 1 < lines.length) {
    const loc = lines[at + 1].match(/^-\s*(.+)$/);
    // "Remote, , India" -> "Remote, India": Indeed leaves empty parts when a field is blank.
    if (loc) location = loc[1].split(',').map(x => x.trim()).filter(x => x !== '').join(', ');
  }
  return { company: company, role: role, location: location, link: indeedJobLink(html), source: 'Indeed' };
}

/** The employer's job URL inside Indeed's "view job" link (its next= parameter), or ''. */
function indeedJobLink(html) {
  const href = String(html || '').match(/href="([^"]*\/viewjob\?[^"]*)"/i);
  if (!href) return '';
  const next = decodeEntities(href[1]).match(/[?&]next=([^&]+)/);
  if (!next) return '';
  let url;
  try { url = decodeURIComponent(next[1]); } catch (e) { return ''; }
  return /^https?:\/\/[^\s"<>]+$/i.test(url) ? url : '';
}

/** The visible text of an HTML email as trimmed, non-empty lines, one per tag-separated block. */
function htmlToText(html) {
  const s = String(html || '')
    .replace(/<(style|script|head|title)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, '\n');
  return decodeEntities(s).split('\n')
    .map(l => l.replace(/[\u00a0\u034f\u200b-\u200d\ufeff]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(l => l !== '');
}

function decodeEntities(s) {
  return String(s)
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ').replace(/&middot;/g, '\u00b7').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** A status email -> 'Offer' | 'Rejected' | 'Assessment' | 'Interview Scheduled', or null to ignore it. */
function classifyStatusEmail(from, subject, body) {
  if (IGNORE_FROM_RE.test(from) || IGNORE_SUBJECT_RE.test(subject)) return null;
  // Drop sentences that only say what might happen, so "if your profile is shortlisted..." counts for nothing.
  const said = String(body).split(/(?<=[.!?])\s+|\n+/).filter(s => !CONDITIONAL_RE.test(s)).join('\n');
  const text = subject + '\n' + said;
  if (OFFER_RE.test(text)) return 'Offer';
  if (REJECT_RE.test(text)) return 'Rejected';
  // An acknowledgement ("we received your application") is not an invite unless it also reads like one.
  const ack = CONFIRM_RE.test(subject + '\n' + body) && !INVITE_RE.test(text);
  if (ack) return null;
  if (ASSESS_RE.test(text)) return 'Assessment';
  if (INTERVIEW_RE.test(text)) return 'Interview Scheduled';
  return null;
}

/**
 * The job title and place in a Wellfound "successfully submitted" email. The subject names only the
 * company; the body has a line "Company \u00b7 Place \u00b7 Remote" with the job title on the line above
 * it. `lines` is the body as non-empty lines. The title is trusted only when that line names the
 * same company as the subject, so a different layout leaves it blank (and flagged) instead of guessing.
 * Returns { role, location }, with '' for anything not found.
 */
function parseWellfoundConfirmation(lines, company) {
  const same = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(' \u00b7 ').map(s => s.trim());
    if (parts.length < 2 || !company || same(parts[0]) !== same(company)) continue;
    const above = lines[i - 1];
    if (!above || above.indexOf(' \u00b7 ') >= 0 || above.length > 120) continue;
    return { role: above, location: parts[1] };
  }
  return { role: '', location: '' };
}

/** The single company named in a Wellfound "An update from X" subject, or null. */
function wellfoundUpdateCompany(subject) {
  const one = subject.match(/^An update from (.+)$/i);
  return one && !/ and \d+ others?$/i.test(one[1]) && one[1].indexOf(',') < 0 ? one[1].trim() : null;
}

/** Parses Wellfound "applications have expired" digest bodies. */
function parseWellfoundDigest(body) {
  const lines = body.split('\n').map(s => s.trim());
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^<https:\/\/wellfound\.com\/jobs\//.test(lines[i])) continue;
    let role = '';
    for (let k = i - 1; k >= 0; k--) if (lines[k]) { role = lines[k]; break; }
    let company = null, daysAgo = null;
    for (let j = i + 1; j < Math.min(i + 12, lines.length); j++) {
      if (!company && lines[j].indexOf(' · ') > 0) company = lines[j].split(' · ')[0].trim();
      const d = lines[j].match(/Expired, Applied (\d+) days? ago/i);
      if (d) { daysAgo = parseInt(d[1], 10); break; }
    }
    if (company && daysAgo !== null) out.push({ company: company, role: role, daysAgo: daysAgo });
  }
  return out;
}

/**
 * The shared duplicate rule (spec 6.4, Q8). `cand` is {company, role, link, applied}. Checked in order:
 *  1. same normalised job URL                                  -> 'duplicate'
 *     (an unknown company, such as "(Company not in email – Indeed)", never matches on company)
 *  2. same company and title (both present), within +-3 days     -> 'duplicate'
 *  3. a title missing on either side, same company, within 3 days -> 'possible' (any source)
 *  4. anything else                                              -> 'new'
 * Returns {kind, row} where row is the matching existing row (null for 'new').
 */
function duplicateCheck(rows, cand) {
  const url = normUrl(cand.link);
  if (url) {
    const r = rows.find(x => normUrl(x.link) === url);
    if (r) return { kind: 'duplicate', row: r };
  }
  if (isUnknownCompany(cand.company)) return { kind: 'new', row: null };
  const near = rows.filter(x => !isUnknownCompany(x.company) && norm(x.company) === norm(cand.company) && x.applied !== null &&
                                Math.abs(x.applied - cand.applied) <= 3);
  const same = near.find(x => x.role && cand.role && norm(x.role) === norm(cand.role));
  if (same) return { kind: 'duplicate', row: same };
  const possible = near.find(x => !x.role || !cand.role);
  if (possible) return { kind: 'possible', row: possible };
  return { kind: 'new', row: null };
}

/** True for the "(Company not in email – <source>)" placeholder older versions wrote when the email had no company. */
function isUnknownCompany(c) {
  return norm(c).indexOf('companynotinemail') === 0;
}

/** A job URL reduced for comparison: no scheme, www, query, fragment or trailing slash; lower case. '' if none. */
function normUrl(u) {
  const s = String(u || '').trim().toLowerCase();
  if (!s) return '';
  return s.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
}

/** A status cell -> one of the 15 (old names mapped to new), or the trimmed value as it is. */
function canonicalStatus(v) {
  const s = String(v).trim();
  return LEGACY_STATUS[s] || s;
}

function isKnownStatus(s) { return STATUSES.indexOf(s) >= 0; }

/**
 * May automation move a row from `current` to `next`? Never touches locked, Rejected or unknown
 * statuses, sets only AUTO_SET statuses, and never downgrades. Rejected may follow any other
 * status; Ghosted only follows Applied.
 */
function canAutoSetStatus(current, next) {
  if (!isKnownStatus(current) || LOCKED.indexOf(current) >= 0 || current === 'Rejected') return false;
  if (AUTO_SET.indexOf(next) < 0 || current === next) return false;
  if (next === 'Rejected') return true;
  if (next === 'Ghosted') return current === 'Applied';
  return RANK[next] > RANK[current];
}

/** Why an email may not change row `r` now, or '' if it may. `msgMs` is the email's time. */
function emailBlockReason(r, msgMs, manual) {
  if (!isKnownStatus(r.status)) return 'row status "' + r.status + '" is not one of the 15';
  if (LOCKED.indexOf(r.status) >= 0) return 'row is ' + r.status + ' (never changed by automation)';
  const m = manual && r.appId ? manual[r.appId] : null;
  if (m && msgMs < m.at) return 'email is older than your manual change to ' + (m.to || '(blank)');
  return '';
}

/** Notes after appending a stamped note. Existing text is kept whole (C4); the caller checks NOTE_MAX. */
function appendNoteText(existing, stamp) {
  return existing ? existing + '; ' + stamp : stamp;
}

/**
 * An Applied row with no reply for `staleDays` days. The count runs from the later of the applied
 * date and `restartDay`, the day of the latest manual move into Applied (null if none).
 */
function isStale(r, todayDay, staleDays, restartDay) {
  if (r.status !== 'Applied' || r.applied === null) return false;
  const from = restartDay != null && restartDay > r.applied ? restartDay : r.applied;
  return todayDay - from >= staleDays;
}

/** The STALE_DAYS Script Property as a whole number from 7 to 365, or the default. */
function parseStaleDays(v) {
  const n = Number(v);
  return v !== null && v !== '' && Number.isInteger(n) && n >= 7 && n <= 365 ? n : CFG.STALE_DAYS;
}

function displayName(from) {
  const m = from.match(/^"?([^"<]+?)"?\s*</);
  return (m ? m[1] : from).trim();
}

function senderDomainWord(from) {
  const m = from.match(/@([a-z0-9.-]+)/i);
  if (!m) return '';
  const parts = m[1].toLowerCase().split('.');
  const w = parts.length >= 2 ? parts[parts.length - 2] : parts[0];
  return ATS_DOMAINS.test(w) ? '' : w;
}

function matchRow(rows, from, subject, body) {
  const head = (displayName(from) + ' ' + senderDomainWord(from) + ' ' + subject).toLowerCase();
  const bodyHead = body.substring(0, 250).toLowerCase();
  let best = null, bestLen = 0;
  rows.forEach(r => {
    const c = r.company.toLowerCase();
    if (c.length < 4 || c.charAt(0) === '(') return;
    const rx = new RegExp('\\b' + c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b');
    const hit = rx.test(head) || (c.length >= 8 && rx.test(bodyHead)) ||
                (senderDomainWord(from) && norm(r.company).indexOf(senderDomainWord(from)) === 0 && senderDomainWord(from).length >= 4);
    if (!hit) return;
    const score = c.length + (ACTIVE.indexOf(r.status) >= 0 ? 100 : 0);
    if (score > bestLen) { best = r; bestLen = score; }
  });
  return best;
}

function norm(s) {
  return String(s).toLowerCase().replace(/\b(private|pvt|ltd|limited|inc|llp|technologies|technology|solutions)\b/g, '')
                  .replace(/[^a-z0-9]/g, '');
}

/** The to-do lists for day `t`. */
function buildTodoData(rows, changes, review, t) {
  const actionFor = r => r.status === 'Assessment' ? 'Confirm assessment done / reschedule'
                      : INTERVIEWING.indexOf(r.status) >= 0 ? 'Prep and confirm interview time'
                      : 'Send follow-up (email recruiter / LinkedIn message)';
  const due = rows.filter(r => ACTIVE.indexOf(r.status) >= 0 && r.next !== null && r.next <= t)
                  .sort((a, b) => a.next - b.next)
                  .map(r => ({ r: r, note: (t - r.next > 0 ? (t - r.next) + 'd overdue. ' : 'Due today. ') + actionFor(r) }));
  const soon = rows.filter(r => ACTIVE.indexOf(r.status) >= 0 && r.next !== null && r.next > t && r.next <= t + CFG.UPCOMING_DAYS)
                   .sort((a, b) => a.next - b.next)
                   .map(r => ({ r: r, note: 'In ' + (r.next - t) + ' day(s). ' + actionFor(r) }));
  const pending = rows.filter(r => r.status === 'Assessment' || INTERVIEWING.indexOf(r.status) >= 0)
                      .map(r => ({ r: r, note: r.status === 'Assessment' ? 'Check the deadline in the email and finish it' : 'In process. Prep and watch your inbox' }));
  const counts = {};
  rows.forEach(r => counts[r.status] = (counts[r.status] || 0) + 1);
  return { t: t, due: due, soon: soon, pending: pending, changes: changes, review: review, counts: counts, total: rows.length };
}

function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function toSerial(day) { return day + 25569; }

/**
 * The status migration plan for Sheet1 cells [{row, appId, company, value}]: the old names to rename,
 * and the values that are neither one of the 15 nor an old name (left as they are).
 */
function planStatusMigration(cells) {
  const changes = [], unknown = [];
  cells.forEach(c => {
    const v = String(c.value).trim();
    if (LEGACY_STATUS[v]) changes.push({ row: c.row, appId: c.appId, company: c.company, from: v, to: LEGACY_STATUS[v] });
    else if (!isKnownStatus(v)) unknown.push({ row: c.row, appId: c.appId, company: c.company, value: v });
  });
  return { changes: changes, unknown: unknown };
}

/** The text the migration fingerprint is a hash of: every row number and its column I value. */
function fingerprintText(cells) {
  return cells.map(c => c.row + '\t' + String(c.value)).join('\n');
}

/* ============================== SHEET I/O ============================== */

function readRows(sheet) {
  const n = sheet.getMaxRows() - 1;
  if (n < 1) return [];
  const colB = sheet.getRange(2, COL.COMPANY, n, 1).getValues();
  let last = 0;
  for (let i = 0; i < colB.length; i++) if (String(colB[i][0]).trim() !== '') last = i + 1;
  if (!last) return [];
  const v = sheet.getRange(2, 1, last, COL.REVIEW).getValues();
  return v.map((r, i) => ({
    row: i + 2,
    appId: String(r[COL.APP_ID - 1]).trim(),
    link: String(r[COL.LINK - 1]).trim(),
    review: String(r[COL.REVIEW - 1]).trim(),
    company: String(r[COL.COMPANY - 1]).trim(),
    role: String(r[COL.ROLE - 1]).trim(),
    source: String(r[COL.SRC - 1]).trim(),
    applied: toDay(r[COL.APPLIED - 1]),
    status: canonicalStatus(r[COL.STATUS - 1]),
    last: toDay(r[COL.LAST - 1]),
    next: toDay(r[COL.NEXT - 1]),
    notes: String(r[COL.NOTES - 1])
  }));
}

/** Adds the App ID (R) and Review (S) headers if they are missing. */
function ensureHeaders(sheet) {
  [[COL.APP_ID, 'App ID'], [COL.REVIEW, 'Review']].forEach(h => {
    if (String(sheet.getRange(1, h[0]).getValue()).trim() === '') sheet.getRange(1, h[0]).setValue(h[1]);
  });
}

/** Gives every row with a company and no App ID a new one. Writes column R only. */
function ensureAppIds(sheet) {
  const n = sheet.getMaxRows() - 1;
  if (n < 1) return;
  const b = sheet.getRange(2, COL.COMPANY, n, 1).getValues();
  const ids = sheet.getRange(2, COL.APP_ID, n, 1).getValues();
  for (let i = 0; i < n; i++) {
    if (String(b[i][0]).trim() !== '' && String(ids[i][0]).trim() === '') {
      sheet.getRange(i + 2, COL.APP_ID).setValue(Utilities.getUuid());
    }
  }
}

/** Gives one row an App ID if it has a company and none yet. Returns the row's App ID, or ''. */
function assignAppId(sheet, row) {
  const existing = String(sheet.getRange(row, COL.APP_ID).getValue()).trim();
  if (existing) return existing;
  if (String(sheet.getRange(row, COL.COMPANY).getValue()).trim() === '') return '';
  const id = Utilities.getUuid();
  sheet.getRange(row, COL.APP_ID).setValue(id);
  return id;
}

function lastDataRow(ctx) {
  return ctx.rows.length ? ctx.rows[ctx.rows.length - 1].row : 1;
}

function setCell(ctx, rowObj, col, value) {
  if (FORMULA_COLS.indexOf(col) >= 0) throw new Error('setCell: column ' + col + ' holds a formula and is never written');
  ctx.sheet.getRange(rowObj.row, col).setValue(value);
}

/**
 * Appends a stamped note to column P. Never cuts existing text: if the cell would pass the 50,000
 * character limit, P is left alone and the note goes to the Review list instead. Returns true if written.
 */
function addNote(ctx, r, text) {
  const stamp = '[auto ' + fmtDay(today()) + '] ' + text;
  const n = appendNoteText(r.notes, stamp);
  if (n.length > NOTE_MAX) {
    console.log('Notes full for App ID ' + r.appId + ': note sent to the Today tab');
    ctx.review.push({ company: r.company, subject: stamp, kind: 'Note (Notes cell full)', day: today() });
    return false;
  }
  r.notes = n;
  setCell(ctx, r, COL.NOTES, r.notes);
  return true;
}

/** Sets Review = Needs Review on row `r` and appends the reason to Notes (if a reason is given). */
function flagReview(ctx, r, reason) {
  if (r.review !== NEEDS_REVIEW) { r.review = NEEDS_REVIEW; setCell(ctx, r, COL.REVIEW, NEEDS_REVIEW); }
  if (reason) addNote(ctx, r, 'Needs review: ' + reason);
}

/**
 * Adds an application row unless the duplicate rule (spec 6.4) says otherwise. A possible duplicate
 * adds no row: the existing row is flagged and the email is listed for review. Returns the new row, or null.
 */
function addApplication(ctx, company, role, source, appliedDay, status, note, subject, more) {
  const link = (more && more.link) || '', location = (more && more.location) || '';
  const dup = duplicateCheck(ctx.rows, { company: company, role: role, link: link, applied: appliedDay });
  if (dup.kind === 'duplicate') return null;
  if (dup.kind === 'possible') {
    const what = source + ' confirmation "' + (subject || company) + '" on ' + fmtDay(appliedDay);
    flagReview(ctx, dup.row, 'Possible duplicate: ' + what);
    ctx.review.push({ company: dup.row.company, subject: (subject || company) + ' [possible duplicate of row ' + dup.row.row + ']',
                      kind: 'Possible duplicate', day: appliedDay });
    return null;
  }
  const row = lastDataRow(ctx) + 1;
  if (row > ctx.sheet.getMaxRows()) ctx.sheet.insertRowsAfter(ctx.sheet.getMaxRows(), 20);
  const r = { row: row, appId: Utilities.getUuid(), company: company, role: role || '', source: source, applied: appliedDay,
              status: status, last: null, next: null, notes: '', link: link, review: '' };
  setCell(ctx, r, COL.COMPANY, company);
  if (role) setCell(ctx, r, COL.ROLE, role);
  if (location) setCell(ctx, r, COL.LOC, location);
  if (link) setCell(ctx, r, COL.LINK, link);
  setCell(ctx, r, COL.SRC, source);
  setCell(ctx, r, COL.APPLIED, toSerial(appliedDay));
  setCell(ctx, r, COL.STATUS, status);
  if (status === 'Applied') {
    r.next = appliedDay + CFG.FOLLOWUP_GAP_DAYS;
    setCell(ctx, r, COL.NEXT, toSerial(r.next));
  }
  if (note) addNote(ctx, r, note);
  setCell(ctx, r, COL.APP_ID, r.appId);
  if (!role) flagReview(ctx, r, 'job title missing');
  ctx.rows.push(r);
  ctx.changes.push({ type: 'New application', company: company, detail: (role ? role + ' | ' : '') + source });
  return r;
}

function setStatus(ctx, r, newStatus, msgDay, why) {
  if (!canAutoSetStatus(r.status, newStatus)) return false;
  const old = r.status;
  r.status = newStatus;
  setCell(ctx, r, COL.STATUS, newStatus);
  if (msgDay !== null) { r.last = msgDay; setCell(ctx, r, COL.LAST, toSerial(msgDay)); }
  if (newStatus === 'Rejected' || newStatus === 'Ghosted') { r.next = null; setCell(ctx, r, COL.NEXT, ''); }
  addNote(ctx, r, why);
  ctx.changes.push({ type: old + ' -> ' + newStatus, company: r.company, detail: why });
  return true;
}

/**
 * Applies a status from an email to row `r`, unless the row is locked, has an unknown status, or was
 * changed by hand after the email was sent. Blocked emails go to the Review list. Returns true if set.
 */
function setStatusFromEmail(ctx, r, newStatus, m, why, kind) {
  const day = dayNum(m.getDate());
  ctx.manual = loadManual(); // re-read: a hand edit may have landed during this run
  const blocked = emailBlockReason(r, m.getDate().getTime(), ctx.manual);
  if (blocked) {
    ctx.review.push({ company: r.company, subject: (m.getSubject() || '') + ' [' + blocked + ']', kind: kind || newStatus, day: day });
    return false;
  }
  return setStatus(ctx, r, newStatus, day, why);
}

/** Flags and lists every row whose status is not one of the 15 (after mapping old names). */
function flagUnknownStatuses(ctx) {
  ctx.rows.forEach(r => {
    if (!isKnownStatus(r.status)) {
      if (r.review !== NEEDS_REVIEW) flagReview(ctx, r, "Unrecognised status '" + r.status + "'");
      ctx.review.push({ company: r.company, subject: "Unrecognised status '" + r.status + "' in row " + r.row + ': fix it by hand',
                        kind: 'Status', day: today() });
    }
  });
}

/* ============================== STATUS MIGRATION (C5) ============================== */
// The one authorised exception to "never rewrite existing rows". Run by hand, in two steps:
//  1. migrateStatusesDryRun(): writes nothing to Sheet1. Creates the "Migration report <date>" tab
//     listing every planned rename, every unknown status and the fingerprint of column I.
//  2. Read the report. To approve it, add Script Property MIGRATION_APPROVE = the fingerprint
//     (Project Settings > Script Properties), then run migrateStatusesApply().
// The apply step aborts if column I changed since the report, backs up the whole spreadsheet,
// then writes column I only, and only the three old names.

function migrateStatusesDryRun() { return migrateStatuses({ dryRun: true }); }

function migrateStatusesApply() {
  const approve = PropertiesService.getScriptProperties().getProperty('MIGRATION_APPROVE');
  return migrateStatuses({ dryRun: false, approve: approve || '' });
}

function migrateStatuses(opts) {
  const o = opts || { dryRun: true };
  const ss = SpreadsheetApp.getActive();
  const sheet = ss.getSheetByName(CFG.SHEET);
  if (o.dryRun !== false) {
    const cells = readStatusCells(sheet);
    const fp = fingerprint(cells);
    const plan = planStatusMigration(cells);
    writeMigrationReport(ss, plan, fp);
    PropertiesService.getScriptProperties().setProperty('MIGRATION_REPORT', migrationReportName());
    console.log('Dry run: ' + plan.changes.length + ' to rename, ' + plan.unknown.length + ' unknown. Fingerprint ' + fp);
    return { ok: true, dryRun: true, fingerprint: fp, changes: plan.changes.length, unknown: plan.unknown.length };
  }

  if (!o.approve) throw new Error('Not approved: set Script Property MIGRATION_APPROVE to the fingerprint in the report.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('The Sheet is busy (the daily run may be in progress). Try again in a minute.');
  try {
    const cells = readStatusCells(sheet);
    const fp = fingerprint(cells);
    if (fp !== o.approve) {
      appendMigrationResult(ss, [['Aborted ' + new Date().toISOString(), 'Column I changed since the report (now ' + fp + '). Nothing was written. Run the dry run again.']]);
      throw new Error('Column I no longer matches the approved fingerprint. Nothing was written. Run the dry run again.');
    }
    const plan = planStatusMigration(cells);
    const backup = ss.copy('PrepPilot backup before status migration ' + fmtDay(today()));
    plan.changes.forEach(c => sheet.getRange(c.row, COL.STATUS).setValue(c.to));
    PropertiesService.getScriptProperties().deleteProperty('MIGRATION_APPROVE');
    appendMigrationResult(ss, [
      ['Applied ' + new Date().toISOString(), plan.changes.length + ' status cell(s) renamed in column I. Unknown statuses left as they are: ' + plan.unknown.length + '.'],
      ['Backup', backup.getUrl()]
    ]);
    console.log('Migration applied: ' + plan.changes.length + ' renamed. Backup: ' + backup.getUrl());
    return { ok: true, dryRun: false, renamed: plan.changes.length, unknown: plan.unknown.length, backupUrl: backup.getUrl() };
  } finally {
    lock.releaseLock();
  }
}

/** Column I of every row with a company: [{row, appId, company, value}]. Reads only. */
function readStatusCells(sheet) {
  const n = sheet.getMaxRows() - 1;
  if (n < 1) return [];
  const v = sheet.getRange(2, 1, n, COL.APP_ID).getValues();
  const out = [];
  v.forEach((r, i) => {
    const company = String(r[COL.COMPANY - 1]).trim();
    if (company) out.push({ row: i + 2, appId: String(r[COL.APP_ID - 1]).trim(), company: company, value: r[COL.STATUS - 1] });
  });
  return out;
}

/** SHA-256 of fingerprintText, as the first 16 hex characters. */
function fingerprint(cells) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, fingerprintText(cells), Utilities.Charset.UTF_8);
  return bytes.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('').substring(0, 16);
}

function migrationReportName() { return 'Migration report ' + fmtDay(today()); }

function writeMigrationReport(ss, plan, fp) {
  const name = migrationReportName();
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  sh.clear();
  const W = 5;
  const out = [];
  const push = a => { while (a.length < W) a.push(''); out.push(a); };
  push(['Status migration: dry run ' + new Date().toISOString() + '. Nothing in Sheet1 was changed.']);
  push(['Fingerprint', fp]);
  push(['To approve: add Script Property MIGRATION_APPROVE = ' + fp + ', then run migrateStatusesApply.']);
  push(['The apply step backs up the whole spreadsheet first, then writes column I only.']);
  push([]);
  push(['WILL BE RENAMED (' + plan.changes.length + ')']);
  push(['Row', 'App ID', 'Company', 'Old value', 'New value']);
  plan.changes.forEach(c => push([c.row, c.appId, c.company, c.from, c.to]));
  push([]);
  push(['UNKNOWN: left as they are, fix by hand (' + plan.unknown.length + ')']);
  push(['Row', 'App ID', 'Company', 'Value', '']);
  plan.unknown.forEach(u => push([u.row, u.appId, u.company, u.value === '' ? '(blank)' : u.value]));
  push([]);
  push(['RESULTS']);
  sh.getRange(1, 1, out.length, W).setValues(out);
}

function appendMigrationResult(ss, lines) {
  const name = PropertiesService.getScriptProperties().getProperty('MIGRATION_REPORT') || migrationReportName();
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  sh.getRange(sh.getLastRow() + 1, 1, lines.length, 2).setValues(lines);
}

/* ============================== GMAIL SYNC ============================== */

// The words that make a job email worth a look when it is in Spam.
const SPAM_TERMS = '(interview OR assessment OR "coding test" OR shortlisted OR "next round" OR hackerrank OR "offer letter" OR "pleased to offer" OR unfortunately OR "not moving forward" OR "regret to inform" OR "not selected")';

function syncGmail(ctx) {
  const L = CFG.LOOKBACK;
  const queries = [
    'from:jobs-noreply@linkedin.com (subject:"your application was sent" OR subject:"Your application to") ' + L,
    'from:hi.wellfound.com (subject:"successfully submitted" OR subject:"An update from") ' + L,
    'from:indeedapply@indeed.com subject:"Indeed Application" ' + L,
    '(interview OR assessment OR "coding test" OR shortlisted OR "next round" OR hackerrank OR "offer letter" OR "pleased to offer" OR unfortunately OR "not moving forward" OR "other candidates" OR "regret to inform" OR "not selected") ' +
      L + ' -in:sent -category:promotions -category:social -from:wellfound.com -from:linkedin.com -from:indeedapply@indeed.com'
  ];
  queries.forEach(q => {
    GmailApp.search(q, 0, 100).forEach(th => {
      th.getMessages().forEach(m => {
        const id = m.getId();
        if (ctx.seen.indexOf(id) >= 0) return;
        if (m.getFrom().toLowerCase().indexOf(Session.getEffectiveUser().getEmail().toLowerCase()) >= 0) return;
        handleMessage(ctx, m);
        ctx.seen.push(id);
      });
    });
  });
}

/**
 * Job emails that Gmail put in Spam (rejections and interview invites do land there). These only reach the
 * Review list: nothing in Spam adds a row, changes a status or sets a date, because a spam message may be fake.
 */
function syncSpam(ctx) {
  const q = 'in:spam ' + SPAM_TERMS + ' ' + CFG.LOOKBACK + ' -from:wellfound.com -from:linkedin.com -from:indeedapply@indeed.com';
  GmailApp.search(q, 0, 50).forEach(th => {
    th.getMessages().forEach(m => {
      const id = m.getId();
      if (ctx.seen.indexOf(id) >= 0) return;
      ctx.seen.push(id);
      const from = m.getFrom(), subject = m.getSubject() || '';
      if (from.toLowerCase().indexOf(Session.getEffectiveUser().getEmail().toLowerCase()) >= 0) return;
      const day = dayNum(m.getDate());
      if (day < today() - 5) return;
      const kind = classifyStatusEmail(from, subject, (m.getPlainBody() || '').substring(0, 1500));
      if (!kind) return;
      const r = matchRow(ctx.rows, from, subject, (m.getPlainBody() || '').substring(0, 1500));
      ctx.review.push({ company: r ? r.company : displayName(from), subject: subject + ' [found in Spam: check it before acting]',
                        kind: 'In Spam: ' + kind, day: day });
    });
  });
}

const FREE_MAIL_RE = /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|rediffmail|icloud|me|proton|protonmail|aol|zoho)$/i;

/** The job title in a subject like "Application for Backend Engineer - Name", or ''. */
function roleFromSubject(subject) {
  const m = String(subject).match(/(?:application|applying|apply)\s+(?:for|to)\s+(?:the\s+|a\s+|an\s+)?(.+?)(?:\s+(?:position|role|opening|vacancy|at)\b|\s+[-|(\u2013\u2014]|[,:]|$)/i);
  const role = m ? m[1].trim() : '';
  return role.length >= 3 && role.length <= 80 ? role : '';
}

/**
 * Emails you sent: an application with an attachment becomes a Cold Email row (always Needs Review, because the
 * company and role are guessed from the recipient and subject); any other sent job email to a company you already
 * track is logged as a follow-up. Nothing else is read, and no address, name or text of yours is copied into the Sheet.
 */
function syncSent(ctx) {
  const q = 'in:sent ' + CFG.LOOKBACK + ' (resume OR CV OR "application for" OR "applying for" OR "applying to" OR "follow up" OR "following up" OR "follow-up")';
  const me = Session.getEffectiveUser().getEmail().toLowerCase();
  GmailApp.search(q, 0, 50).forEach(th => {
    th.getMessages().forEach(m => {
      const id = m.getId();
      if (ctx.seen.indexOf(id) >= 0) return;
      ctx.seen.push(id);
      if (m.getFrom().toLowerCase().indexOf(me) < 0) return; // only what you sent
      const to = String(m.getTo() || '').split(',')[0].trim();
      if (!to || to.toLowerCase().indexOf(me) >= 0) return;
      const day = dayNum(m.getDate());
      if (day < today() - 5) return;
      const subject = m.getSubject() || '';
      const word = senderDomainWord(to);
      const r = matchRow(ctx.rows, to, subject, '');
      if (r) { // already tracked: a follow-up, not a new application
        if (ACTIVE.indexOf(r.status) < 0) return;
        r.last = day; setCell(ctx, r, COL.LAST, toSerial(day));
        r.next = day + CFG.FOLLOWUP_GAP_DAYS; setCell(ctx, r, COL.NEXT, toSerial(r.next));
        addNote(ctx, r, 'Email sent on ' + fmtDay(day) + ' (follow-up)');
        ctx.changes.push({ type: 'Follow-up sent', company: r.company, detail: 'email' });
        return;
      }
      if (!m.getAttachments || m.getAttachments().length === 0) return; // no attachment: not an application
      if (!word || FREE_MAIL_RE.test(word)) {
        ctx.review.push({ company: 'Cold Email', subject: subject + ' [sent to a personal address: add the company by hand]',
                          kind: 'Cold email: company unknown', day: day });
        return;
      }
      const company = word.charAt(0).toUpperCase() + word.slice(1);
      const row = addApplication(ctx, company, roleFromSubject(subject), 'Cold Email', day, 'Applied', '', subject);
      if (row) flagReview(ctx, row, 'Cold email: company and role guessed from the recipient and subject, check them');
    });
  });
}

function handleMessage(ctx, m) {
  const from = m.getFrom(), subject = m.getSubject() || '';
  const day = dayNum(m.getDate());
  if (day < today() - 5) return; // only recent messages inside older threads

  // 1. Application confirmations: Indeed, then LinkedIn and Wellfound
  if (INDEED_APPLY_FROM_RE.test(from)) return handleIndeedApply(ctx, m, subject, day);
  const app = parseApplicationSubject(from, subject);
  if (app) {
    let more;
    if (app.source === 'Wellfound' && !app.role) {
      const found = parseWellfoundConfirmation(htmlToText(m.getBody() || m.getPlainBody() || ''), app.company);
      app.role = found.role;
      more = { location: found.location };
    }
    addApplication(ctx, app.company, app.role, app.source, day, 'Applied', '', subject, more);
    return;
  }
  if (/linkedin\.com/i.test(from)) return;

  // 2. Other Wellfound emails
  if (/wellfound\.com/i.test(from)) {
    if (/^An update from/i.test(subject)) return handleWellfoundUpdate(ctx, m, subject, day);
    return;
  }

  // 3. Everything else: rejection / assessment / interview / offer
  const body = (m.getPlainBody() || '').substring(0, 1500);
  const kind = classifyStatusEmail(from, subject, body);
  if (!kind) return;

  const r = matchRow(ctx.rows, from, subject, body);
  if (!r) {
    ctx.review.push({ company: displayName(from), subject: subject, kind: kind, day: day });
    return;
  }
  if (kind === 'Offer') {
    // Offers are high-stakes: record it and flag for you to verify.
    if (setStatusFromEmail(ctx, r, 'Offer', m, 'Possible OFFER email: "' + subject + '" - verify')) {
      flagReview(ctx, r, ''); // the note above carries the reason
      ctx.review.push({ company: r.company, subject: subject, kind: 'Offer (verify!)', day: day });
    }
    return;
  }
  setStatusFromEmail(ctx, r, kind, m, kind + ' email: "' + subject.substring(0, 80) + '"');
}

function handleIndeedApply(ctx, m, subject, day) {
  const p = parseIndeedConfirmation(subject, m.getBody() || '');
  if (!p) return; // not a confirmation, for example "Complete your application"
  if (!p.company) {
    // A row without a company can't be matched or followed up, so list the email for you instead.
    ctx.review.push({ company: 'Indeed', subject: subject, kind: 'Indeed confirmation: company not found', day: day });
    return;
  }
  addApplication(ctx, p.company, p.role, p.source, day, 'Applied', '', subject, { link: p.link, location: p.location });
}

function handleWellfoundUpdate(ctx, m, subject, day) {
  const body = m.getPlainBody() || '';
  if (/have expired|has expired/i.test(body)) {
    parseWellfoundDigest(body).forEach(e => {
      let r = ctx.rows.find(x => norm(x.company) === norm(e.company) && x.source === 'Wellfound' &&
                                 (x.applied === null || Math.abs(x.applied - (day - e.daysAgo)) <= 4));
      if (!r) {
        // A Ghosted row never gets a follow-up date. addApplication may add no row (a duplicate from
        // another source), so nothing here touches "the last row".
        addApplication(ctx, e.company, e.role, 'Wellfound', day - e.daysAgo, 'Ghosted', 'Wellfound: expired with no response', subject);
      } else {
        setStatusFromEmail(ctx, r, 'Ghosted', m, 'Wellfound: expired with no response');
      }
    });
    return;
  }
  // single-company update (usually a rejection)
  const company = wellfoundUpdateCompany(subject);
  if (company) {
    const r = ctx.rows.find(x => norm(x.company) === norm(company) && x.source === 'Wellfound');
    if (r) { setStatusFromEmail(ctx, r, 'Rejected', m, 'Wellfound update (treated as rejection)'); return; }
  }
  ctx.review.push({ company: company || 'Wellfound', subject: subject, kind: 'Update', day: day });
}

function markStale(ctx) {
  const t = today();
  ctx.rows.forEach(r => {
    const m = r.appId ? ctx.manual[r.appId] : null;
    const restartDay = m && m.appliedAt ? dayNum(new Date(m.appliedAt)) : null;
    if (isStale(r, t, ctx.staleDays, restartDay)) {
      setStatus(ctx, r, 'Ghosted', null, 'No reply in ' + ctx.staleDays + '+ days');
    }
  });
}

/* ============================== TO-DO ============================== */

function buildTodo(ctx) {
  return buildTodoData(ctx.rows, ctx.changes, ctx.review, today());
}

function writeTodoTab(todo) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(CFG.TODAY_TAB);
  if (!sh) sh = ss.insertSheet(CFG.TODAY_TAB, 0);
  sh.clear();
  const out = [], fmts = []; // fmts: [rowIndex, type]
  const push = (arr, type) => { out.push(arr); fmts.push(type || ''); };
  const W = 6;
  const pad = a => { while (a.length < W) a.push(''); return a; };
  push(pad(["Today's plan: " + fmtDay(todo.t)]), 'title');
  const c = todo.counts;
  const interviewing = INTERVIEWING.reduce((n, s) => n + (c[s] || 0), 0);
  push(pad(['Tracked ' + todo.total + ' | Applied ' + (c['Applied'] || 0) + ' | Assessment ' + (c['Assessment'] || 0) +
            ' | Interview ' + interviewing + ' | Offer ' + (c['Offer'] || 0) + ' | Rejected ' + (c['Rejected'] || 0) +
            ' | Ghosted ' + (c['Ghosted'] || 0)]), 'sub');
  push(pad([]));
  const section = (title, items, mapFn, header) => {
    push(pad([title + ' (' + items.length + ')']), 'h');
    if (!items.length) { push(pad(['Nothing here']), 'none'); push(pad([])); return; }
    push(pad(header), 'th');
    items.forEach(i => push(pad(mapFn(i))));
    push(pad([]));
  };
  const H1 = ['Company', 'Role', 'Status', 'Applied', 'Next follow-up', 'Action'];
  const mapRow = i => [i.r.company, i.r.role, i.r.status, i.r.applied !== null ? fmtDay(i.r.applied) : '', i.r.next !== null ? fmtDay(i.r.next) : '', i.note];
  section('DO TODAY: follow-ups due', todo.due, mapRow, H1);
  section('COMING UP: next ' + CFG.UPCOMING_DAYS + ' days', todo.soon, mapRow, H1);
  section('IN PROGRESS: assessments and interviews', todo.pending, mapRow, H1);
  section('NEW SINCE LAST RUN', todo.changes, i => [i.company, i.type, '', '', '', i.detail], ['Company', 'Change', '', '', '', 'Detail']);
  section('REVIEW: emails and rows to check by hand', todo.review, i => [i.company, i.kind, '', fmtDay(i.day), '', i.subject], ['From', 'Looks like', '', 'Date', '', 'Subject']);
  push(pad(['After you follow up, set a new date in column M of Sheet1 (or change the status). The item stays here until you do.']), 'sub');

  sh.getRange(1, 1, out.length, W).setValues(out);
  sh.setColumnWidths(1, 1, 190); sh.setColumnWidth(2, 250); sh.setColumnWidth(3, 130);
  sh.setColumnWidth(4, 90); sh.setColumnWidth(5, 110); sh.setColumnWidth(6, 420);
  fmts.forEach((f, i) => {
    const rg = sh.getRange(i + 1, 1, 1, W);
    if (f === 'title') rg.setFontSize(16).setFontWeight('bold').setFontColor('#1F3864');
    else if (f === 'sub') rg.setFontStyle('italic').setFontColor('#595959');
    else if (f === 'h') rg.setFontWeight('bold').setBackground('#1F3864').setFontColor('#FFFFFF');
    else if (f === 'th') rg.setFontWeight('bold').setBackground('#D9E2F3');
    else if (f === 'none') rg.setFontColor('#7F7F7F').setFontStyle('italic');
  });
  sh.setFrozenRows(2);
}

function sendEmail(todo) {
  const row = (cells, head) => '<tr>' + cells.map(c => '<' + (head ? 'th' : 'td') + ' style="padding:4px 8px;border:1px solid #ddd;text-align:left;' +
    (head ? 'background:#D9E2F3;' : '') + '">' + esc(c) + '</' + (head ? 'th' : 'td') + '>').join('') + '</tr>';
  const tbl = (title, items, header, mapFn) => items.length
    ? '<h3 style="color:#1F3864;margin:16px 0 4px">' + esc(title) + ' (' + items.length + ')</h3><table style="border-collapse:collapse;font:13px Arial">' +
      row(header, true) + items.map(i => row(mapFn(i))).join('') + '</table>'
    : '';
  const H = ['Company', 'Role', 'Status', 'Next', 'Action'];
  const mr = i => [i.r.company, i.r.role, i.r.status, i.r.next !== null ? fmtDay(i.r.next) : '', i.note];
  const nothing = !todo.due.length && !todo.soon.length && !todo.pending.length && !todo.changes.length && !todo.review.length;
  const html = '<div style="font:14px Arial"><h2 style="color:#1F3864">Job tracker: ' + esc(fmtDay(todo.t)) + '</h2>' +
    (nothing ? '<p>Nothing needs your attention today.</p>' : '') +
    tbl('Do today: follow-ups due', todo.due, H, mr) +
    tbl('Coming up', todo.soon, H, mr) +
    tbl('In progress: assessments and interviews', todo.pending, H, mr) +
    tbl('New since last run', todo.changes, ['Company', 'Change', 'Detail'], i => [i.company, i.type, i.detail]) +
    tbl('Review: emails and rows to check', todo.review, ['From', 'Looks like', 'Subject'], i => [i.company, i.kind, i.subject]) +
    '<p style="color:#777;font-size:12px">Full list in the "Today" tab of your tracker sheet: ' + esc(SpreadsheetApp.getActive().getUrl()) + '</p></div>';
  const subject = 'Job tracker ' + fmtDay(todo.t) + ': ' + todo.due.length + ' follow-up(s), ' + todo.pending.length + ' assessment/interview(s)';
  MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: subject, htmlBody: html });
}

/* ============================== HELPERS (Google) ============================== */

/** Day number (days since 1970-01-01) of a Date in CFG.TZ. */
function dayNum(d) {
  const p = Utilities.formatDate(d, CFG.TZ, 'yyyy-MM-dd').split('-').map(Number);
  return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000);
}
function today() { return dayNum(new Date()); }
function toDay(v) { return v instanceof Date ? dayNum(v) : (typeof v === 'number' && v > 20000 ? v - 25569 : null); }
function fmtDay(n) { return Utilities.formatDate(new Date(n * 86400000), 'UTC', 'dd-MMM-yy'); }

function loadSeen() {
  const s = PropertiesService.getScriptProperties().getProperty('seen');
  return s ? JSON.parse(s) : [];
}
function saveSeen(arr) {
  PropertiesService.getScriptProperties().setProperty('seen', JSON.stringify(arr.slice(-600)));
}

/*
 * Manual status changes, one Script Property per App ID (no 9 KB map limit):
 *   manual:<appId> = {"at": epochMs, "to": "<status>", "appliedAt": epochMs of the latest manual move into Applied}
 */
const MANUAL_PREFIX = 'manual:';

/** Records a manual status change for an App ID. Used by the onEdit trigger (and later by apiSetStatus). */
function recordManualStatus(appId, to, atMs) {
  const props = PropertiesService.getScriptProperties();
  const key = MANUAL_PREFIX + appId;
  const prev = props.getProperty(key);
  const rec = prev ? JSON.parse(prev) : {};
  rec.at = atMs;
  rec.to = to;
  if (to === 'Applied') rec.appliedAt = atMs;
  props.setProperty(key, JSON.stringify(rec));
}

/** All manual-change records: {appId: {at, to, appliedAt}}. */
function loadManual() {
  const all = PropertiesService.getScriptProperties().getProperties();
  const out = {};
  Object.keys(all).forEach(k => {
    if (k.indexOf(MANUAL_PREFIX) === 0) {
      try { out[k.substring(MANUAL_PREFIX.length)] = JSON.parse(all[k]); } catch (e) { console.error('bad ' + k); }
    }
  });
  return out;
}

function staleDays() { return parseStaleDays(PropertiesService.getScriptProperties().getProperty('STALE_DAYS')); }

/** Optional: run once to forget which emails were processed (re-scans the lookback window). */
function resetSeen() { PropertiesService.getScriptProperties().deleteProperty('seen'); }
