'use strict';
// Tests the Apps Script half of the feasibility kit against fake Google services.
// Run: node --test job-tracker/feasibility
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// The pieces of Code.js that FeasibilityTest.js relies on.
const FAKE_CODE = `
const CFG = { SHEET: 'Sheet1' };
const COL = { SAL: 15, APP_ID: 18 };
function staleDays() { return 45; }
function dailyRun() {}
`;

function load({ lockBusy = false, rows } = {}) {
  const data = rows || [['hdr'], ...[['a', 'Acme']].map(() => [])];
  const calls = { copies: 0, locked: 0, released: 0, slept: 0, triggers: [] };
  const props = {};
  const sheet = {
    getName: () => 'Sheet1',
    getLastRow: () => data.length,
    getRange: (r, c, n) => ({
      getValues: () => Array.from({ length: n || 1 }, (_, i) => [(data[r - 1 + i] || [])[c - 1] ?? '']),
      getValue: () => (data[r - 1] || [])[c - 1] ?? '',
      setValue: v => { (data[r - 1] = data[r - 1] || [])[c - 1] = v; },
    }),
  };
  const context = {
    console, Math, Number, String, JSON,
    SpreadsheetApp: {
      getActive: () => ({
        getSheetByName: n => (n === 'Sheet1' ? sheet : null),
        copy: () => { calls.copies++; return { getUrl: () => 'https://docs.google.com/spreadsheets/d/COPY' }; },
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => { if (lockBusy) return false; calls.locked++; return true; },
        releaseLock: () => { calls.released++; },
      }),
    },
    Utilities: { sleep: ms => { calls.slept += ms; } },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (k in props ? props[k] : null),
        setProperty: (k, v) => { props[k] = v; },
        deleteProperty: k => { delete props[k]; },
      }),
    },
    ScriptApp: {
      getProjectTriggers: () => calls.triggers.map(h => ({ getHandlerFunction: () => h })),
      newTrigger: h => ({ forSpreadsheet: () => ({ onEdit: () => ({ create: () => calls.triggers.push(h) }) }) }),
    },
  };
  vm.createContext(context);
  const src = fs.readFileSync(path.join(__dirname, 'FeasibilityTest.js'), 'utf8');
  // Apps Script loads files in a list, so the kit may come BEFORE Code.js.
  vm.runInContext(src + FAKE_CODE + ';globalThis.__api = { feasibilityPing, feasibilityRead, feasibilityWrite,' +
    ' feasibilityHoldLock, feasibilityProps, feasibilityInstallEditTrigger, feasibilityCopyProbe };', context);
  return { api: context.__api, data, calls, props };
}

// Row 2 holds App ID "app-1" in column R (18) and the test cell in column O (15).
function sheetWith(value) {
  const row = [];
  row[14] = value;
  row[17] = 'app-1';
  return [['hdr'], row];
}

test('the kit loads even when it comes before Code.js (no top-level use of COL)', () => {
  assert.doesNotThrow(() => load({ rows: sheetWith('') }));
});

test('ping reports the version and writes nothing, without taking the lock', () => {
  const { api, calls } = load({ rows: sheetWith('') });
  const r = api.feasibilityPing();
  assert.equal(r.ok, true);
  assert.equal(r.scriptVersion, 'feasibility-1');
  assert.equal(r.sheetName, 'Sheet1');
  assert.equal(r.staleDays, 45);
  assert.deepEqual([...r.functions], ['dailyRun']);
  assert.equal(calls.locked, 0);
});

test('a write with the right expected value changes the cell and releases the lock', () => {
  const { api, data, calls } = load({ rows: sheetWith('old') });
  assert.deepEqual({ ...api.feasibilityWrite('app-1', 'old', 'new') }, { ok: true, value: 'new' });
  assert.equal(data[1][14], 'new');
  assert.equal(calls.locked, 1);
  assert.equal(calls.released, 1);
});

test('a write with a stale expected value is a conflict and writes nothing', () => {
  const { api, data, calls } = load({ rows: sheetWith('live') });
  const r = api.feasibilityWrite('app-1', 'stale', 'new');
  assert.equal(r.ok, false);
  assert.equal(r.error, 'conflict');
  assert.equal(r.conflicts[0].actual, 'live');
  assert.equal(data[1][14], 'live');
  assert.equal(calls.released, 1); // the lock is released even on a conflict
});

test('when the lock is busy nothing is written and the answer is busy', () => {
  const { api, data, calls } = load({ rows: sheetWith('old'), lockBusy: true });
  assert.deepEqual({ ...api.feasibilityWrite('app-1', 'old', 'new') }, { ok: false, error: 'busy' });
  assert.equal(data[1][14], 'old');
  assert.equal(calls.released, 0); // it never had the lock
});

test('an unknown App ID is not_found and writes nothing', () => {
  const { api, data } = load({ rows: sheetWith('old') });
  assert.equal(api.feasibilityWrite('nope', 'old', 'new').error, 'not_found');
  assert.equal(api.feasibilityRead('nope').error, 'not_found');
  assert.equal(data[1][14], 'old');
});

test('read returns the current value of the test cell', () => {
  const { api } = load({ rows: sheetWith('12 LPA') });
  assert.equal(api.feasibilityRead('app-1').value, '12 LPA');
});

test('hold-lock sleeps for the (capped) time and releases the lock', () => {
  const { api, calls } = load({ rows: sheetWith('') });
  assert.equal(api.feasibilityHoldLock(500).heldSeconds, 60);
  assert.equal(calls.slept, 60000);
  assert.equal(calls.released, 1);
});

test('hold-lock reports busy instead of waiting when the lock is taken', () => {
  const { api, calls } = load({ rows: sheetWith(''), lockBusy: true });
  assert.equal(api.feasibilityHoldLock(10).error, 'busy');
  assert.equal(calls.slept, 0);
});

test('the Script Properties probe leaves nothing behind', () => {
  const { api, props } = load({ rows: sheetWith('') });
  assert.equal(api.feasibilityProps().ok, true);
  assert.deepEqual(props, {});
});

test('the edit trigger is installed once and never a daily trigger', () => {
  const { api, calls } = load({ rows: sheetWith('') });
  assert.equal(api.feasibilityInstallEditTrigger().alreadyInstalled, false);
  assert.equal(api.feasibilityInstallEditTrigger().alreadyInstalled, true);
  assert.deepEqual(calls.triggers, ['recordManualEdit']);
});

test('the copy probe makes exactly one copy', () => {
  const { api, calls } = load({ rows: sheetWith('') });
  assert.match(api.feasibilityCopyProbe().url, /spreadsheets/);
  assert.equal(calls.copies, 1);
});
