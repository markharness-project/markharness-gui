import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { apply, uidOf } from './helpers.mjs';
import { serve, closeAll, files, states, outcomes } from './server.mjs';

after(closeAll);

test('record-only-viewed: 印を付けた要素だけを記録し、status --json からはその要素だけが消え、変わるのはその要素のファイルだけである', async () => {
  const s = await serve();
  const picked = [s.item('login'), s.item('report-21')];
  const r = await s.review(picked);
  assert.equal(r.status, 200);
  assert.deepEqual(outcomes(r), Object.fromEntries(picked.map((p) => [p.uid, 'recorded'])));
  for (const id of ['login', 'report-21']) {
    assert.ok(!states(s.dir, id).some((x) => x === 'unreviewed' || x === 'suspect'), id);
    assert.ok(!(r.snapshot.marks[s.item(id).uid] ?? []).some((m) => m.name === 'unreviewed' || m.name === 'suspect'), id);
  }
  assert.ok(states(s.dir, 'report-22').includes('unreviewed'));
  const paths = ['login', 'report-21'].map((id) => [...s.snap.features, ...s.snap.scenarios].find((e) => e.id === id).path);
  assert.deepEqual(files(s.dir), paths.sort());
});

test('changed-after-viewed-is-not-recorded: 見たあとで変わった要素は記録せず status --json に残り、無関係な変更があっても残りは記録する', async () => {
  const s = await serve();
  const [a, b] = [s.item('report-22'), s.item('report-23')];
  apply(s.dir, { features: [{ uid: uidOf(s.dir, 'report'), scenarios: [{ uid: a.uid, results: ['見たあとで足した期待結果'] }] }] });
  writeFileSync(join(s.dir, 'README.md'), '無関係なファイル\n');
  const r = await s.review([a, b]);
  assert.deepEqual(outcomes(r), { [a.uid]: 'changed', [b.uid]: 'recorded' });
  assert.ok(states(s.dir, 'report-22').includes('unreviewed'));
  assert.ok(!states(s.dir, 'report-23').includes('unreviewed'));
});

test('failed-review-keeps-the-rest: 確認待ちでない要素は gone、1件の失敗は1件ずつ呼び直して、失敗した要素だけを残す', async () => {
  const s = await serve((dir) => {
    // report-30 の検証先のキーワードを消す。review は report-30 だけ失敗する。
    const p = join(dir, 'tests', 'report.test.js');
    writeFileSync(p, readFileSync(p, 'utf8').replace("test('report-30'", "test('renamed-30'"));
  });
  const [ok, broken, done] = [s.item('report-24'), s.item('report-30'), s.item('login-ok')];
  const r = await s.review([ok, broken, done]);
  assert.deepEqual(outcomes(r), { [ok.uid]: 'recorded', [broken.uid]: 'failed', [done.uid]: 'gone' });
  assert.match(r.results.find((x) => x.uid === broken.uid).message, /keyword/);
  assert.ok(!states(s.dir, 'report-24').includes('unreviewed'));
  assert.ok(states(s.dir, 'report-30').includes('unreviewed'));
});

test('recording-blocks-input: 記録を流している間の snapshot は、流している件数を返す', async () => {
  const s = await serve();
  const pending = s.review([s.item('report-25'), s.item('report-26')]);
  let seen = 0;
  for (let i = 0; i < 200 && !seen; i++) seen = (await (await s.call('/api/snapshot')).json()).recording;
  const r = await pending;
  assert.equal(seen, 2);
  assert.equal(r.status, 200);
  assert.equal((await (await s.call('/api/snapshot')).json()).recording, 0);
});
