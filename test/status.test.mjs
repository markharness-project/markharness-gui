import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marksOf } from '../src/server/status.mjs';

const R1 = '01AAAAAAAAAAAAAAAAAAAAAAR1', R2 = '01AAAAAAAAAAAAAAAAAAAAAAR2', F = '01AAAAAAAAAAAAAAAAAAAAAAAF', S = '01AAAAAAAAAAAAAAAAAAAAAAAS';
const GONE = '01AAAAAAAAAAAAAAAAAAAAGONE';
const json = {
  requirements: [
    { uid: R1, id: 'req-a', states: [{ state: 'accepted_with_unknowns' }] },
    { uid: R2, id: 'req-b', states: [] },
  ],
  features: [{
    uid: F, id: 'feat', states: [
      { state: 'suspect', requirement: R1 }, { state: 'suspect', requirement: R2 },
      { state: 'dangling', requirement: GONE },
      { state: 'unguaranteed', reason: 'undeclared', scenario: S },
    ],
  }],
  scenarios: [{
    uid: S, id: 'scn', states: [
      { state: 'unreviewed', reason: 'verification', path: null, reviewed: 'undeclared', now: 'automated' },
      { state: 'unreviewed', reason: 'content', path: 'tests/a.js', reviewed: null, now: null },
      { state: 'binding_stale', path: 'tests/a.js', keyword: 'k', reason: 'keyword_not_found' },
    ],
  }],
};

test('同じ状態の原因は1つの札にまとめ、UID は表示 ID にして説明に並べる', () => {
  const m = marksOf(json);
  assert.deepEqual(m[F], [
    { name: 'suspect', detail: '要求 req-a の本文が、確認時と違う、要求 req-b の本文が、確認時と違う' },
    { name: 'dangling', detail: `要求 ${GONE}（存在しない） が rejected か、存在しない` },
    { name: 'unguaranteed', detail: 'Scenario scn に検証手段の宣言が無い' },
  ]);
  assert.deepEqual(m[S].map((x) => x.name), ['unreviewed', 'binding_stale']);
  assert.equal(m[S][0].detail, '検証手段の種別が、確認時の undeclared から automated に変わった、検証先 tests/a.js の内容が、確認時と違う');
  assert.equal(m[S][1].detail, 'tests/a.js#k: キーワードが見つからない');
});

test('札の無い要素も、空の札の配列を持つ', () => {
  const m = marksOf(json);
  assert.deepEqual(m[R2], []);
  assert.deepEqual(m[R1], [{ name: 'accepted_with_unknowns', detail: null }]);
});
