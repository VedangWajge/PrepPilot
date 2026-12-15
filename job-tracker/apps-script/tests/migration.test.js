'use strict';
// #34 part 2: the status migration (C5). Dry run, approval by fingerprint, backup, column I only.
// All companies are made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, plain, dayOf } = require('./harness');

const T = dayOf(2026, 12, 15);
const REPORT = 'Migration report 15-Dec-26';

function sheetWithOldNames(extra) {
  return load(Object.assign({
    rows: [
      { company: 'Acme Corp', source: 'LinkedIn', applied: T - 5, status: 'Referral Asked', appId: 'a1', notes: 'keep' },
      { company: 'Globex', source: 'LinkedIn', applied: T - 5, status: 'Online Assessment', appId: 'a2' },
      { company: 'Initech', source: 'LinkedIn', applied: T - 5, status: 'Interview', appId: 'a3' },
      { company: 'Umbrella Labs', source: 'LinkedIn', applied: T - 5, status: 'Applied', appId: 'a4' },
      { company: 'Hooli', source: 'LinkedIn', applied: T - 5, status: 'Pending', appId: 'a5' },
      { company: 'Vandelay', source: 'LinkedIn', applied: T - 5, status: '', appId: '' },
    ],
  }, extra || {}));
}
function reportText(env) { return env.sheets[REPORT].data.map(r => r.join('|')).join('\n'); }
function snapshot(env) { return JSON.parse(JSON.stringify(env.sheet1.data)); }

test('planStatusMigration: renames the three old names, lists unknown values, skips the rest', () => {
  const env = load();
  const plan = plain(env.code.planStatusMigration([
    { row: 2, appId: 'a1', company: 'A', value: 'Referral Asked' },
    { row: 3, appId: 'a2', company: 'B', value: ' Online Assessment ' },
    { row: 4, appId: 'a3', company: 'C', value: 'Interview' },
    { row: 5, appId: 'a4', company: 'D', value: 'Interview Scheduled' },
    { row: 6, appId: 'a5', company: 'E', value: 'Pending' },
    { row: 7, appId: '', company: 'F', value: '' },
  ]));
  assert.deepEqual(plan.changes, [
    { row: 2, appId: 'a1', company: 'A', from: 'Referral Asked', to: 'Referral Requested' },
    { row: 3, appId: 'a2', company: 'B', from: 'Online Assessment', to: 'Assessment' },
    { row: 4, appId: 'a3', company: 'C', from: 'Interview', to: 'Interview Scheduled' },
  ]);
  assert.deepEqual(plan.unknown, [
    { row: 6, appId: 'a5', company: 'E', value: 'Pending' },
    { row: 7, appId: '', company: 'F', value: '' },
  ]);
});

test('the dry run writes nothing to Sheet1 and reports the plan and a fingerprint', () => {
  const env = sheetWithOldNames();
  const before = snapshot(env);
  const res = env.code.migrateStatusesDryRun();
  assert.deepEqual(snapshot(env), before);
  assert.deepEqual(env.sheet1.writes, []);
  assert.equal(env.copies.length, 0);
  assert.equal(res.changes, 3);
  assert.equal(res.unknown, 2);
  assert.match(res.fingerprint, /^[0-9a-f]{16}$/);
  const text = reportText(env);
  assert.match(text, new RegExp('Fingerprint\\|' + res.fingerprint));
  assert.match(text, /WILL BE RENAMED \(3\)/);
  assert.match(text, /2\|a1\|Acme Corp\|Referral Asked\|Referral Requested/);
  assert.match(text, /3\|a2\|Globex\|Online Assessment\|Assessment/);
  assert.match(text, /4\|a3\|Initech\|Interview\|Interview Scheduled/);
  assert.match(text, /UNKNOWN: left as they are, fix by hand \(2\)/);
  assert.match(text, /6\|a5\|Hooli\|Pending/);
  assert.match(text, /7\|\|Vandelay\|\(blank\)/);
});

test('the fingerprint is stable, and changes when column I changes', () => {
  const env = sheetWithOldNames();
  const a = env.code.migrateStatusesDryRun().fingerprint;
  assert.equal(env.code.migrateStatusesDryRun().fingerprint, a);
  env.sheet1.data[4][8] = 'Rejected'; // a hand edit in column I
  assert.notEqual(env.code.migrateStatusesDryRun().fingerprint, a);
});

test('apply without approval writes nothing', () => {
  const env = sheetWithOldNames();
  env.code.migrateStatusesDryRun();
  const before = snapshot(env);
  assert.throws(() => env.code.migrateStatusesApply(), /Not approved/);
  assert.deepEqual(snapshot(env), before);
  assert.equal(env.copies.length, 0);
});

test('apply with a stale fingerprint aborts and writes nothing to Sheet1', () => {
  const env = sheetWithOldNames();
  const fp = env.code.migrateStatusesDryRun().fingerprint;
  env.sheet1.data[4][8] = 'Interview'; // Umbrella Labs (data[0] is the header) edited by hand after the report
  const before = snapshot(env);
  env.props.MIGRATION_APPROVE = fp;
  assert.throws(() => env.code.migrateStatusesApply(), /no longer matches the approved fingerprint/);
  assert.deepEqual(snapshot(env), before);
  assert.equal(env.copies.length, 0);
  assert.match(reportText(env), /Aborted .*Column I changed since the report/);
});

test('apply when the Sheet is busy writes nothing', () => {
  const env = sheetWithOldNames({ lockBusy: true });
  const fp = env.code.migrateStatusesDryRun().fingerprint;
  const before = snapshot(env);
  assert.throws(() => env.code.migrateStatuses({ dryRun: false, approve: fp }), /busy/);
  assert.deepEqual(snapshot(env), before);
  assert.equal(env.copies.length, 0);
});

test('an approved apply backs up first, then writes column I only, and only the three renames', () => {
  const env = sheetWithOldNames();
  const before = snapshot(env);
  const fp = env.code.migrateStatusesDryRun().fingerprint;
  env.props.MIGRATION_APPROVE = fp;
  const res = env.code.migrateStatusesApply();

  // Backup: a full copy, taken before any write.
  assert.equal(env.copies.length, 1);
  assert.equal(env.copies[0].name, 'PrepPilot backup before status migration 15-Dec-26');
  assert.deepEqual(env.copies[0].sheet1, before);

  // Writes: column I, rows 2-4, the new names. Nothing else.
  assert.deepEqual(env.sheet1.writes, [
    { row: 2, col: 9, value: 'Referral Requested' },
    { row: 3, col: 9, value: 'Assessment' },
    { row: 4, col: 9, value: 'Interview Scheduled' },
  ]);
  const after = snapshot(env);
  before.forEach((line, r) => line.forEach((v, c) => {
    if (c !== 8) assert.deepEqual(after[r][c], v, 'row ' + (r + 1) + ' col ' + (c + 1));
  }));
  assert.equal(after[4][8], 'Applied');
  assert.equal(after[5][8], 'Pending'); // unknown: left as it is

  assert.deepEqual(plain(res), { ok: true, dryRun: false, renamed: 3, unknown: 2,
    backupUrl: 'https://docs.google.com/spreadsheets/d/COPY1' });
  assert.equal(env.props.MIGRATION_APPROVE, undefined); // one approval, one run
  assert.match(reportText(env), /Applied .*3 status cell\(s\) renamed in column I\. Unknown statuses left as they are: 2\./);
  assert.match(reportText(env), /Backup\|https:\/\/docs\.google\.com\/spreadsheets\/d\/COPY1/);
});

test('a second apply with the same approval aborts: column I has changed', () => {
  const env = sheetWithOldNames();
  const fp = env.code.migrateStatusesDryRun().fingerprint;
  env.code.migrateStatuses({ dryRun: false, approve: fp });
  const writes = env.sheet1.writes.length;
  assert.throws(() => env.code.migrateStatuses({ dryRun: false, approve: fp }), /no longer matches/);
  assert.equal(env.sheet1.writes.length, writes);
  assert.equal(env.copies.length, 1);
});

test('after the migration, a dry run finds nothing to rename and the daily run flags only unknown rows', () => {
  const env = sheetWithOldNames();
  env.code.migrateStatuses({ dryRun: false, approve: env.code.migrateStatusesDryRun().fingerprint });
  assert.equal(env.code.migrateStatusesDryRun().changes, 0);
  env.code.dailyRun();
  const today = env.sheets.Today.data.map(r => r.join('|')).join('\n');
  assert.match(today, /Hooli\|Status\|.*Unrecognised status 'Pending'/);
  assert.match(today, /Vandelay\|Status\|.*Unrecognised status ''/);
  assert.doesNotMatch(today, /Acme Corp\|Status/);
});

test('migrateStatuses with no options is a dry run', () => {
  const env = sheetWithOldNames();
  const res = env.code.migrateStatuses();
  assert.equal(res.dryRun, true);
  assert.deepEqual(env.sheet1.writes, []);
});
