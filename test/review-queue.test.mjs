import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeProject, cleanup, cli, apply, uidOf, bulkReviewTargets, uidsWith, diff, BIN } from './helpers.mjs';
import { buildSnapshot } from '../src/server/snapshot.mjs';

after(cleanup);

test('queue-matches-bulk-review: GUI の unreviewed / suspect の UID 集合が、CLI の一括 review の対象と一致する', async () => {
  const a = makeProject();
  const snap = await buildSnapshot({ project: a, bin: BIN });
  assert.ok(!snap.failure && !snap.errors.length, JSON.stringify(snap.failure ?? snap.errors));
  for (const [name, flag] of [['unreviewed', '--all-unreviewed'], ['suspect', '--all-suspect']]) {
    const gui = uidsWith(snap, name), want = bulkReviewTargets(flag);
    assert.ok(want.size > 0, `${name} のオラクルが空`);
    assert.deepEqual(diff(gui, want), { onlyGui: [], onlyOracle: [] }, `${name} の差`);
  }
});

function reviewAllThenEditOneOfEach(dir) {
  cli(dir, 'review', '--all-unreviewed', '--by', 'prep');
  cli(dir, 'review', '--all-suspect', '--by', 'prep');
  apply(dir, {
    requirements: [{ uid: uidOf(dir, 'req-report'), statement: '変更した本文\n' }],
    features: [
      { uid: uidOf(dir, 'login'), description: '追記した説明\n' },
      { uid: uidOf(dir, 'report'), scenarios: [{ uid: uidOf(dir, 'report-05'), results: ['追記した期待結果'] }] },
    ],
  });
}

test('queue-matches-bulk-review: 確認と変更が混ざった状態でも、UID 集合が CLI の一括 review の対象と一致する', async () => {
  const a = makeProject(reviewAllThenEditOneOfEach);
  const snap = await buildSnapshot({ project: a, bin: BIN });
  assert.ok(!snap.failure && !snap.errors.length, JSON.stringify(snap.failure ?? snap.errors));
  for (const [name, flag] of [['unreviewed', '--all-unreviewed'], ['suspect', '--all-suspect']]) {
    const gui = uidsWith(snap, name), want = bulkReviewTargets(flag, reviewAllThenEditOneOfEach);
    assert.ok(want.size > 0 && want.size < 20, `${name} のオラクルが想定外の大きさ: ${want.size}`);
    assert.deepEqual(diff(gui, want), { onlyGui: [], onlyOracle: [] }, `${name} の差`);
  }
});
