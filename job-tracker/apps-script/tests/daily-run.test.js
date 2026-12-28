'use strict';
// End-to-end runs of dailyRun against a fake Sheet and fake Gmail.
// All companies, people and addresses are made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, dayOf, rowsOf, reviewsOf, MY_EMAIL } = require('./harness');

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
function stamp(text) { return '[auto 15-Dec-26] ' + text; }

test('LinkedIn "sent to" email adds an Applied row with no title, a follow-up in 7 days, and a review flag', () => {
  const env = run({ emails: [{ id: 'm1', from: LINKEDIN, subject: 'Your application was sent to Acme Corp' }] });
  const rows = find(env, 'Acme Corp');
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    company: 'Acme Corp', role: '', source: 'LinkedIn', applied: T, status: 'Applied', last: null, next: T + 7,
    notes: stamp('Needs review: job title missing'),
  });
  assert.deepEqual(reviewsOf(env), ['Needs Review']); // FR-7: a missing title
});

test('LinkedIn "application to ROLE at COMPANY" email keeps the title', () => {
  const env = run({ emails: [{ id: 'm1', from: LINKEDIN, subject: 'Your application to Backend Engineer at Globex' }] });
  const r = find(env, 'Globex')[0];
  assert.equal(r.role, 'Backend Engineer');
  assert.equal(r.source, 'LinkedIn');
});

test('new rows are appended after the last data row', () => {
  const env = run({
    rows: [{ company: 'Old One', source: 'LinkedIn', applied: T - 10, status: 'Applied' }],
    emails: [{ id: 'm1', from: LINKEDIN, subject: 'Your application was sent to Acme Corp' }],
  });
  assert.equal(env.sheet1.data[2][1], 'Acme Corp'); // row 3: header, Old One, Acme Corp
});

test('duplicate rule: same company within 3 days, no title, adds nothing', () => {
  const env = run({
    rows: [{ company: 'Acme Corp Pvt Ltd', source: 'LinkedIn', applied: T - 3, status: 'Applied' }],
    emails: [{ id: 'm1', from: LINKEDIN, subject: 'Your application was sent to Acme Corp' }],
  });
  assert.equal(rowsOf(env).length, 1);
});

test('duplicate rule: a gap over 3 days, or two different titles, adds a row', () => {
  const env = run({
    rows: [
      { company: 'Globex', source: 'LinkedIn', applied: T - 4, status: 'Applied' },
      { company: 'Initech', role: 'Data Analyst', source: 'LinkedIn', applied: T, status: 'Applied' },
    ],
    emails: [
      { id: 'm1', from: LINKEDIN, subject: 'Your application was sent to Globex' },
      { id: 'm2', from: LINKEDIN, subject: 'Your application to Backend Engineer at Initech' },
    ],
  });
  assert.equal(find(env, 'Globex').length, 2);
  assert.equal(find(env, 'Initech').length, 2);
});

test('a rejection email moves a matched row to Rejected and clears the follow-up', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 10, status: 'Applied', next: T - 3 }],
    emails: [{ id: 'm1', from: ACME, subject: 'Your application at Acme Corp', body: 'Unfortunately we will not be moving forward.' }],
  });
  const r = find(env, 'Acme Corp')[0];
  assert.equal(r.status, 'Rejected');
  assert.equal(r.last, T);
  assert.equal(r.next, null);
  assert.equal(r.notes, stamp('Rejected email: "Your application at Acme Corp"'));
});

test('an assessment email moves Applied up to Assessment (the new name)', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status: 'Applied', next: T + 2 }],
    emails: [{ id: 'm1', from: ACME, subject: 'Next steps with Acme Corp', body: 'Please complete the HackerRank coding test.' }],
  });
  const r = find(env, 'Acme Corp')[0];
  assert.equal(r.status, 'Assessment');
  assert.equal(r.next, T + 2); // follow-up date kept
});

test('automation never downgrades: an assessment email leaves Interview alone', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status: 'Interview' }],
    emails: [{ id: 'm1', from: ACME, subject: 'Acme Corp test link', body: 'Please complete the coding test.' }],
  });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Interview');
  assert.equal(env.sheet1.writes.length, 0);
});

test('locked statuses are never changed by email', () => {
  for (const status of ['Offer', 'Accepted', 'Withdrawn']) {
    const env = run({
      rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status }],
      emails: [{ id: 'm1', from: ACME, subject: 'Acme Corp update', body: 'Unfortunately we are not moving forward.' }],
    });
    assert.equal(find(env, 'Acme Corp')[0].status, status);
    assert.equal(env.sheet1.writes.length, 0);
  }
});

test('Rejected rows are never changed by email', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status: 'Rejected' }],
    emails: [{ id: 'm1', from: ACME, subject: 'Acme Corp interview', body: 'We would like to invite you to an interview.' }],
  });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Rejected');
});

test('an offer email sets Offer and lists it for review', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 20, status: 'Interview' }],
    emails: [{ id: 'm1', from: ACME, subject: 'Acme Corp offer', body: 'We are pleased to offer you the position.' }],
  });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Offer');
  const html = env.sentMail[0].htmlBody;
  assert.match(html, /Offer \(verify!\)/);
});

test('a status email that matches no row goes to the Review list, not a row', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status: 'Applied' }],
    emails: [{ id: 'm1', from: 'Hooli Recruiting <jobs@hooli.example>', subject: 'Interview invitation', body: 'We would like to schedule a call.' }],
  });
  assert.equal(env.sheet1.writes.length, 0);
  const today = env.sheets.Today.data.map(r => r.join('|')).join('\n');
  assert.match(today, /REVIEW: emails and rows to check by hand \(1\)/);
  assert.match(today, /Hooli Recruiting\|Interview Scheduled/);
});

test('ignored senders and subjects, my own emails and old emails change nothing', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status: 'Applied' }],
    emails: [
      { id: 'm1', from: 'LeetCode <no-reply@leetcode.com>', subject: 'Acme Corp interview prep', body: 'interview' },
      { id: 'm2', from: ACME, subject: 'Job alert: Acme Corp interview roles', body: 'interview' },
      { id: 'm3', from: 'Me <' + MY_EMAIL + '>', subject: 'Acme Corp', body: 'Unfortunately not moving forward' },
      { id: 'm4', from: ACME, subject: 'Acme Corp', body: 'Unfortunately not moving forward', daysAgo: 6 },
    ],
  });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Applied');
  assert.equal(env.sheet1.writes.length, 0);
});

test('emails already seen are skipped, and new ids are remembered', () => {
  const email = { id: 'm1', from: LINKEDIN, subject: 'Your application was sent to Acme Corp' };
  const first = run({ emails: [email] });
  assert.deepEqual(JSON.parse(first.props.seen), ['m1']);
  const second = run({ emails: [email], props: { seen: first.props.seen } });
  assert.equal(rowsOf(second).length, 0);
});

test('Wellfound "successfully submitted" adds an Applied row', () => {
  const env = run({ emails: [{ id: 'w1', from: WELLFOUND, subject: 'Application to Initech successfully submitted' }] });
  const r = find(env, 'Initech')[0];
  assert.equal(r.source, 'Wellfound');
  assert.equal(r.status, 'Applied');
});

// The layout of Wellfound's confirmation email, as seen in a real one (company and title made up).
const WELLFOUND_HTML = [
  '<h1>Your application has been submitted!</h1><p>If there is a match, we will make an email introduction.</p>',
  '<div><b>Software Developer</b></div>',
  '<div>Initech Labs &middot; Springfield &middot; Remote</div>',
  '<div>&#8377;97-1000K</div>',
  '<div>You applied today</div><a href="#">View my application</a>',
].join('\n');

test('Wellfound confirmation: the job title and place come from the email body, so nothing is flagged', () => {
  const env = run({ emails: [{ id: 'w1', from: WELLFOUND, subject: 'Application to Initech Labs successfully submitted', html: WELLFOUND_HTML }] });
  const r = find(env, 'Initech Labs')[0];
  assert.equal(r.role, 'Software Developer');
  assert.equal(r.source, 'Wellfound');
  assert.equal(r.status, 'Applied');
  assert.equal(env.sheet1.data[1][3], 'Springfield'); // the Location column
  assert.equal(r.notes, '');
  assert.deepEqual(reviewsOf(env), ['']); // no "job title missing" flag
});

test('Wellfound confirmation: a plain-text body works too', () => {
  const body = 'Your application has been submitted!\nBackend Engineer\nInitech Labs \u00b7 Pune \u00b7 Hybrid\nYou applied today';
  const env = run({ emails: [{ id: 'w1', from: WELLFOUND, subject: 'Application to Initech Labs successfully submitted', body }] });
  assert.equal(find(env, 'Initech Labs')[0].role, 'Backend Engineer');
});

test('Wellfound confirmation: a body that does not name the same company leaves the title blank and flagged', () => {
  const body = 'Backend Engineer\nSomebody Else \u00b7 Pune \u00b7 Remote';
  const env = run({ emails: [{ id: 'w1', from: WELLFOUND, subject: 'Application to Initech Labs successfully submitted', body }] });
  assert.equal(find(env, 'Initech Labs')[0].role, '');
  assert.deepEqual(reviewsOf(env), ['Needs Review']);
});

test('Wellfound confirmation: an unfamiliar body layout still adds the row, flagged for the missing title', () => {
  const env = run({ emails: [{ id: 'w1', from: WELLFOUND, subject: 'Application to Initech Labs successfully submitted', body: 'Thanks for applying.' }] });
  assert.equal(find(env, 'Initech Labs')[0].role, '');
  assert.deepEqual(reviewsOf(env), ['Needs Review']);
});

test('Wellfound single-company update is treated as a rejection', () => {
  const env = run({
    rows: [{ company: 'Initech', source: 'Wellfound', applied: T - 10, status: 'Applied' }],
    emails: [{ id: 'w1', from: WELLFOUND, subject: 'An update from Initech', body: 'Thank you for your interest.' }],
  });
  const r = find(env, 'Initech')[0];
  assert.equal(r.status, 'Rejected');
  assert.equal(r.notes, stamp('Wellfound update (treated as rejection)'));
});

test('Wellfound update about several companies goes to Review', () => {
  const env = run({
    emails: [{ id: 'w1', from: WELLFOUND, subject: 'An update from Initech and 2 others', body: 'Updates.' }],
  });
  assert.equal(env.sheet1.writes.length, 0);
  const today = env.sheets.Today.data.map(r => r.join('|')).join('\n');
  assert.match(today, /Wellfound\|Update/);
});

test('Wellfound expired digest adds Ghosted rows, or ghosts a matching row', () => {
  const body = [
    'Your applications have expired',
    'Backend Intern',
    '<https://wellfound.com/jobs/123>',
    'Umbrella Labs · Mumbai',
    'Expired, Applied 20 days ago',
    'Data Analyst',
    '<https://wellfound.com/jobs/456>',
    'Initech · Remote',
    'Expired, Applied 12 days ago',
  ].join('\n');
  const env = run({
    rows: [{ company: 'Initech', source: 'Wellfound', applied: T - 10, status: 'Applied', next: T - 3 }],
    emails: [{ id: 'w1', from: WELLFOUND, subject: 'An update from Wellfound', body }],
  });
  const added = find(env, 'Umbrella Labs')[0];
  assert.deepEqual(added, {
    company: 'Umbrella Labs', role: 'Backend Intern', source: 'Wellfound', applied: T - 20, status: 'Ghosted',
    last: null, next: null, notes: stamp('Wellfound: expired with no response'),
  });
  const ghosted = find(env, 'Initech')[0];
  assert.equal(ghosted.status, 'Ghosted');
  assert.equal(ghosted.next, null);
});

test('Applied rows with no reply for 45 days become Ghosted', () => {
  const env = run({
    rows: [
      { company: 'Acme Corp', source: 'LinkedIn', applied: T - 45, status: 'Applied', next: T - 38 },
      { company: 'Globex', source: 'LinkedIn', applied: T - 44, status: 'Applied', next: T - 37 },
      { company: 'Initech', source: 'LinkedIn', applied: T - 90, status: 'Interview' },
    ],
  });
  const acme = find(env, 'Acme Corp')[0];
  assert.equal(acme.status, 'Ghosted');
  assert.equal(acme.next, null);
  assert.equal(acme.last, null);
  assert.equal(acme.notes, stamp('No reply in 45+ days'));
  assert.equal(find(env, 'Globex')[0].status, 'Applied');
  assert.equal(find(env, 'Initech')[0].status, 'Interview');
});

test('notes are appended in full: existing text is never cut (C4, #35)', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 45, status: 'Applied', notes: 'x'.repeat(295) }],
  });
  assert.equal(find(env, 'Acme Corp')[0].notes, 'x'.repeat(295) + '; ' + stamp('No reply in 45+ days'));
});

test('formula columns A, N and Q are never written', () => {
  const env = run({
    rows: [
      { company: 'Acme Corp', source: 'LinkedIn', applied: T - 45, status: 'Applied' },
      { company: 'Initech', source: 'Wellfound', applied: T - 10, status: 'Applied' },
    ],
    emails: [
      { id: 'm1', from: LINKEDIN, subject: 'Your application to SDE at Globex' },
      { id: 'w1', from: WELLFOUND, subject: 'An update from Initech', body: 'Thanks.' },
    ],
  });
  assert.ok(env.sheet1.writes.length > 0);
  const bad = env.sheet1.writes.filter(w => w.col === 1 || w.col === 14 || w.col === 17);
  assert.deepEqual(bad, []);
});

test('the Today tab and the email list due, upcoming and in-progress items', () => {
  const env = run({
    rows: [
      { company: 'Acme Corp', role: 'SDE', source: 'LinkedIn', applied: T - 9, status: 'Applied', next: T - 2 },
      { company: 'Globex', role: 'Backend', source: 'LinkedIn', applied: T - 5, status: 'Applied', next: T + 2 },
      { company: 'Initech', role: 'SDE', source: 'Wellfound', applied: T - 20, status: 'Interview' },
      { company: 'Umbrella Labs', role: 'Intern', source: 'Wellfound', applied: T - 8, status: 'Online Assessment' },
    ],
  });
  const tab = env.sheets.Today.data;
  assert.equal(tab[0][0], "Today's plan: 15-Dec-26");
  const text = tab.map(r => r.join('|')).join('\n');
  assert.match(text, /DO TODAY: follow-ups due \(1\)/);
  assert.match(text, /Acme Corp\|SDE\|Applied\|06-Dec-26\|13-Dec-26\|2d overdue\. Send follow-up/);
  assert.match(text, /COMING UP: next 3 days \(1\)/);
  assert.match(text, /Globex\|Backend\|Applied\|10-Dec-26\|17-Dec-26\|In 2 day\(s\)\./);
  assert.match(text, /IN PROGRESS: assessments and interviews \(2\)/);
  assert.match(text, /Tracked 4 \| Applied 2 \| Assessment 1 \| Interview 1 \| Offer 0 \| Rejected 0 \| Ghosted 0/);

  assert.equal(env.sentMail.length, 1);
  const mail = env.sentMail[0];
  assert.equal(mail.to, MY_EMAIL);
  assert.equal(mail.subject, 'Job tracker 15-Dec-26: 1 follow-up(s), 2 assessment/interview(s)');
});

test('with nothing to do, the email says so', () => {
  const env = run({});
  assert.match(env.sentMail[0].htmlBody, /Nothing needs your attention today\./);
});

test('a company\'s "we received your application" email leaves the row as Applied', () => {
  const body = "Thank you for applying. We've received your application successfully. If your profile is shortlisted, we'll reach out with the next steps. If your application isn't selected, we'll let you know.";
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'Email', applied: T - 1, status: 'Applied' }],
    emails: [{ id: 'c1', from: 'Acme Corp/Backend Engineer <job.x@recruitee-email.example>', subject: 'Backend Engineer - Confirmation of your application', body }],
  });
  assert.equal(find(env, 'Acme Corp')[0].status, 'Applied');
});

test('job emails found in Spam only reach the Review list: no row, no status change', () => {
  const env = run({
    rows: [{ company: 'Globex Corp', source: 'LinkedIn', applied: T - 4, status: 'Applied' }],
    emails: [
      { id: 's1', spam: true, from: 'Globex Talent <jobs@globexcorp.example>', subject: 'Interview invitation',
        body: 'You have been shortlisted. Please schedule your interview here.' },
      { id: 's2', spam: true, from: 'Prizes <win@lottery.example>', subject: 'You won', body: 'Claim your prize now.' },
    ],
  });
  assert.ok(env.searches.some(q => q.indexOf('in:spam') === 0));
  assert.equal(find(env, 'Globex Corp')[0].status, 'Applied');
  assert.equal(rowsOf(env).length, 1);
  const text = env.sheets.Today.data.map(r => r.join('|')).join('\n');
  assert.match(text, /Globex Corp\|In Spam: Interview Scheduled\|.*found in Spam/);
  assert.doesNotMatch(text, /lottery|You won/);
});

test('a Spam message is listed once, not again on the next run', () => {
  const emails = [{ id: 's1', spam: true, from: 'Globex Talent <jobs@globexcorp.example>', subject: 'Interview invitation',
    body: 'You have been shortlisted. Please schedule your interview here.' }];
  const env = load({ rows: [{ company: 'Globex Corp', source: 'LinkedIn', applied: T - 4, status: 'Applied' }], emails });
  const count = () => (env.sheets.Today.data.map(r => r.join('|')).join('\n').match(/In Spam: Interview Scheduled/g) || []).length;
  env.code.dailyRun();
  assert.equal(count(), 1);
  env.code.dailyRun();
  assert.equal(count(), 0); // already reported, so not listed again
});

/* ---------- the Sent scan (Cold Email) ---------- */

const SENT_APPLY = { id: 'x1', from: MY_EMAIL, to: 'Priya Rao <priya@initechlabs.example>', attachments: true,
  subject: 'Application for Backend Engineer - Jane Doe', body: 'Hi, please find my resume attached.' };

test('a sent application with an attachment becomes a Cold Email row, flagged for review, with no address or name copied', () => {
  const env = run({ emails: [SENT_APPLY] });
  assert.ok(env.searches.some(q => q.indexOf('in:sent') === 0));
  const rows = find(env, 'Initechlabs');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].role, 'Backend Engineer');
  assert.equal(rows[0].source, 'Cold Email');
  assert.equal(rows[0].status, 'Applied');
  assert.equal(rows[0].next, T + 7);
  assert.deepEqual(reviewsOf(env), ['Needs Review']);
  const sheet = JSON.stringify(env.sheet1.data);
  assert.doesNotMatch(sheet, /priya|Priya|Jane|initechlabs\.example/);
});

test('a sent follow-up to a company you track logs a note and moves the dates; no new row', () => {
  const env = run({
    rows: [{ company: 'Initech Labs', source: 'Cold Email', applied: T - 9, status: 'Applied', next: T - 2 }],
    emails: [{ id: 'x2', from: MY_EMAIL, to: 'priya@initechlabs.example', subject: 'Following up on my application', body: 'Hi' }],
  });
  assert.equal(rowsOf(env).length, 1);
  const r = find(env, 'Initech Labs')[0];
  assert.equal(r.last, T);
  assert.equal(r.next, T + 7);
  assert.match(r.notes, /Email sent on .* \(follow-up\)/);
});

test('sent mail with no attachment to an unknown company, or to yourself, adds nothing', () => {
  const env = run({ emails: [
    { id: 'x3', from: MY_EMAIL, to: 'a@initechlabs.example', subject: 'Following up on my application', body: 'Hi' },
    { id: 'x4', from: MY_EMAIL, to: MY_EMAIL, attachments: true, subject: 'Application for Dev', body: 'note to self' },
  ] });
  assert.equal(rowsOf(env).length, 0);
});

test('a sent application to a personal address is listed for review, not added', () => {
  const env = run({ emails: [{ id: 'x5', from: MY_EMAIL, to: 'hr.person@gmail.com', attachments: true,
    subject: 'Application for QA Engineer', body: 'Resume attached' }] });
  assert.equal(rowsOf(env).length, 0);
  const text = env.sheets.Today.data.map(r => r.join('|')).join('\n');
  assert.match(text, /Cold email: company unknown/);
  assert.doesNotMatch(text, /hr\.person|gmail\.com/);
});

test('roleFromSubject reads the title and gives nothing when there is none', () => {
  const { load: l } = require('./harness');
  const code = l().code;
  assert.equal(code.roleFromSubject('Application for Backend Engineer - Jane Doe'), 'Backend Engineer');
  assert.equal(code.roleFromSubject('Applying for the Python Developer position at Acme'), 'Python Developer');
  assert.equal(code.roleFromSubject('Resume attached'), '');
});
