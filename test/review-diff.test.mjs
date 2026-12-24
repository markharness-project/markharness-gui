import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeProject, cleanup, cli, git, apply, uidOf, BIN } from './helpers.mjs';
import { createHistory } from '../src/server/history.mjs';
import { buildSnapshot } from '../src/server/snapshot.mjs';

const histories = [];
after(async () => { for (const h of histories) await h.close(); cleanup(); });

async function diffsOf(dir, ids) {
  const snap = await buildSnapshot({ project: dir, bin: BIN });
  const h = createHistory({ project: dir, bin: BIN });
  histories.push(h);
  const out = {};
  for (const id of ids) {
    const el = [...snap.features, ...snap.scenarios].find((e) => e.id === id);
    out[id] = { el, diff: await h.diffOf(snap, el, snap.viewKeys[el.uid]) };
  }
  return out;
}
const changed = (hunks) => hunks.flatMap((h) => h.lines.filter((l) => l.t !== ' ').map((l) => l.t + l.text));
const full = (dir, rev) => git(dir, 'rev-parse', rev).trim();
// 確かめる側は GUI の仕組みを使わず、テスト用の複製に worktree を足して、その版で status --json を呼ぶ。
const statusAt = (dir, rev) => {
  const wt = `${dir}-at-${rev}`;
  git(dir, 'worktree', 'add', '--quiet', '--detach', wt, rev);
  try { return JSON.parse(cli(wt, 'status', '--json').stdout); } finally { git(dir, 'worktree', 'remove', '--force', wt); }
};
const reviewedCommit = (dir) => full(dir, 'HEAD~1');

test('要求の本文が変わった機能は、確認を記録したコミットの本文と今の本文の差分を出す', async () => {
  const dir = makeProject((d) => apply(d, { requirements: [{ uid: uidOf(d, 'req-login'), unknowns: ['本文ではない変更'] }] }));
  const { login } = await diffsOf(dir, ['login']);
  assert.equal(login.diff.base, 'found');
  assert.equal(login.diff.fields.length, 1);
  const [f] = login.diff.fields;
  assert.equal(f.key, `statement:${uidOf(dir, 'req-login')}`);
  assert.equal(f.at, reviewedCommit(dir).slice(0, 7));
  assert.deepEqual(changed(f.hunks), ['-利用者はログインできる。', '+利用者はパスワードでログインできる。']);
  const then = statusAt(dir, reviewedCommit(dir)).features.find((x) => x.uid === login.el.uid);
  assert.equal(then.current.requirements[uidOf(dir, 'req-login')], login.el.reviewed.requirements[uidOf(dir, 'req-login')]);
});

test('diff-new-element-is-all-added: 確認したことがない Scenario は、手順と期待結果の全体を追加として出す', async () => {
  const dir = makeProject();
  const { 'report-21': r } = await diffsOf(dir, ['report-21']);
  assert.equal(r.diff.base, 'new');
  assert.deepEqual(r.diff.fields.map((f) => f.key), ['steps', 'results']);
  for (const f of r.diff.fields) assert.ok(f.hunks.every((h) => h.lines.every((l) => l.t === '+')));
  assert.deepEqual(changed(r.diff.fields[1].hunks), r.el.results.map((x) => `+${x}`));
});

test('diff-uses-reviewed-version: 復元した版の fingerprint は reviewed と同じで、検証先の hunk は同じ2つの版の git diff と同じ', async () => {
  const dir = makeProject((d) => {
    // 確認のあとで検証先を変えてコミットし、さらに作業ツリーでも変える。基準は確認を記録したコミットのまま。
    const p = join(d, 'tests', 'report.test.js');
    writeFileSync(p, readFileSync(p, 'utf8').replace("test('report-03', () => {});", "test('report-03', () => { expect(1).toBe(1); });"));
    git(d, 'commit', '--quiet', '-am', 'edit test');
    writeFileSync(p, readFileSync(p, 'utf8').replace("test('report-07', () => {});", "test('report-07', () => {\n  // 作業ツリーだけの変更\n});"));
  });
  const { 'report-05': r } = await diffsOf(dir, ['report-05']);
  assert.equal(r.diff.base, 'found');
  const [f] = r.diff.fields;
  assert.equal(f.key, 'file:tests/report.test.js');
  const at = r.diff.fields[0].at;
  const then = statusAt(dir, at).scenarios.find((s) => s.uid === r.el.uid);
  assert.equal(then.current.binding.targets[0].fingerprint, r.el.reviewed.binding.targets[0].fingerprint);
  const gitHunks = git(dir, 'diff', '--no-color', '-U3', at, '--', 'tests/report.test.js').split('\n');
  const want = gitHunks.slice(gitHunks.findIndex((l) => l.startsWith('@@'))).filter((l) => l && !l.startsWith('\\'));
  const got = f.hunks.flatMap((h) => [h.header, ...h.lines.map((l) => l.t + l.text)]);
  assert.deepEqual(got, want);
});

test('確認の記録がコミットされないまま内容が変わったら、基準が無いと示し、今の内容だけを出す', async () => {
  const dir = makeProject((d) => {
    cli(d, 'review', uidOf(d, 'report-21'));
    apply(d, { features: [{ uid: uidOf(d, 'report'), scenarios: [{ uid: uidOf(d, 'report-21'), results: ['確認のあとで変えた期待結果'] }] }] });
  });
  const { 'report-21': r } = await diffsOf(dir, ['report-21']);
  assert.equal(r.diff.base, 'uncommitted');
  assert.ok(r.diff.fields.length > 0);
  for (const f of r.diff.fields) { assert.equal(f.hunks, null); assert.equal(typeof f.text, 'string'); }
  assert.match(r.diff.fields.find((f) => f.key === 'results').text, /確認のあとで変えた期待結果/);
});

test('diff-base-not-in-history: 確認したときの内容がどのコミットにも無ければ、履歴に見つからないと示す', async () => {
  const dir = makeProject((d) => {
    // review のあと、コミットの前に内容を変え、記録と変更を1つのコミットに入れる。
    cli(d, 'review', uidOf(d, 'report-22'));
    apply(d, { features: [{ uid: uidOf(d, 'report'), scenarios: [{ uid: uidOf(d, 'report-22'), results: ['一緒にコミットした変更'] }] }] });
    git(d, 'add', '-A');
    git(d, 'commit', '--quiet', '-m', 'review and edit');
  });
  const { 'report-22': r } = await diffsOf(dir, ['report-22']);
  assert.equal(r.diff.base, 'not_in_history');
  assert.ok(r.diff.fields.every((f) => f.hunks === null));
});

test('確認したときの内容がある版を今の markharness で読めなければ、読めない版と構造エラーを示す', async () => {
  const dir = makeProject((d) => {
    // 確認の記録と一緒に、今の markharness が拒む項目をコミットする。次のコミットで直し、内容も変える。
    cli(d, 'review', uidOf(d, 'report-23'));
    const req = join(d, '.markharness', 'requirements', 'req-login.yml');
    const original = readFileSync(req, 'utf8');
    writeFileSync(req, `${original}bogus: 1\n`);
    git(d, 'add', '-A');
    git(d, 'commit', '--quiet', '-m', 'review with an old field');
    writeFileSync(req, original);
    apply(d, { features: [{ uid: uidOf(d, 'report'), scenarios: [{ uid: uidOf(d, 'report-23'), results: ['あとで変えた期待結果'] }] }] });
    git(d, 'add', '-A');
    git(d, 'commit', '--quiet', '-m', 'fix and edit');
  });
  const { 'report-23': r } = await diffsOf(dir, ['report-23']);
  assert.equal(r.diff.base, 'unreadable');
  assert.deepEqual(r.diff.unreadable.map((u) => u.at), [full(dir, 'HEAD~1').slice(0, 7)]);
  assert.equal(r.diff.unreadable[0].path, '.markharness/requirements/req-login.yml');
  assert.match(r.diff.unreadable[0].message, /bogus/);
  assert.ok(r.diff.fields.every((f) => f.hunks === null));
});
