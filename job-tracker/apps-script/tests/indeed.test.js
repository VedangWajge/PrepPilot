'use strict';
// #24: the Indeed parser. Genuine Indeed Apply confirmations become rows; reminders and job alerts don't.
// The fixtures copy the shape of a real confirmation email; every company, URL and token is made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, dayOf, rowsOf, reviewsOf } = require('./harness');

const T = dayOf(2026, 12, 15);
const INDEED_APPLY = 'Indeed Apply <indeedapply@indeed.com>';
const LINKEDIN = 'LinkedIn <jobs-noreply@linkedin.com>';
const JOB_URL = 'https://careers.acmecorp.example/jobs/42?src=indeed';

/** An Indeed Apply confirmation body, shaped like the real one. */
function confirmationHtml(o) {
  const f = Object.assign({ role: 'Backend Engineer', company: 'Acme Corp', location: 'Pune', next: JOB_URL }, o);
  const view = f.next === null ? '' :
    '<a href="https://apply.indeed.com/indeedapply/confirmemail/viewjob?iaUid=FAKEUID&amp;apiToken=FAKETOKEN' +
    '&amp;next=' + encodeURIComponent(f.next) + '">View job</a>';
  const sentTo = f.company === null ? '' :
    '<p>The following items were sent to ' + f.company.replace(/&/g, '&amp;') + '. Good luck!</p>';
  return '<!DOCTYPE html><html><head><title></title><style type="text/css">a { color: inherit; }</style></head>' +
    '<body><!--[if mso]><table><![endif]--><div style="display:none">We&#39;ll help you get started&#847;&zwnj;</div>' +
    '<table><tr><td><h1>Application submitted</h1></td></tr>' +
    '<tr><td><b>' + f.role + '</b></td></tr>' +
    (f.company === null ? '' : '<tr><td>' + f.company.replace(/&/g, '&amp;') + '</td></tr>') +
    (f.location ? '<tr><td>- ' + f.location + '</td></tr>' : '') +
    '<tr><td>' + view + '</td></tr>' +
    '<tr><td>' + sentTo + '</td></tr>' +
    '<tr><td>&#9679;</td><td>Application</td></tr><tr><td>&#9679;</td><td>Resume</td></tr>' +
    '<tr><td>Never share financial info or take job offers without an interview.</td></tr>' +
    '<tr><td><a href="https://apply.indeed.com/indeedapply/confirmemail/contactus?iaUid=FAKEUID&amp;apiToken=FAKETOKEN">contact Indeed</a></td></tr>' +
    '</table></body></html>';
}

function confirmation(id, role, o, daysAgo) {
  return { id: id, from: INDEED_APPLY, subject: 'Indeed Application: ' + role, daysAgo: daysAgo || 0,
           html: confirmationHtml(Object.assign({ role: role }, o)),
           body: 'Your application has been submitted. Good luck!' };
}

function run(opts) {
  const env = load(opts);
  env.code.dailyRun();
  return env;
}
function plain(o) { return JSON.parse(JSON.stringify(o)); }
function todayText(env) { return env.sheets.Today.data.map(r => r.join('|')).join('\n'); }

/* ---------- the pure parser ---------- */

test('parseIndeedConfirmation reads the title, company, location and employer link', () => {
  const p = plain(require('./harness').load().code.parseIndeedConfirmation('Indeed Application: Backend Engineer',
    confirmationHtml({})));
  assert.deepEqual(p, { company: 'Acme Corp', role: 'Backend Engineer', location: 'Pune', link: JOB_URL, source: 'Indeed' });
});

test('parseIndeedConfirmation keeps a company name that ends in a full stop', () => {
  const { code } = load();
  const p = code.parseIndeedConfirmation('Indeed Application: SDE I', confirmationHtml({ role: 'SDE I', company: 'Initech Pvt Ltd.' }));
  assert.equal(p.company, 'Initech Pvt Ltd.');
  assert.equal(p.location, 'Pune');
});

test('parseIndeedConfirmation drops the empty parts of a location like "Remote, , India"', () => {
  const { code } = load();
  const p = code.parseIndeedConfirmation('Indeed Application: Software Developer- Fresher',
    confirmationHtml({ role: 'Software Developer- Fresher', company: 'Globex Technologies Private Limited', location: 'Remote, , India', next: null }));
  assert.equal(p.company, 'Globex Technologies Private Limited');
  assert.equal(p.role, 'Software Developer- Fresher');
  assert.equal(p.location, 'Remote, India');
  assert.equal(p.link, '');
});

test('parseIndeedConfirmation decodes entities in the company name', () => {
  const { code } = load();
  const p = code.parseIndeedConfirmation('Indeed Application: QA', confirmationHtml({ role: 'QA', company: 'Smith & Sons' }));
  assert.equal(p.company, 'Smith & Sons');
});

test('parseIndeedConfirmation: no company in the body gives company "", and a missing link gives link ""', () => {
  const { code } = load();
  const p = code.parseIndeedConfirmation('Indeed Application: Backend Engineer', confirmationHtml({ company: null, next: null }));
  assert.equal(p.company, '');
  assert.equal(p.link, '');
  assert.equal(p.role, 'Backend Engineer');
});

test('parseIndeedConfirmation never keeps Indeed\'s own tracking link', () => {
  const { code } = load();
  assert.equal(code.parseIndeedConfirmation('Indeed Application: X', confirmationHtml({ next: 'javascript:alert(1)' })).link, '');
  assert.equal(code.parseIndeedConfirmation('Indeed Application: X', confirmationHtml({ next: null })).link, '');
  const p = code.parseIndeedConfirmation('Indeed Application: X', confirmationHtml({}));
  assert.ok(p.link.indexOf('FAKETOKEN') < 0 && p.link.indexOf('indeed.com') < 0);
});

test('parseIndeedConfirmation: anything but an "Indeed Application:" subject is not a confirmation', () => {
  const { code } = load();
  assert.equal(code.parseIndeedConfirmation('Complete your application: Full Stack Engineer', confirmationHtml({})), null);
  assert.equal(code.parseIndeedConfirmation('Backend Developer @ Acme Corp', confirmationHtml({})), null);
  assert.equal(code.parseIndeedConfirmation('', ''), null);
});

test('htmlToText drops styles, comments and invisible characters, and decodes entities', () => {
  const { code } = load();
  assert.deepEqual(plain(code.htmlToText('<head><style>p{}</style></head><!-- x --><p>A&amp;B</p><td>&nbsp;&#847;</td><b> C  D </b>')),
    ['A&B', 'C D']);
});

/* ---------- the daily run ---------- */

test('an Indeed confirmation adds an Applied row with title, location, link and a follow-up date', () => {
  const env = run({ rows: [], emails: [confirmation('i1', 'Backend Engineer', {})] });
  const rows = rowsOf(env);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].company, 'Acme Corp');
  assert.equal(rows[0].role, 'Backend Engineer');
  assert.equal(rows[0].source, 'Indeed');
  assert.equal(rows[0].status, 'Applied');
  assert.equal(rows[0].applied, T);
  assert.equal(rows[0].next, T + env.code.CFG.FOLLOWUP_GAP_DAYS);
  assert.equal(env.sheet1.data[1][3], 'Pune');
  assert.equal(env.sheet1.data[1][6], JOB_URL);
  assert.deepEqual(reviewsOf(env), ['']);
  assert.ok(env.searches.some(q => q.indexOf('from:indeedapply@indeed.com subject:"Indeed Application"') === 0));
});

test('an Indeed confirmation with no title adds the row flagged Needs Review', () => {
  const env = run({ rows: [], emails: [confirmation('i1', '', {})] });
  assert.equal(rowsOf(env).length, 1);
  assert.equal(rowsOf(env)[0].role, '');
  assert.deepEqual(reviewsOf(env), ['Needs Review']);
  assert.match(rowsOf(env)[0].notes, /Needs review: job title missing/);
});

test('an Indeed confirmation without a company adds no row and is listed for review', () => {
  const env = run({ rows: [], emails: [confirmation('i1', 'Backend Engineer', { company: null })] });
  assert.equal(rowsOf(env).length, 0);
  assert.match(todayText(env), /Indeed Application: Backend Engineer/);
  assert.match(todayText(env), /company not found/);
});

test('a "Complete your application" reminder adds nothing and lists nothing', () => {
  const env = run({ rows: [], emails: [{ id: 'i1', from: INDEED_APPLY, subject: 'Complete your application: Full Stack Engineer',
                                         html: confirmationHtml({}) }] });
  assert.equal(rowsOf(env).length, 0);
  assert.doesNotMatch(todayText(env), /Full Stack Engineer/);
});

test('the confirmation\'s "without an interview" line is not read as an interview invite', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', role: 'Data Engineer', source: 'LinkedIn', applied: T - 20, status: 'Applied' }],
    emails: [confirmation('i1', 'Backend Engineer', {})],
  });
  assert.deepEqual(rowsOf(env).map(r => r.status), ['Applied', 'Applied']);
});

test('Indeed job alerts and match emails are ignored even when they mention interviews', () => {
  const env = run({ rows: [], emails: [
    { id: 'a1', from: 'Indeed <donotreply@jobalert.indeed.com>', subject: 'Intern - Software Development at Acme Corp',
      body: 'Selected candidates will be invited to an interview and a coding test.' },
    { id: 'a2', from: 'Indeed <donotreply@match.indeed.com>', subject: 'Backend Developer @ Acme Corp',
      body: 'Interview within a week.' },
    { id: 'a3', from: 'Indeed <alert@indeed.com>', subject: 'Software Engineer at Acme Corp', body: 'Shortlisted candidates get an interview.' },
  ] });
  assert.equal(rowsOf(env).length, 0);
  assert.doesNotMatch(todayText(env), /Acme Corp/);
});

/* ---------- the duplicate rule (Q8) across sources ---------- */

test('the same job link as an existing row is a duplicate: no new row', () => {
  const env = run({
    rows: [{ company: 'Acme Corporation', role: 'Platform Engineer', source: 'Manual', link: JOB_URL, applied: T - 30, status: 'Applied' }],
    emails: [confirmation('i1', 'Backend Engineer', {})],
  });
  assert.equal(rowsOf(env).length, 1);
  assert.deepEqual(reviewsOf(env), ['']);
});

test('an Indeed confirmation after an untitled LinkedIn row for the same company flags that row', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', source: 'LinkedIn', applied: T - 1, status: 'Applied' }],
    emails: [confirmation('i1', 'Backend Engineer', {})],
  });
  assert.equal(rowsOf(env).length, 1);
  assert.deepEqual(reviewsOf(env), ['Needs Review']);
  assert.match(rowsOf(env)[0].notes,
    /Possible duplicate: Indeed confirmation "Indeed Application: Backend Engineer" on 15-Dec-26/);
  assert.match(todayText(env), /possible duplicate of row 2/);
});

test('a LinkedIn "sent to" email after an Indeed row for the same company flags the Indeed row', () => {
  const env = run({
    rows: [{ company: 'Acme Corp', role: 'Backend Engineer', source: 'Indeed', applied: T - 2, status: 'Applied' }],
    emails: [{ id: 'l1', from: LINKEDIN, subject: 'Your application was sent to Acme Corp' }],
  });
  assert.equal(rowsOf(env).length, 1);
  assert.deepEqual(reviewsOf(env), ['Needs Review']);
});

test('the same title at the same company within 3 days, from Indeed twice, is a duplicate', () => {
  const env = run({ rows: [], emails: [
    confirmation('i1', 'Backend Engineer', { next: null }, 1),
    confirmation('i2', 'Backend Engineer', { next: null }, 0),
  ] });
  assert.equal(rowsOf(env).length, 1);
  assert.deepEqual(reviewsOf(env), ['']);
});

test('two different titles at the same company are two applications', () => {
  const env = run({ rows: [], emails: [
    confirmation('i1', 'Backend Engineer', { next: null }),
    confirmation('i2', 'Frontend Engineer', { next: null }),
  ] });
  assert.deepEqual(rowsOf(env).map(r => r.role), ['Backend Engineer', 'Frontend Engineer']);
});
