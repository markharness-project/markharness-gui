import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseStatus, parseMarks } from '../src/server/status.mjs';

const fixture = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const withMark = (r, name) => Object.entries(r.elements).filter(([, e]) => e.marks.some((m) => m.name === name));

test('clone: 174 unreviewed と 3 suspect を UID の重複なしで数える', () => {
  const r = parseStatus(fixture('status-clone.txt'));
  assert.equal(withMark(r, 'unreviewed').filter(([, e]) => e.kind === 'scenario').length, 174);
  assert.equal(withMark(r, 'suspect').length, 3);
  assert.deepEqual(r.summary, { listed: 76, requirements: 76, manual: 2, scenarios: 174 });
});

test('UID の無い機能行は表示IDから引く', () => {
  const r = parseStatus(fixture('status-marks.txt'), new Map([['feature-review', 'F'.repeat(26)]]));
  assert.ok(r.elements['F'.repeat(26)].marks.some((m) => m.name === 'unguaranteed'));
});

test('札の分割は、既知の札の名前が続く ", " だけ', () => {
  const marks = parseMarks('unreviewed, binding_stale (a.rs#fn f(: fingerprint differs; b.rs#fn g(: x, y), unguaranteed (no scenario)');
  assert.deepEqual(marks.map((m) => m.name), ['unreviewed', 'binding_stale', 'unguaranteed']);
  assert.equal(marks[1].detail, 'a.rs#fn f(: fingerprint differs; b.rs#fn g(: x, y');
});

test('marks fixture: dangling、unguaranteed、binding_stale を拾う', () => {
  const r = parseStatus(fixture('status-marks.txt'));
  for (const n of ['dangling', 'unguaranteed', 'binding_stale']) assert.ok(withMark(r, n).length > 0, n);
  const stale = withMark(r, 'binding_stale')[0][1].marks.find((m) => m.name === 'binding_stale');
  assert.match(stale.detail, /fingerprint differs/);
});

test('mutated fixture もパースできる', () => {
  const r = parseStatus(fixture('status-mutated.txt'));
  assert.ok(withMark(r, 'suspect').length > 0);
  assert.equal(r.summary.requirements, 76);
});
