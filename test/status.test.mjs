import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fakeMarkharness } from './helpers.mjs';
import { serve, closeAll } from './server.mjs';

after(closeAll);

const R1 = '01AAAAAAAAAAAAAAAAAAAAAAR1', R2 = '01AAAAAAAAAAAAAAAAAAAAAAR2', F = '01AAAAAAAAAAAAAAAAAAAAAAAF', S = '01AAAAAAAAAAAAAAAAAAAAAAAS';
const GONE = '01AAAAAAAAAAAAAAAAAAAAGONE';
const requirement = { path: 'r.yml', status: 'accepted', origin: 'o', source: null, statement: '本文\n', unknowns: [] };
const status = {
  format_version: 0,
  requirements: [
    { ...requirement, uid: R1, id: 'req-a', unknowns: ['不明な点'], states: [{ state: 'accepted_with_unknowns' }] },
    { ...requirement, uid: R2, id: 'req-b', states: [] },
  ],
  features: [{
    uid: F, id: 'feat', path: 'f.yml', title: '機能', authored_by: 'ai', description: '説明\n', satisfies: [R1, R2, GONE], procedures: {},
    reviewed: null, current: { description: 'd', requirements: { [R1]: 'a', [R2]: 'b' }, authored_by: 'ai' },
    states: [
      { state: 'suspect', requirement: R1 }, { state: 'suspect', requirement: R2 },
      { state: 'dangling', requirement: GONE },
      { state: 'unguaranteed', reason: 'undeclared', scenario: S },
    ],
  }],
  scenarios: [{
    uid: S, id: 'scn', path: 's.yml', title: 'シナリオ', authored_by: 'ai', feature: F, steps: ['手順'], results: ['結果'], expanded_steps: [{ text: '手順', procedure: null }],
    reviewed: null, current: { case_revision: 'c', feature_uid: F, feature_description: 'd', authored_by: 'ai', binding: null }, binding: null,
    states: [
      { state: 'unreviewed', reason: 'verification', path: null, reviewed: 'undeclared', now: 'automated' },
      { state: 'unreviewed', reason: 'content', path: 'tests/a.js', reviewed: null, now: null },
      { state: 'binding_stale', path: 'tests/a.js', keyword: 'k', reason: 'keyword_not_found' },
    ],
  }],
};

// 作った出力を偽の markharness に返させ、GUI が付けた札を取る。
const marks = async () => (await serve(undefined, fakeMarkharness({ status }).env)).snap.marks;

test('同じ状態の原因は1つの札にまとめ、UID は表示 ID にして説明に並べる', async () => {
  const m = await marks();
  assert.deepEqual(m[F], [
    { name: 'suspect', detail: '要求 req-a の本文が、確認時と違う、要求 req-b の本文が、確認時と違う' },
    { name: 'dangling', detail: `要求 ${GONE}（存在しない） が rejected か、存在しない` },
    { name: 'unguaranteed', detail: 'Scenario scn に検証手段の宣言が無い' },
  ]);
  assert.deepEqual(m[S].map((x) => x.name), ['unreviewed', 'binding_stale']);
  assert.equal(m[S][0].detail, '検証手段の種別が、確認時の undeclared から automated に変わった、検証先 tests/a.js の内容が、確認時と違う');
  assert.equal(m[S][1].detail, 'tests/a.js#k: キーワードが見つからない');
});

test('札の無い要素も、空の札の配列を持つ', async () => {
  const m = await marks();
  assert.deepEqual(m[R2], []);
  assert.deepEqual(m[R1], [{ name: 'accepted_with_unknowns', detail: null }]);
});
