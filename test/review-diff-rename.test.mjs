import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from './helpers.mjs';
import { serve, closeAll } from './server.mjs';

after(closeAll);

const at = (dir, ...path) => join(dir, '.markharness', 'features', ...path);
const replace = (file, from, to) => {
  const text = readFileSync(file, 'utf8');
  assert.ok(text.includes(from), `${file} に「${from}」が無い`);
  writeFileSync(file, text.replaceAll(from, to));
};
const commit = (dir, message) => { git(dir, 'add', '-A'); git(dir, 'commit', '--quiet', '-m', message); };
const renameScenario = (dir) => {
  renameSync(at(dir, 'report', 'report-05.yml'), at(dir, 'report', 'renamed.yml'));
  replace(at(dir, 'report', 'renamed.yml'), 'id: report-05', 'id: renamed');
};
const renameFeature = (dir) => {
  renameSync(at(dir, 'report'), at(dir, 'renamed'));
  replace(at(dir, 'renamed', 'feature.yml'), 'id: report', 'id: renamed');
};
const editResult = (dir, ...path) => replace(at(dir, ...path), 'レポート 05 の欄 1 が表示される', '欄 1 が消える');
const RESULT = ['-レポート 05 の欄 1 が表示される', '+欄 1 が消える'];

// prepare のあとの要素の差分を、画面と同じ経路で取り、項目ごとの変わった行にする。
// どの場合も、確認を記録したコミットは、メッセージが reviewed のコミットである。
async function changes(id, prepare) {
  const { dir, snap, call } = await serve(prepare);
  const el = [...snap.features, ...snap.scenarios].find((e) => e.id === id);
  const diff = await (await call(`/api/diff/${el.uid}`)).json();
  assert.equal(diff.base, 'found');
  const reviewed = git(dir, 'log', '--format=%H', '--grep=^reviewed$').slice(0, 7);
  for (const f of diff.fields) assert.equal(f.at, reviewed);
  return Object.fromEntries(diff.fields.map((f) => [f.key, f.hunks.flatMap((h) => h.lines.filter((l) => l.t !== ' ').map((l) => l.t + l.text))]));
}

test('diff-follows-rename: 改名と内容の変更を1つのコミットに入れても、確認したときの内容と比べる', async () => {
  assert.deepEqual(await changes('renamed', (d) => {
    renameScenario(d);
    editResult(d, 'report', 'renamed.yml');
    commit(d, 'rename and edit');
  }), { results: RESULT });
});

test('改名と同時に手順と期待結果をすべて書き換えても、確認したときの内容と比べる', async () => {
  const fields = await changes('renamed', (d) => {
    renameScenario(d);
    const file = at(d, 'report', 'renamed.yml');
    for (let i = 1; i <= 8; i++) replace(file, `条件 ${i} を選ぶ`, `まったく別の長い操作その ${i} をここで実行する`);
    for (let i = 1; i <= 4; i++) replace(file, `レポート 05 の欄 ${i} が表示される`, `元の文とは似ていない結果 ${i} になる`);
    commit(d, 'rename and rewrite');
  });
  assert.equal(fields.steps.length, 16);
  assert.equal(fields.results.length, 8);
});

test('diff-follows-uncommitted-rename: 改名と内容の変更をコミットしていなくても、確認したときの内容と比べる', async () => {
  assert.deepEqual(await changes('renamed', (d) => {
    renameScenario(d);
    editResult(d, 'report', 'renamed.yml');
  }), { results: RESULT });
});

test('内容の変更をコミットしたあとで改名しても、確認したときの内容と比べる', async () => {
  assert.deepEqual(await changes('renamed', (d) => {
    editResult(d, 'report', 'report-05.yml');
    commit(d, 'edit');
    renameScenario(d);
    commit(d, 'rename');
  }), { results: RESULT });
});

test('Feature の改名と一緒に変えた Scenario の内容と Feature の説明を、確認したときと比べる', async () => {
  const prepare = (d) => {
    renameFeature(d);
    editResult(d, 'renamed', 'report-05.yml');
    replace(at(d, 'renamed', 'feature.yml'), 'レポートの仕様', '変えた仕様');
    commit(d, 'rename and edit');
  };
  const description = ['-レポートの仕様', '+変えた仕様'];
  assert.deepEqual(await changes('report-05', prepare), { results: RESULT, feature_description: description });
  assert.deepEqual(await changes('renamed', prepare), { description });
});

test('Scenario を別の Feature に移しても、移す前の Feature と比べる', async () => {
  const fields = await changes('report-05', (d) => {
    replace(at(d, 'login', 'feature.yml'), 'procedures:', 'procedures:\n  prepare-data:\n  - データを用意する');
    renameSync(at(d, 'report', 'report-05.yml'), at(d, 'login', 'report-05.yml'));
    commit(d, 'move');
  });
  assert.deepEqual(fields.feature, ['-report', '+login']);
});
