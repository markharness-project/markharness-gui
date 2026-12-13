import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cloneRepo, cleanup, cli, oracle, uidsWith, diff, BIN } from './helpers.mjs';
import { buildSnapshot } from '../src/server/snapshot.mjs';

after(cleanup);

test('完了条件4: GUI の unreviewed / suspect の UID 集合が、CLI の一括 review の対象と一致する', async () => {
  const a = cloneRepo();
  const snap = await buildSnapshot({ project: a, bin: BIN });
  assert.ok(!snap.status.error, snap.status.error);
  for (const [name, flag] of [['unreviewed', '--all-unreviewed'], ['suspect', '--all-suspect']]) {
    const gui = uidsWith(snap, name), want = oracle(flag);
    assert.ok(want.size > 0, `${name} のオラクルが空`);
    assert.deepEqual(diff(gui, want), { onlyGui: [], onlyOracle: [] }, `${name} の差`);
  }
});

// 確認済みにしてから、機能の description、Scenario の results、要求の STATEMENT を変える。
// unreviewed と suspect が少数ずつ混ざる状態で、clone したままでは出ない判定を試す。
function mixedState(dir) {
  cli(dir, 'review', '--all-unreviewed', '--by', 'prep');
  cli(dir, 'review', '--all-suspect', '--by', 'prep');
  const edit = (rel, fn) => writeFileSync(join(dir, rel), fn(readFileSync(join(dir, rel), 'utf8')));
  edit('.markharness/features/status-listing/feature.yml', (s) => s.replace('description: |\n', 'description: |\n  追記した行。\n'));
  edit('.markharness/features/uid-and-display-id/satisfies-accepts-uid.yml', (s) => s.replace('results:\n', 'results:\n- 追記した期待結果\n'));
  edit('docs/strictdoc/markharness_21_l2_high_level_requirements.sdoc', (s) => {
    const i = s.indexOf('STATEMENT: >>>\n', s.indexOf('MID: e14c27ae919f418c8eb63381d9b01a55')) + 'STATEMENT: >>>\n'.length;
    return s.slice(0, i) + '変更した ' + s.slice(i);
  });
}

test('完了条件4: 確認と変更が混ざった状態でも、UID 集合が CLI の一括 review の対象と一致する', async () => {
  const a = cloneRepo(mixedState);
  const snap = await buildSnapshot({ project: a, bin: BIN });
  assert.ok(!snap.status.error, snap.status.error);
  for (const [name, flag] of [['unreviewed', '--all-unreviewed'], ['suspect', '--all-suspect']]) {
    const gui = uidsWith(snap, name), want = oracle(flag, mixedState);
    assert.ok(want.size > 0 && want.size < 20, `${name} のオラクルが想定外の大きさ: ${want.size}`);
    assert.deepEqual(diff(gui, want), { onlyGui: [], onlyOracle: [] }, `${name} の差`);
  }
});
