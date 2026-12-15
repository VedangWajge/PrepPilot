'use strict';
// #34: the 14 statuses, App IDs, the manual-change safeguard and the Ghosted count.
// All companies, people and addresses are made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, dayOf, rowsOf, appIdsOf, editEvent } = require('./harness');

const T = dayOf(2026, 12, 15);
const DAY = 86400000;
const LINKEDIN = 'LinkedIn <jobs-noreply@linkedin.com>';
const ACME = 'Acme Talent <careers@acmecorp.example>';
const REJECTION = { id: 'm1', from: ACME, subject: 'Acme Corp update', body: 'Unfortunately we are not moving forward.' };

function run(opts) {
  const env = load(opts);
  env.code.dailyRun();
  return env;
}
function find(env, company) { return rowsOf(env).filter(r => r.company === company); }
function todayText(env) { return env.sheets.Today.data.map(r => r.join('|')).join('\n'); }
function statusWrites(env) { return env.sheet1.writes.filter(w => w.col === 9); }

/* ---------- old status names ---------- */

test('rows with old status names are read as the new names and are not rewritten', () => {
  const env = run({
    rows: [
      { company: 'Acme Corp', role: 'SDE', source: 'LinkedIn', applied: T - 9, status: 'Referral Asked', next: T - 1 },
      { company: 'Globex', role: 'SDE', source: 'LinkedIn', applied: T - 9, status: 'Online Assessment' },
      { company: 'Initech', role: 'SDE', source: 'LinkedIn', applied: T - 9, status: 'Interview' },
    ],
  });
  assert.deepEqual(env.sheet1.writes, []); // nothing written: migrateStatuses does the renaming
  const text = todayText(env);
  assert.match(text, /DO TODAY: follow-ups due \(1\)\|*\n.*\nAcme Corp\|SDE\|Referral Requested\|/);
  assert.match(text, /IN PROGRESS: assessments and interviews \(2\)/);
  assert.match(text, /Globex\|SDE\|Assessment\|.*Check the deadline/);
  assert.match(text, /Initech\|SDE\|Interview Scheduled\|.*Prep and watch your inbox/);
  assert.match(text, /Assessment 1 \| Interview 1 \|/);
  assert.doesNotMatch(text, /Unrecognised status/);
});

test('an email on an old-name row writes the new name', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status: 'Online Assessment' }],
    emails: [{ id: 'm1', from: ACME, subject: 'Acme Corp interview', body: 'We would like to invite you to an interview.' }],
  });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Interview Scheduled');
  assert.deepEqual(statusWrites(env).map(w => w.value), ['Interview Scheduled']);
});

test('the Today counts add up the three interview statuses', () => {
  const env = run({
    rows: ['Interview Scheduled', 'Technical Interview', 'HR Interview', 'Shortlisted', 'On Hold'].map((status, i) => (
      { company: 'Co ' + i, source: 'LinkedIn', applied: T - 5, status })),
  });
  assert.match(todayText(env), /Tracked 5 \| Applied 0 \| Assessment 0 \| Interview 3 \|/);
  assert.match(todayText(env), /IN PROGRESS: assessments and interviews \(3\)/);
});

/* ---------- locked and unknown statuses ---------- */

test('an email about a locked row goes to Review and changes nothing', () => {
  for (const status of ['On Hold', 'Technical Interview', 'HR Interview', 'Offer', 'Accepted', 'Withdrawn']) {
    const env = run({ rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status }], emails: [REJECTION] });
    assert.equal(find(env, 'Acme Corp')[0].status, status);
    assert.deepEqual(env.sheet1.writes, [], status);
    assert.match(todayText(env), new RegExp('Acme Corp\\|Rejected\\|.*\\[row is ' + status + ' \\(never changed by automation\\)\\]'));
  }
});

test('a row whose status is not one of the 14 is listed for review and never changed by email', () => {
  const env = run({
    rows: [
      { company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status: 'Pending' },
      { company: 'Globex', source: 'LinkedIn', applied: T - 5, status: '' },
    ],
    emails: [REJECTION],
  });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Pending');
  assert.deepEqual(env.sheet1.writes, []);
  const text = todayText(env);
  assert.match(text, /Acme Corp\|Status\|.*Unrecognised status 'Pending' in row 2/);
  assert.match(text, /Globex\|Status\|.*Unrecognised status '' in row 3/);
  assert.match(text, /Acme Corp\|Rejected\|.*not one of the 14/);
});

/* ---------- App IDs (column R) ---------- */

test('rows with no App ID get one; existing IDs and every other cell stay as they are', () => {
  const env = run({
    rows: [
      { company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status: 'Applied', appId: '' },
      { company: 'Globex', source: 'LinkedIn', applied: T - 5, status: 'Applied', appId: 'keep-me' },
      { company: '', appId: '' }, // a blank row gets no ID
    ],
  });
  assert.deepEqual(appIdsOf(env), ['uuid-1', 'keep-me', '']);
  assert.deepEqual(env.sheet1.writes, [{ row: 2, col: 18, value: 'uuid-1' }]);
});

test('the App ID header is added when R1 is empty', () => {
  const header = ['#', 'Company', 'Role', 'Location', 'Work mode', 'Source', 'Job link', 'Applied', 'Status',
    'Resume', 'Contact', 'Last', 'Next follow-up', 'Days', 'Salary', 'Notes', 'Flag'];
  const env = run({ header, rows: [] });
  assert.equal(env.sheet1.data[0][17], 'App ID');
});

test('a new application gets an App ID', () => {
  const env = run({ emails: [{ id: 'm1', from: LINKEDIN, subject: 'Your application was sent to Acme Corp' }] });
  assert.deepEqual(appIdsOf(env), ['uuid-1']);
});

/* ---------- the onEdit trigger ---------- */

test('setup installs the daily trigger and the onEdit trigger', () => {
  const env = load({});
  env.code.setup();
  assert.deepEqual(env.triggers.map(t => t.name), ['dailyRun', 'recordManualEdit']);
  assert.ok(env.triggers[1].kinds.includes('onEdit'));
});

test('a hand edit to Status records the time and the new status, by App ID', () => {
  const env = load({ rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status: 'Applied', appId: 'a1' }] });
  env.code.recordManualEdit(editEvent(env, 2, 9, 'On Hold'));
  assert.deepEqual(JSON.parse(env.props['manual:a1']), { at: env.fixedMs, to: 'On Hold' });
  assert.deepEqual(env.sheet1.writes, []);
});

test('a hand edit typed with an old name is recorded under the new name', () => {
  const env = load({ rows: [{ company: 'Acme Corp', status: 'Applied', appId: 'a1' }] });
  env.code.recordManualEdit(editEvent(env, 2, 9, 'Interview'));
  assert.equal(JSON.parse(env.props['manual:a1']).to, 'Interview Scheduled');
});

test('a hand move into Applied also records the Ghosted restart', () => {
  const env = load({ rows: [{ company: 'Acme Corp', status: 'Ghosted', appId: 'a1' }] });
  env.code.recordManualEdit(editEvent(env, 2, 9, 'Applied'));
  assert.deepEqual(JSON.parse(env.props['manual:a1']), { at: env.fixedMs, to: 'Applied', appliedAt: env.fixedMs });
  // A later change to another status keeps the restart time.
  env.code.recordManualEdit(editEvent(env, 2, 9, 'On Hold'));
  assert.equal(JSON.parse(env.props['manual:a1']).appliedAt, env.fixedMs);
});

test('a pasted block over several rows records each row', () => {
  const env = load({
    rows: [
      { company: 'Acme Corp', status: 'Applied', appId: 'a1' },
      { company: 'Globex', status: 'Applied', appId: 'a2' },
    ],
  });
  env.sheet1.data[1][8] = 'Rejected';
  env.sheet1.data[2][8] = 'Withdrawn';
  env.code.recordManualEdit({ range: env.sheet1.getRange(1, 8, 3, 3) }); // header row included, columns H-J
  assert.equal(JSON.parse(env.props['manual:a1']).to, 'Rejected');
  assert.equal(JSON.parse(env.props['manual:a2']).to, 'Withdrawn');
});

test('edits outside column I, or on another tab, are ignored', () => {
  const env = load({ rows: [{ company: 'Acme Corp', status: 'Applied', appId: 'a1' }] });
  env.code.recordManualEdit(editEvent(env, 2, 16, 'my notes'));
  env.code.recordManualEdit({ range: { getSheet: () => ({ getName: () => 'Today' }) } });
  env.code.recordManualEdit(undefined);
  assert.equal(env.props['manual:a1'], undefined);
});

test('a hand edit on a row with no App ID gives it one first', () => {
  const env = load({ rows: [{ company: 'Acme Corp', status: 'Applied', appId: '' }] });
  env.code.recordManualEdit(editEvent(env, 2, 9, 'Rejected'));
  assert.deepEqual(appIdsOf(env), ['uuid-1']);
  assert.equal(JSON.parse(env.props['manual:uuid-1']).to, 'Rejected');
});

/* ---------- emails versus manual changes ---------- */

test('an email dated before a manual change is skipped and listed for review', () => {
  const env = load({ rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status: 'Applied', appId: 'a1' }],
    emails: [{ ...REJECTION, daysAgo: 1 }] });
  env.code.recordManualEdit(editEvent(env, 2, 9, 'Assessment'));
  env.code.dailyRun();
  assert.equal(find(env, 'Acme Corp')[0].status, 'Assessment');
  assert.deepEqual(env.sheet1.writes, []);
  assert.match(todayText(env), /Acme Corp\|Rejected\|.*email is older than your manual change to Assessment/);
});

test('an email dated after a manual change still applies', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status: 'Assessment', appId: 'a1' }],
    props: { 'manual:a1': JSON.stringify({ at: (T - 2) * DAY, to: 'Assessment' }) },
    emails: [REJECTION],
  });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Rejected');
});

test('a manual change on one row does not block emails about another', () => {
  const env = run({
    rows: [
      { company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status: 'Applied', appId: 'a1' },
      { company: 'Globex', source: 'LinkedIn', applied: T - 5, status: 'Applied', appId: 'a2' },
    ],
    props: { 'manual:a2': JSON.stringify({ at: (T + 1) * DAY, to: 'Applied' }) }, // after every email here
    emails: [REJECTION],
  });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Rejected');
});

/* ---------- Ghosted ---------- */

test('STALE_DAYS from Script Properties sets the Ghosted count', () => {
  const env = run({
    rows: [
      { company: 'Acme Corp', source: 'LinkedIn', applied: T - 30, status: 'Applied' },
      { company: 'Globex', source: 'LinkedIn', applied: T - 29, status: 'Applied' },
    ],
    props: { STALE_DAYS: '30' },
  });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Ghosted');
  assert.equal(find(env, 'Acme Corp')[0].notes, '[auto 15-Dec-26] No reply in 30+ days');
  assert.equal(find(env, 'Globex')[0].status, 'Applied');
});

test('an invalid STALE_DAYS falls back to 45', () => {
  const env = run({ rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 44, status: 'Applied' }],
    props: { STALE_DAYS: '3' } });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Applied');
});

test('a manual move back into Applied restarts the Ghosted count (I3)', () => {
  const env = run({
    rows: [
      { company: 'Acme Corp', source: 'LinkedIn', applied: T - 100, status: 'Applied', appId: 'a1' },
      { company: 'Globex', source: 'LinkedIn', applied: T - 100, status: 'Applied', appId: 'a2' },
    ],
    props: {
      'manual:a1': JSON.stringify({ at: (T - 10) * DAY, to: 'Applied', appliedAt: (T - 10) * DAY }),
      // Another kind of manual change does not restart the count.
      'manual:a2': JSON.stringify({ at: (T - 10) * DAY, to: 'Applied', appliedAt: (T - 60) * DAY }),
    },
  });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Applied');
  assert.equal(find(env, 'Globex')[0].status, 'Ghosted');
});

/* ---------- unchanged guarantees ---------- */

test('formula columns A, N and Q are still never written', () => {
  const env = load({
    rows: [
      { company: 'Acme Corp', source: 'LinkedIn', applied: T - 45, status: 'Applied', appId: '' },
      { company: 'Initech', source: 'LinkedIn', applied: T - 10, status: 'Online Assessment' },
    ],
    emails: [{ id: 'm1', from: LINKEDIN, subject: 'Your application to SDE at Globex' }, REJECTION],
  });
  env.code.setup();
  env.code.recordManualEdit(editEvent(env, 3, 9, 'HR Interview'));
  assert.ok(env.sheet1.writes.length > 0);
  assert.deepEqual(env.sheet1.writes.filter(w => w.col === 1 || w.col === 14 || w.col === 17), []);
});
