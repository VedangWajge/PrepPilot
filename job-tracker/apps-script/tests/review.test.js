'use strict';
// #35: the Review column (S), append-only notes, the refined duplicate rule (Q8) and the formula guard.
// All companies are made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, dayOf, rowsOf, reviewsOf } = require('./harness');

const T = dayOf(2026, 12, 15);
const LINKEDIN = 'LinkedIn <jobs-noreply@linkedin.com>';
const WELLFOUND = 'Wellfound <team@hi.wellfound.com>';
const ACME = 'Acme Talent <careers@acmecorp.example>';

function run(opts) {
  const env = load(opts);
  env.code.dailyRun();
  return env;
}
function find(env, company) { return rowsOf(env).filter(r => r.company === company); }
function todayText(env) { return env.sheets.Today.data.map(r => r.join('|')).join('\n'); }
function stamp(text) { return '[auto 15-Dec-26] ' + text; }

test('the App ID and Review headers are added when missing', () => {
  const header = ['#', 'Company', 'Role', 'Location', 'Work mode', 'Source', 'Job link', 'Applied', 'Status',
    'Resume', 'Contact', 'Last', 'Next follow-up', 'Days', 'Salary', 'Notes', 'Flag'];
  const env = run({ header, rows: [] });
  assert.equal(env.sheet1.data[0][17], 'App ID');
  assert.equal(env.sheet1.data[0][18], 'Review');
});

/* ---------- possible duplicates (Q8 rule 3) ---------- */

test('a second untitled confirmation within 3 days flags the existing row and adds none', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 2, status: 'Applied', notes: 'mine' }],
    emails: [{ id: 'm1', from: LINKEDIN, subject: 'Your application was sent to Acme Corp' }],
  });
  assert.equal(find(env, 'Acme Corp').length, 1);
  assert.deepEqual(reviewsOf(env), ['Needs Review']);
  assert.equal(find(env, 'Acme Corp')[0].notes,
    'mine; ' + stamp('Needs review: Possible duplicate: LinkedIn confirmation "Your application was sent to Acme Corp" on 15-Dec-26'));
  assert.match(todayText(env), /Acme Corp\|Possible duplicate\|.*Your application was sent to Acme Corp \[possible duplicate of row 2\]/);
});

test('a different source does not prove a different job: LinkedIn then Wellfound is a possible duplicate', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 1, status: 'Applied' }],
    emails: [{ id: 'w1', from: WELLFOUND, subject: 'Application to Acme Corp successfully submitted' }],
  });
  assert.equal(find(env, 'Acme Corp').length, 1);
  assert.deepEqual(reviewsOf(env), ['Needs Review']);
  assert.match(find(env, 'Acme Corp')[0].notes, /Possible duplicate: Wellfound confirmation/);
});

test('a titled confirmation matching an untitled row is a possible duplicate too', () => {
  const env = run({
    rows: [{ company: 'Globex', source: 'LinkedIn', applied: T - 3, status: 'Applied' }],
    emails: [{ id: 'm1', from: LINKEDIN, subject: 'Your application to SDE at Globex' }],
  });
  assert.equal(find(env, 'Globex').length, 1);
  assert.deepEqual(reviewsOf(env), ['Needs Review']);
});

test('the same company and title within 3 days is a plain duplicate: no row, no flag', () => {
  const env = run({
    rows: [{ company: 'Globex', role: 'SDE', source: 'Wellfound', applied: T - 3, status: 'Applied' }],
    emails: [{ id: 'm1', from: LINKEDIN, subject: 'Your application to SDE at Globex' }],
  });
  assert.equal(find(env, 'Globex').length, 1);
  assert.deepEqual(reviewsOf(env), ['']);
  assert.deepEqual(env.sheet1.writes, []);
});

test('flagging never changes the status (FR-6)', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T, status: 'Assessment' }],
    emails: [{ id: 'm1', from: LINKEDIN, subject: 'Your application was sent to Acme Corp' }],
  });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Assessment');
  assert.deepEqual(env.sheet1.writes.filter(w => w.col === 9), []);
});

/* ---------- other reasons to flag (FR-7) ---------- */

test('a new Wellfound row with no title is flagged', () => {
  const env = run({ emails: [{ id: 'w1', from: WELLFOUND, subject: 'Application to Initech successfully submitted' }] });
  assert.deepEqual(reviewsOf(env), ['Needs Review']);
  assert.equal(find(env, 'Initech')[0].notes, stamp('Needs review: job title missing'));
});

test('a new row with a title is not flagged', () => {
  const env = run({ emails: [{ id: 'm1', from: LINKEDIN, subject: 'Your application to SDE at Globex' }] });
  assert.deepEqual(reviewsOf(env), ['']);
  assert.equal(find(env, 'Globex')[0].notes, '');
});

test('an offer set by automation is flagged', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', role: 'SDE', source: 'LinkedIn', applied: T - 20, status: 'Interview Scheduled' }],
    emails: [{ id: 'm1', from: ACME, subject: 'Acme Corp offer', body: 'We are pleased to offer you the position.' }],
  });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Offer');
  assert.deepEqual(reviewsOf(env), ['Needs Review']);
  assert.equal(find(env, 'Acme Corp')[0].notes, stamp('Possible OFFER email: "Acme Corp offer" - verify'));
});

test('an unrecognised status is flagged once, not again every day', () => {
  const first = run({ rows: [{ company: 'Hooli', source: 'LinkedIn', applied: T - 5, status: 'Pending', appId: 'h1' }] });
  assert.deepEqual(reviewsOf(first), ['Needs Review']);
  assert.equal(find(first, 'Hooli')[0].notes, stamp("Needs review: Unrecognised status 'Pending'"));

  const second = run({ rows: [{ company: 'Hooli', source: 'LinkedIn', applied: T - 5, status: 'Pending', review: 'Needs Review', notes: 'x' }] });
  assert.deepEqual(second.sheet1.writes, []);
  assert.match(todayText(second), /Unrecognised status 'Pending'/); // still listed until fixed
});

/* ---------- notes (C4) ---------- */

test('a note that would pass 50,000 characters is not written; it goes to the Today tab', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 45, status: 'Applied', notes: 'n'.repeat(49990) }],
  });
  const r = find(env, 'Acme Corp')[0];
  assert.equal(r.status, 'Ghosted'); // the status change itself still happens
  assert.equal(r.notes, 'n'.repeat(49990)); // P untouched
  assert.deepEqual(env.sheet1.writes.filter(w => w.col === 16), []);
  assert.match(todayText(env), /Acme Corp\|Note \(Notes cell full\)\|.*No reply in 45\+ days/);
});

/* ---------- guards and fixes ---------- */

test('setCell refuses the formula columns A, N and Q', () => {
  const env = load({ rows: [{ company: 'Acme Corp', status: 'Applied' }] });
  const ctx = { sheet: env.sheet1 };
  for (const col of [1, 14, 17]) {
    assert.throws(() => env.code.setCell(ctx, { row: 2 }, col, 'x'), /never written/);
  }
  assert.deepEqual(env.sheet1.writes, []);
});

test('a Wellfound expired entry that is a possible duplicate flags the match and leaves other rows alone', () => {
  const body = [
    'Your applications have expired',
    'Backend Intern',
    '<https://wellfound.com/jobs/123>',
    'Acme Corp · Mumbai',
    'Expired, Applied 2 days ago',
  ].join('\n');
  const env = run({
    rows: [
      { company: 'Acme Corp', source: 'LinkedIn', applied: T - 2, status: 'Applied', next: T + 5 },
      { company: 'Globex', role: 'SDE', source: 'LinkedIn', applied: T - 2, status: 'Applied', next: T + 5 },
    ],
    emails: [{ id: 'w1', from: WELLFOUND, subject: 'An update from Wellfound', body }],
  });
  assert.equal(rowsOf(env).length, 2);
  assert.equal(find(env, 'Globex')[0].next, T + 5); // the old "clear the last row's follow-up" step would have hit this
  assert.deepEqual(reviewsOf(env), ['Needs Review', '']);
});
