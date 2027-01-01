import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeMarkharness } from './helpers.mjs';
import { serve, closeAll } from './server.mjs';
import { ja } from '../public/ja.js';
import { en } from '../public/en.js';
import { markDetail } from '../public/marks.js';

after(closeAll);

const R1 = '01AAAAAAAAAAAAAAAAAAAAAAR1', R2 = '01AAAAAAAAAAAAAAAAAAAAAAR2', F = '01AAAAAAAAAAAAAAAAAAAAAAAF', S = '01AAAAAAAAAAAAAAAAAAAAAAAS';
const GONE = '01AAAAAAAAAAAAAAAAAAAAGONE';
const requirement = { path: 'r.yml', title: '要求', status: 'accepted', origin: 'o', source: null, statement: '本文\n', unknowns: [] };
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

// 作った出力を偽の markharness に返させ、GUI が付けた札と、画面に出す説明を取る。
const marks = async (labels) => {
  const { snap } = await serve(undefined, fakeMarkharness({ status }).env);
  const ids = new Map([...snap.requirements, ...snap.features, ...snap.scenarios].map((e) => [e.uid, e.id]));
  return (uid) => snap.marks[uid].map((m) => [m.name, markDetail(m, ids, labels)]);
};

test('同じ状態の原因は1つの札にまとめ、UID は表示 ID にして説明に並べる', async () => {
  const of = await marks(ja);
  assert.deepEqual(of(F), [
    ['suspect', '要求 req-a の本文が、確認時と違う、要求 req-b の本文が、確認時と違う'],
    ['dangling', `要求 ${GONE}（存在しない） が rejected か、存在しない`],
    ['unguaranteed', 'Scenario scn に検証手段の宣言が無い'],
  ]);
  assert.deepEqual(of(S), [
    ['unreviewed', '検証手段の種別が、確認時の undeclared から automated に変わった、検証先 tests/a.js の内容が、確認時と違う'],
    ['binding_stale', 'tests/a.js#k: キーワードが見つからない'],
  ]);
});

test('札の無い要素も、空の札の配列を持つ', async () => {
  const of = await marks(en);
  assert.deepEqual(of(R2), []);
  assert.deepEqual(of(R1), [['accepted_with_unknowns', '']]);
});

test('日本語と英語の文言は、同じ鍵を持ち、英語の文言に日本語の字が無い', () => {
  const shape = (v) => (v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])])) : typeof v);
  assert.deepEqual(shape(en), shape(ja));
  const source = readFileSync(new URL('../public/en.js', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(source, /[\u3000-\u30ff\u4e00-\u9fff\uff00-\uffef]/);
});
