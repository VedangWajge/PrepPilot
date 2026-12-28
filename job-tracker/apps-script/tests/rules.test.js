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
    'Assessment');
  assert.equal(code.classifyStatusEmail(from, 'Interview invite', ''), 'Interview Scheduled');
  assert.equal(code.classifyStatusEmail(from, 'Thanks for applying', 'We received your application.'), null);
});

test('classifyStatusEmail: an application confirmation that only mentions shortlisting changes nothing', () => {
  const from = 'Acme/AI Backend Engineer <job.x@recruitee-email.com>';
  const subject = 'AI Backend Engineer (GenAI/Python) - Mumbai - Confirmation of your application';
  const body = "Thank you for applying. We've received your application successfully.\n\nOur team will review your profile and usually gets back within 5 to 7 working days. If your profile is shortlisted, we'll reach out with the next steps. If your application isn't selected, we'll let you know by email as well.\n\nNote: This is an automated email.";
  assert.equal(code.classifyStatusEmail(from, subject, body), null);
  // A conditional line alone never counts, even without the acknowledgement wording.
  assert.equal(code.classifyStatusEmail(from, 'Update', 'If you are shortlisted we will schedule an interview.'), null);
  assert.equal(code.classifyStatusEmail(from, 'Update', 'Should your profile be selected, an interview follows.'), null);
});

test('classifyStatusEmail: a real invite or result still counts, even beside an acknowledgement', () => {
  const from = 'HR <hr@acmecorp.example>';
  assert.equal(code.classifyStatusEmail(from, 'Thank you for applying',
    'We have reviewed it. You have been shortlisted. Please schedule your interview here.'), 'Interview Scheduled');
  assert.equal(code.classifyStatusEmail(from, 'Application received',
    'Thanks for applying. Please complete the coding test using this link.'), 'Assessment');
  assert.equal(code.classifyStatusEmail(from, 'Your application', 'Unfortunately, we are not moving forward.'), 'Rejected');
  assert.equal(code.classifyStatusEmail(from, 'Your application', 'If you have questions, reply. We are pleased to offer you the role.'), 'Offer');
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

test('duplicateCheck rule 1: the same job URL is a duplicate, whatever else differs', () => {
  const rows = [{ company: 'Acme Corp', role: 'SDE', applied: T - 30, link: 'https://www.acme.example/jobs/42/?ref=li' }];
  const r = code.duplicateCheck(rows, { company: 'Other', role: 'Other', link: 'http://acme.example/jobs/42#apply', applied: T });
  assert.equal(r.kind, 'duplicate');
  assert.equal(r.row, rows[0]);
  assert.equal(code.duplicateCheck(rows, { company: 'Other', role: '', link: 'https://acme.example/jobs/43', applied: T }).kind, 'new');
});

test('duplicateCheck rule 2: same company and title within 3 days, any source', () => {
  const rows = [{ company: 'Acme Corp Pvt Ltd', role: 'Backend Engineer', source: 'LinkedIn', applied: T }];
  for (const d of [-3, 0, 3]) {
    assert.equal(code.duplicateCheck(rows, { company: 'Acme Corp', role: 'backend engineer', applied: T + d }).kind, 'duplicate');
  }
  assert.equal(code.duplicateCheck(rows, { company: 'Acme Corp', role: 'Backend Engineer', applied: T + 4 }).kind, 'new');
  assert.equal(code.duplicateCheck(rows, { company: 'Acme Corp', role: 'Data Analyst', applied: T }).kind, 'new');
});

test('duplicateCheck rule 3: a missing title on either side is a possible duplicate, any source', () => {
  const titled = [{ company: 'Acme Corp', role: 'Backend Engineer', source: 'LinkedIn', applied: T }];
  const untitled = [{ company: 'Acme Corp', role: '', source: 'LinkedIn', applied: T }];
  assert.equal(code.duplicateCheck(titled, { company: 'Acme Corp', role: '', applied: T + 2 }).kind, 'possible');
  assert.equal(code.duplicateCheck(untitled, { company: 'Acme Corp', role: 'SDE', applied: T - 3 }).kind, 'possible');
  assert.equal(code.duplicateCheck(untitled, { company: 'Acme Corp', role: '', applied: T }).row, untitled[0]);
  assert.equal(code.duplicateCheck(untitled, { company: 'Acme Corp', role: '', applied: T + 4 }).kind, 'new');
  assert.equal(code.duplicateCheck(untitled, { company: 'Globex', role: '', applied: T }).kind, 'new');
});

test('duplicateCheck: a same-title match wins over a possible one; rows with no date never match', () => {
  const rows = [
    { company: 'Acme Corp', role: '', applied: T },
    { company: 'Acme Corp', role: 'SDE', applied: T },
  ];
  const r = code.duplicateCheck(rows, { company: 'Acme Corp', role: 'SDE', applied: T });
  assert.equal(r.kind, 'duplicate');
  assert.equal(r.row, rows[1]);
  assert.equal(code.duplicateCheck([{ company: 'Acme Corp', role: '', applied: null }], { company: 'Acme Corp', role: '', applied: T }).kind, 'new');
});

test('normUrl', () => {
  assert.equal(code.normUrl('HTTPS://www.Acme.example/Jobs/42/?x=1#y'), 'acme.example/jobs/42');
  assert.equal(code.normUrl(''), '');
  assert.equal(code.normUrl(null), '');
});

test('canAutoSetStatus: forward moves only, never locked or Rejected rows', () => {
  assert.equal(code.canAutoSetStatus('Applied', 'Assessment'), true);
  assert.equal(code.canAutoSetStatus('Referral Requested', 'Assessment'), true);
  assert.equal(code.canAutoSetStatus('Assessment', 'Interview Scheduled'), true);
  assert.equal(code.canAutoSetStatus('Shortlisted', 'Offer'), true);
  assert.equal(code.canAutoSetStatus('Interview Scheduled', 'Offer'), true);
  assert.equal(code.canAutoSetStatus('Ghosted', 'Interview Scheduled'), true); // a reply after all
  assert.equal(code.canAutoSetStatus('Interview Scheduled', 'Assessment'), false); // downgrade
  assert.equal(code.canAutoSetStatus('Shortlisted', 'Interview Scheduled'), false); // same rank
  assert.equal(code.canAutoSetStatus('Applied', 'Applied'), false);
  for (const locked of ['On Hold', 'Technical Interview', 'HR Interview', 'Offer', 'Accepted', 'Withdrawn']) {
    for (const next of ['Rejected', 'Offer', 'Ghosted', 'Interview Scheduled']) {
      assert.equal(code.canAutoSetStatus(locked, next), false, locked + ' -> ' + next);
    }
  }
  assert.equal(code.canAutoSetStatus('Rejected', 'Interview Scheduled'), false);
});

test('canAutoSetStatus: sets only the six automation statuses, never on unknown rows', () => {
  for (const next of ['Wishlist', 'Referral Requested', 'Shortlisted', 'Technical Interview', 'HR Interview', 'On Hold',
    'Accepted', 'Withdrawn']) {
    assert.equal(code.canAutoSetStatus('Applied', next), false, next);
  }
  assert.equal(code.canAutoSetStatus('', 'Assessment'), false);
  assert.equal(code.canAutoSetStatus('Pending', 'Rejected'), false);
  assert.equal(code.canAutoSetStatus('Online Assessment', 'Interview Scheduled'), false); // old names are mapped before this
});

test('canAutoSetStatus: Rejected from anywhere unlocked, Ghosted only from Applied', () => {
  assert.equal(code.canAutoSetStatus('Interview Scheduled', 'Rejected'), true);
  assert.equal(code.canAutoSetStatus('Ghosted', 'Rejected'), true);
  assert.equal(code.canAutoSetStatus('Applied', 'Ghosted'), true);
  assert.equal(code.canAutoSetStatus('Assessment', 'Ghosted'), false);
  assert.equal(code.canAutoSetStatus('Wishlist', 'Ghosted'), false); // spec 6.3: Ghosted only from Applied
});

test('appendNoteText: appends with "; " and never cuts the existing text', () => {
  assert.equal(code.appendNoteText('', 'A'), 'A');
  assert.equal(code.appendNoteText('old', 'new'), 'old; new');
  const long = code.appendNoteText('x'.repeat(299), 'STAMP');
  assert.equal(long, 'x'.repeat(299) + '; STAMP');
});

test('isStale: Applied for at least the given days', () => {
  assert.equal(code.isStale({ status: 'Applied', applied: T - 45 }, T, 45), true);
  assert.equal(code.isStale({ status: 'Applied', applied: T - 44 }, T, 45), false);
  assert.equal(code.isStale({ status: 'Interview Scheduled', applied: T - 90 }, T, 45), false);
  assert.equal(code.isStale({ status: 'Applied', applied: null }, T, 45), false);
  assert.equal(code.isStale({ status: 'Applied', applied: T - 30 }, T, 30), true);
});

test('isStale: a manual move into Applied restarts the count (I3)', () => {
  const r = { status: 'Applied', applied: T - 100 };
  assert.equal(code.isStale(r, T, 45, T - 10), false); // moved back to Applied 10 days ago
  assert.equal(code.isStale(r, T, 45, T - 45), true);
  assert.equal(code.isStale(r, T, 45, T - 200), true); // an older restart than the applied date does not count
  assert.equal(code.isStale(r, T, 45, null), true);
});

test('parseStaleDays: a whole number from 7 to 365, else 45', () => {
  assert.equal(code.parseStaleDays('30'), 30);
  assert.equal(code.parseStaleDays('7'), 7);
  assert.equal(code.parseStaleDays('365'), 365);
  for (const bad of [null, '', '6', '366', '30.5', 'abc', '-1']) assert.equal(code.parseStaleDays(bad), 45, String(bad));
});

test('canonicalStatus maps the three old names and trims', () => {
  assert.equal(code.canonicalStatus('Referral Asked'), 'Referral Requested');
  assert.equal(code.canonicalStatus(' Online Assessment '), 'Assessment');
  assert.equal(code.canonicalStatus('Interview'), 'Interview Scheduled');
  assert.equal(code.canonicalStatus('Applied'), 'Applied');
  assert.equal(code.canonicalStatus('Pending'), 'Pending');
  assert.equal(code.isKnownStatus('Pending'), false);
  assert.equal(code.isKnownStatus('On Hold'), true);
});

test('emailBlockReason: unknown or locked rows, and emails older than a manual change', () => {
  const manual = { a1: { at: 1000, to: 'Applied' } };
  assert.equal(code.emailBlockReason({ appId: 'a1', status: 'Applied' }, 2000, manual), '');
  assert.match(code.emailBlockReason({ appId: 'a1', status: 'Applied' }, 999, manual), /older than your manual change to Applied/);
  assert.match(code.emailBlockReason({ appId: 'a2', status: 'On Hold' }, 2000, manual), /row is On Hold/);
  assert.match(code.emailBlockReason({ appId: 'a2', status: 'Pending' }, 2000, manual), /not one of the 15/);
  assert.equal(code.emailBlockReason({ appId: 'a2', status: 'Applied' }, 0, manual), '');
});

test('buildTodoData: due, soon and pending lists for a given day', () => {
  const rows = [
    { company: 'A', status: 'Applied', next: T - 1 },
    { company: 'B', status: 'Applied', next: T },
    { company: 'C', status: 'Interview Scheduled', next: T + 3 },
    { company: 'D', status: 'Applied', next: T + 4 },
    { company: 'E', status: 'Rejected', next: T - 5 },
    { company: 'F', status: 'Assessment', next: null },
    { company: 'G', status: 'On Hold', next: T - 1 }, // not active: no follow-up
    { company: 'H', status: 'HR Interview', next: null },
  ];
  const todo = code.buildTodoData(rows, [], [], T);
  assert.deepEqual(todo.due.map(i => i.r.company), ['A', 'B']);
  assert.equal(todo.due[0].note, '1d overdue. Send follow-up (email recruiter / LinkedIn message)');
  assert.equal(todo.due[1].note, 'Due today. Send follow-up (email recruiter / LinkedIn message)');
  assert.deepEqual(todo.soon.map(i => i.r.company), ['C']);
  assert.equal(todo.soon[0].note, 'In 3 day(s). Prep and confirm interview time');
  assert.deepEqual(todo.pending.map(i => i.r.company), ['C', 'F', 'H']);
  assert.equal(todo.total, 8);
  assert.equal(todo.counts.Applied, 3);
});
