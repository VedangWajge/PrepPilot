'use strict';
// Functions with no Google calls: matching, parsing and helpers.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, dayOf, plain } = require('./harness');

const { code } = load();

test('norm drops legal suffixes, case and punctuation', () => {
  assert.equal(code.norm('Acme Technologies Pvt Ltd'), 'acme');
  assert.equal(code.norm('Globex, Inc.'), 'globex');
  assert.equal(code.norm('Initech Solutions Private Limited'), 'initech');
  assert.equal(code.norm('Umbrella-Labs LLP'), 'umbrellalabs');
});

test('displayName reads the name part of a From header', () => {
  assert.equal(code.displayName('"Acme Talent" <careers@acmecorp.example>'), 'Acme Talent');
  assert.equal(code.displayName('Acme Talent <careers@acmecorp.example>'), 'Acme Talent');
  assert.equal(code.displayName('plain@acmecorp.example'), 'plain@acmecorp.example');
});

test('senderDomainWord returns the company word and ignores job platforms', () => {
  assert.equal(code.senderDomainWord('X <a@acmecorp.example>'), 'acmecorp');
  assert.equal(code.senderDomainWord('X <a@mail.globex.example>'), 'globex');
  assert.equal(code.senderDomainWord('Recruiting <no-reply@greenhouse.io>'), '');
  assert.equal(code.senderDomainWord('X <jobs@lever.co>'), '');
  assert.equal(code.senderDomainWord('no address'), '');
});

test('matchRow finds the company in sender, subject or body', () => {
  const rows = [
    { company: 'Acme Corp', status: 'Applied' },
    { company: 'Globex Systems', status: 'Applied' },
  ];
  assert.equal(code.matchRow(rows, 'Talent <a@acmecorp.example>', 'Your application at Acme Corp', '').company, 'Acme Corp');
  // Only the first 250 characters of the body count, and only for names of 8+ characters.
  assert.equal(code.matchRow(rows, 'HR <hr@ats.example>', 'Update', 'Thanks for applying to Globex Systems').company,
    'Globex Systems');
  assert.equal(code.matchRow(rows, 'HR <hr@ats.example>', 'Update', 'nothing relevant'), null);
});

test('matchRow matches on the sender domain alone', () => {
  const rows = [{ company: 'Acme Corp', status: 'Applied' }];
  assert.equal(code.matchRow(rows, 'Careers <jobs@acmecorp.example>', 'Next steps', '').company, 'Acme Corp');
});

test('matchRow prefers an active row, and skips short or bracketed names', () => {
  const rows = [
    { company: 'Acme Corp', status: 'Rejected', row: 2 },
    { company: 'Acme Corp', status: 'Applied', row: 3 },
    { company: 'IBM', status: 'Applied', row: 4 },
    { company: '(stealth)', status: 'Applied', row: 5 },
  ];
  assert.equal(code.matchRow(rows, 'X <x@ats.example>', 'Acme Corp update', '').row, 3);
  assert.equal(code.matchRow(rows, 'X <x@ats.example>', 'IBM update', ''), null);
  assert.equal(code.matchRow(rows, 'X <x@ats.example>', '(stealth) update', ''), null);
});

test('parseWellfoundDigest reads role, company and days ago', () => {
  const body = [
    'Your applications have expired',
    '',
    'Backend Intern',
    '<https://wellfound.com/jobs/123-backend-intern>',
    'Umbrella Labs · Mumbai',
    'Expired, Applied 20 days ago',
    '',
    'Data Analyst',
    '<https://wellfound.com/jobs/456-data-analyst>',
    'Initech · Remote',
    'Expired, Applied 1 day ago',
  ].join('\n');
  assert.deepEqual(plain(code.parseWellfoundDigest(body)), [
    { company: 'Umbrella Labs', role: 'Backend Intern', daysAgo: 20 },
    { company: 'Initech', role: 'Data Analyst', daysAgo: 1 },
  ]);
  assert.deepEqual(plain(code.parseWellfoundDigest('no jobs here')), []);
});

test('status-email patterns', () => {
  assert.ok(code.OFFER_RE.test('We are pleased to offer you the role'));
  assert.ok(code.REJECT_RE.test('Unfortunately we are not moving forward'));
  assert.ok(code.ASSESS_RE.test('Please complete the HackerRank coding test'));
  assert.ok(code.INTERVIEW_RE.test('You have been shortlisted for the next round'));
  assert.ok(code.IGNORE_FROM_RE.test('LeetCode <no-reply@leetcode.com>'));
  assert.ok(code.IGNORE_SUBJECT_RE.test('Job alert: 20 new jobs'));
});

test('status rules: the 14 statuses (spec 6.3)', () => {
  assert.deepEqual([...code.STATUSES], ['Wishlist', 'Applied', 'Referral Requested', 'Assessment',
    'Assessment Submitted', 'Shortlisted', 'Interview Scheduled', 'Technical Interview', 'HR Interview', 'On Hold', 'Offer', 'Accepted', 'Rejected',
    'Withdrawn', 'Ghosted']);
  assert.deepEqual([...code.LOCKED], ['On Hold', 'Technical Interview', 'HR Interview', 'Offer', 'Accepted', 'Withdrawn']);
  assert.deepEqual([...code.AUTO_SET], ['Applied', 'Assessment', 'Interview Scheduled', 'Offer', 'Rejected', 'Ghosted']);
  assert.deepEqual([...code.ACTIVE], ['Applied', 'Referral Requested', 'Assessment', 'Assessment Submitted',
    'Shortlisted', 'Interview Scheduled', 'Technical Interview', 'HR Interview']);
  const R = code.RANK;
  assert.ok(R['Wishlist'] < R['Applied'] && R['Applied'] === R['Referral Requested']);
  // Same rank as Assessment, and never set by automation: only the owner records a submission.
  assert.equal(R['Assessment Submitted'], R['Assessment']);
  assert.ok(!code.AUTO_SET.includes('Assessment Submitted') && !code.LOCKED.includes('Assessment Submitted'));
  assert.ok(R['Applied'] < R['Assessment'] && R['Assessment'] < R['Interview Scheduled']);
  assert.ok(R['Shortlisted'] === R['Interview Scheduled'] && R['Interview Scheduled'] < R['Offer'] && R['Offer'] < R['Accepted']);
  for (const s of Object.keys(code.LEGACY_STATUS)) assert.ok(!code.STATUSES.includes(s), s + ' is an old name');
});

test('esc escapes HTML', () => {
  assert.equal(code.esc('<b>A&B</b>'), '&lt;b&gt;A&amp;B&lt;/b&gt;');
});

test('date helpers', () => {
  const t = dayOf(2026, 12, 15);
  assert.equal(code.today(), t);
  assert.equal(code.fmtDay(t), '15-Dec-26');
  assert.equal(code.toSerial(t), t + 25569);
  assert.equal(code.toDay(t + 25569), t);
  assert.equal(code.toDay(''), null);
  assert.equal(code.toDay(15000), null);
});

test('parseWellfoundConfirmation reads the title above the "Company \u00b7 Place \u00b7 Mode" line', () => {
  const lines = ['Your application has been submitted!', 'Software Developer', 'SKT AI Labs \u00b7 Sidhi \u00b7 Remote', '\u20b997-1000K'];
  assert.deepEqual(plain(code.parseWellfoundConfirmation(lines, 'SKT AI LABS')), { role: 'Software Developer', location: 'Sidhi' });
  // The company is compared ignoring case and punctuation.
  assert.equal(code.parseWellfoundConfirmation(['Dev', 'Foo, Inc. \u00b7 Pune \u00b7 Remote'], 'Foo Inc').role, 'Dev');
});

test('parseWellfoundConfirmation gives nothing when it cannot be sure', () => {
  const blank = { role: '', location: '' };
  assert.deepEqual(plain(code.parseWellfoundConfirmation([], 'Acme')), blank);
  assert.deepEqual(plain(code.parseWellfoundConfirmation(['Dev', 'Other \u00b7 Pune \u00b7 Remote'], 'Acme')), blank);
  assert.deepEqual(plain(code.parseWellfoundConfirmation(['Dev', 'Acme \u00b7 Pune \u00b7 Remote'], '')), blank);
  // A title line that is itself a "a \u00b7 b" line, or very long, is not a title.
  assert.deepEqual(plain(code.parseWellfoundConfirmation(['A \u00b7 B', 'Acme \u00b7 Pune'], 'Acme')), blank);
  assert.deepEqual(plain(code.parseWellfoundConfirmation(['x'.repeat(121), 'Acme \u00b7 Pune'], 'Acme')), blank);
  // The company line comes first: there is no line above it.
  assert.deepEqual(plain(code.parseWellfoundConfirmation(['Acme \u00b7 Pune \u00b7 Remote'], 'Acme')), blank);
});
