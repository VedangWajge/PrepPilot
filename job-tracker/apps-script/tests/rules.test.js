'use strict';
// Unit tests for the pure functions extracted from the Google-calling code.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, dayOf, plain } = require('./harness');

const { code } = load();
const T = dayOf(2026, 12, 15);
const LINKEDIN = 'LinkedIn <jobs-noreply@linkedin.com>';
const WELLFOUND = 'Wellfound <team@hi.wellfound.com>';

test('parseApplicationSubject: LinkedIn and Wellfound confirmations', () => {
  assert.deepEqual(plain(code.parseApplicationSubject(LINKEDIN, 'Your application was sent to Acme Corp')),
    { company: 'Acme Corp', role: '', source: 'LinkedIn' });
  assert.deepEqual(plain(code.parseApplicationSubject(LINKEDIN, 'Your application to Backend Engineer at Globex')),
    { company: 'Globex', role: 'Backend Engineer', source: 'LinkedIn' });
  assert.deepEqual(plain(code.parseApplicationSubject(WELLFOUND, 'Application to Initech successfully submitted')),
    { company: 'Initech', role: '', source: 'Wellfound' });
});

test('parseApplicationSubject: anything else is not a confirmation', () => {
  assert.equal(code.parseApplicationSubject(LINKEDIN, 'You appeared in 5 searches'), null);
  assert.equal(code.parseApplicationSubject(LINKEDIN, 'Application to Initech successfully submitted'), null);
  assert.equal(code.parseApplicationSubject(WELLFOUND, 'An update from Initech'), null);
  assert.equal(code.parseApplicationSubject('HR <hr@acmecorp.example>', 'Your application was sent to Acme'), null);
});

test('classifyStatusEmail: offer beats rejection beats assessment beats interview', () => {
  const from = 'HR <hr@acmecorp.example>';
  assert.equal(code.classifyStatusEmail(from, 'Update', 'We are pleased to offer you. Unfortunately...'), 'Offer');
  assert.equal(code.classifyStatusEmail(from, 'Update', 'Unfortunately, after the interview...'), 'Rejected');
  assert.equal(code.classifyStatusEmail(from, 'Update', 'Complete the coding test before your interview'),
    'Online Assessment');
  assert.equal(code.classifyStatusEmail(from, 'Interview invite', ''), 'Interview');
  assert.equal(code.classifyStatusEmail(from, 'Thanks for applying', 'We received your application.'), null);
});

test('classifyStatusEmail: ignored senders and subjects', () => {
  assert.equal(code.classifyStatusEmail('LeetCode <no-reply@leetcode.com>', 'Interview prep', ''), null);
  assert.equal(code.classifyStatusEmail('HR <hr@acmecorp.example>', 'Job alert: interview roles', ''), null);
});

test('wellfoundUpdateCompany: one company only', () => {
  assert.equal(code.wellfoundUpdateCompany('An update from Initech'), 'Initech');
  assert.equal(code.wellfoundUpdateCompany('An update from Initech and 2 others'), null);
  assert.equal(code.wellfoundUpdateCompany('An update from Initech and 1 other'), null);
  assert.equal(code.wellfoundUpdateCompany('An update from Initech, Globex'), null);
  assert.equal(code.wellfoundUpdateCompany('Something else'), null);
});

test('isDuplicate: normalised company, same source, within 3 days', () => {
  const rows = [{ company: 'Acme Corp Pvt Ltd', source: 'LinkedIn', applied: T }];
  assert.equal(code.isDuplicate(rows, 'Acme Corp', 'LinkedIn', T + 3), true);
  assert.equal(code.isDuplicate(rows, 'Acme Corp', 'LinkedIn', T - 3), true);
  assert.equal(code.isDuplicate(rows, 'Acme Corp', 'LinkedIn', T + 4), false);
  assert.equal(code.isDuplicate(rows, 'Acme Corp', 'Wellfound', T), false);
  assert.equal(code.isDuplicate([{ company: 'Acme Corp', source: 'LinkedIn', applied: null }], 'Acme Corp', 'LinkedIn', T),
    false);
});

test('canAutoSetStatus: forward moves only, never locked or Rejected rows', () => {
  assert.equal(code.canAutoSetStatus('Applied', 'Online Assessment'), true);
  assert.equal(code.canAutoSetStatus('Online Assessment', 'Interview'), true);
  assert.equal(code.canAutoSetStatus('Interview', 'Offer'), true);
  assert.equal(code.canAutoSetStatus('Interview', 'Online Assessment'), false); // downgrade
  assert.equal(code.canAutoSetStatus('Applied', 'Applied'), false);
  for (const locked of ['Offer', 'Accepted', 'Withdrawn']) {
    assert.equal(code.canAutoSetStatus(locked, 'Rejected'), false);
  }
  assert.equal(code.canAutoSetStatus('Rejected', 'Interview'), false);
});

test('canAutoSetStatus: Rejected from anywhere unlocked, Ghosted only from Applied', () => {
  assert.equal(code.canAutoSetStatus('Interview', 'Rejected'), true);
  assert.equal(code.canAutoSetStatus('Applied', 'Ghosted'), true);
  assert.equal(code.canAutoSetStatus('Online Assessment', 'Ghosted'), false);
  assert.equal(code.canAutoSetStatus('Wishlist', 'Ghosted'), true); // rank 0 -> 1 counts as "up"
});

test('appendNoteText: appends with "; " and keeps the last 300 characters', () => {
  assert.equal(code.appendNoteText('', 'A'), 'A');
  assert.equal(code.appendNoteText('old', 'new'), 'old; new');
  const long = code.appendNoteText('x'.repeat(299), 'STAMP');
  assert.equal(long.length, 300);
  assert.ok(long.endsWith('; STAMP'));
});

test('isStale: Applied for at least the given days', () => {
  assert.equal(code.isStale({ status: 'Applied', applied: T - 45 }, T, 45), true);
  assert.equal(code.isStale({ status: 'Applied', applied: T - 44 }, T, 45), false);
  assert.equal(code.isStale({ status: 'Interview', applied: T - 90 }, T, 45), false);
  assert.equal(code.isStale({ status: 'Applied', applied: null }, T, 45), false);
});

test('buildTodoData: due, soon and pending lists for a given day', () => {
  const rows = [
    { company: 'A', status: 'Applied', next: T - 1 },
    { company: 'B', status: 'Applied', next: T },
    { company: 'C', status: 'Interview', next: T + 3 },
    { company: 'D', status: 'Applied', next: T + 4 },
    { company: 'E', status: 'Rejected', next: T - 5 },
    { company: 'F', status: 'Online Assessment', next: null },
  ];
  const todo = code.buildTodoData(rows, [], [], T);
  assert.deepEqual(todo.due.map(i => i.r.company), ['A', 'B']);
  assert.equal(todo.due[0].note, '1d overdue. Send follow-up (email recruiter / LinkedIn message)');
  assert.equal(todo.due[1].note, 'Due today. Send follow-up (email recruiter / LinkedIn message)');
  assert.deepEqual(todo.soon.map(i => i.r.company), ['C']);
  assert.equal(todo.soon[0].note, 'In 3 day(s). Prep and confirm interview time');
  assert.deepEqual(todo.pending.map(i => i.r.company), ['C', 'F']);
  assert.equal(todo.total, 6);
  assert.equal(todo.counts.Applied, 3);
});
