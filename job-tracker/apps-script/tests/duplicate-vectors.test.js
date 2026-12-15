'use strict';
// The duplicate rule against the cases shared with the backend (fixtures/duplicate-rule.json).
// The backend's tests read the same file, so the two implementations cannot drift apart.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./harness');

const vectors = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'duplicate-rule.json'), 'utf8'));
const code = load().code;
const day = iso => (iso === null ? null : Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000));
const asRow = r => ({ company: r.company, role: r.role, link: r.link, applied: day(r.applied) });

test('norm matches the shared cases', () => {
  vectors.norm.forEach(([input, expected]) => assert.equal(code.norm(input), expected, JSON.stringify(input)));
});

test('normUrl matches the shared cases', () => {
  vectors.norm_url.forEach(([input, expected]) => assert.equal(code.normUrl(input), expected, JSON.stringify(input)));
});

vectors.duplicate_check.forEach(v => {
  test('duplicateCheck: ' + v.name, () => {
    const rows = v.rows.map(asRow);
    const got = code.duplicateCheck(rows, asRow(v.candidate));
    assert.equal(got.kind, v.expect.kind);
    assert.equal(got.row === null ? null : rows.indexOf(got.row), v.expect.row);
  });
});
