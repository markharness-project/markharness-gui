import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cloneRepo, cleanup, oracle, uidsWith, diff, BIN } from './helpers.mjs';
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
