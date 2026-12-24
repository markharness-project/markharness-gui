import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, cli, git, apply, uidOf, editResult } from './helpers.mjs';

const commit = (dir, message) => { git(dir, 'add', '-A'); git(dir, 'commit', '--quiet', '-m', message); };

test('diff-statement-only: 要求の変更は本文だけを比べる', async ({ open }) => {
  const g = await open();
  const login = g.card('login');
  await expect(login.locator('tr.del td.code')).toHaveText('-利用者はログインできる。');
  await expect(login.locator('tr.ins td.code')).toHaveText('+利用者はパスワードでログインできる。');
  await expect(login.locator('tr.ins ins')).toHaveText('パスワードで');
  await expect(login.locator('[data-field]')).toHaveCount(1);
});

test('diff-new-element-is-all-added: 確認したことがない要素は全体を追加として出す', async ({ open }) => {
  const g = await open();
  const card = g.card('report-21');
  await expect(card.locator('[data-field="steps"] tr.ins')).toHaveCount(10);
  await expect(card.locator('[data-field="results"] tr.ins')).toHaveCount(4);
  await expect(card.locator('tr.del, tr.ctx')).toHaveCount(0);
});

test('diff-names-changed-fields: 原因の札が実際に違った項目の名前に替わる', async ({ page, open }) => {
  // status は、機能では「内容が変わった」、Scenario では「手順と期待結果が変わった」としか言わない。
  const g = await open((dir) => {
    apply(dir, { features: [{ uid: uidOf(dir, 'login'), description: '確認のあとで変えた説明' }] });
    editResult(dir, 'report', 'report-05', '確認のあとで変えた期待結果');
  });
  await expect(g.card('login').locator('[data-field="description"]')).toBeVisible();
  await expect(g.card('login').locator('[data-cause]')).toHaveText(['要求の本文', '機能の説明']);
  await expect(g.card('report-05').locator('[data-field="results"]')).toBeVisible();
  await expect(g.card('report-05').locator('[data-cause]')).toHaveText(['期待結果']);
  await expect(page.locator(`.rlist [data-jump="${g.uid('report-05')}"] [data-cause]`)).toHaveText(['期待結果']);
});

const reviewThenEdit = (dir, id, text) => { cli(dir, 'review', uidOf(dir, id)); editResult(dir, 'report', id, text); };
const NO_BASE = [
  ['diff-base-uncommitted: 確認の記録が未コミットなら理由と今の内容を出す', 'uncommitted', '確認の記録がまだコミットされていない', (dir) => reviewThenEdit(dir, 'report-22', '変えた期待結果')],
  ['diff-base-not-in-history: 確認したときの内容が履歴に無ければ理由と今の内容を出す', 'not_in_history', '履歴のどの版にも見つからない', (dir) => { reviewThenEdit(dir, 'report-22', '変えた期待結果'); commit(dir, 'review and edit'); }],
  ['diff-base-unreadable: 確認したときの版を読めなければ版とエラーと今の内容を出す', 'unreadable', /[0-9a-f]{7}: 構造エラー 1 件（.*req-login\.yml: .*bogus/, (dir) => {
    // 確認の記録と一緒に、今の markharness が拒む項目をコミットする。次のコミットで直し、内容も変える。
    cli(dir, 'review', uidOf(dir, 'report-22'));
    const req = join(dir, '.markharness', 'requirements', 'req-login.yml');
    const original = readFileSync(req, 'utf8');
    writeFileSync(req, `${original}bogus: 1\n`);
    commit(dir, 'review with an old field');
    writeFileSync(req, original);
    editResult(dir, 'report', 'report-22', '変えた期待結果');
    commit(dir, 'fix and edit');
  }],
];
for (const [title, base, why, prepare] of NO_BASE) {
  test(title, async ({ open }) => {
    const g = await open(prepare);
    const card = g.card('report-22');
    await expect(card.getByTestId('no-base')).toHaveAttribute('data-base', base);
    await expect(card.getByTestId('no-base')).toContainText(why);
    await expect(card.getByTestId('no-base')).toContainText('比べずに記録します');
    await expect(card.locator('[data-field="results"] pre')).toHaveText('変えた期待結果\n', { useInnerText: false });
    await g.viewed('report-22').check();
    await expect(g.run(1)).toBeEnabled();
  });
}
