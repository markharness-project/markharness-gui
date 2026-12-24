import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, cli, git, apply, uidOf, editResult, statesOf } from './helpers.mjs';

const breakKeyword = (dir) => {
  const p = join(dir, 'tests', 'report.test.js');
  writeFileSync(p, readFileSync(p, 'utf8').replace("test('report-30'", "test('renamed-30'"));
};

test('viewed-does-not-record: 印を付けても記録しない', async ({ page, open }) => {
  const g = await open();
  await expect(g.run(0)).toBeDisabled();
  // 0 件は押せないだけで、待っているわけではない。読み込み中のカーソルにしない。
  expect(await g.run(0).evaluate((b) => getComputedStyle(b).cursor)).toBe('not-allowed');
  await g.viewed('report-21').check();
  await expect(g.card('report-21')).not.toHaveAttribute('open');
  await expect(page.getByTestId('viewed-count')).toHaveText('Viewed 1 / 21 件');
  expect(git(g.dir, 'status', '--porcelain').trim()).toBe('');
  expect(statesOf(g.dir, 'report-21')).toContain('unreviewed');
});

test('record-only-viewed: 印を付けた要素だけを記録する', async ({ page, open }) => {
  const g = await open();
  for (const id of ['report-21', 'report-22']) await g.viewed(id).check();
  await g.run(2).click();
  await expect(page.getByTestId('notice')).toHaveText('2 件を記録しました。');
  await expect(g.card('report-21')).toHaveCount(0);
  await expect(page.getByTestId('viewed-count')).toHaveText('Viewed 0 / 19 件');
  for (const id of ['report-21', 'report-22']) expect(statesOf(g.dir, id)).not.toContain('unreviewed');
  expect(statesOf(g.dir, 'report-23')).toContain('unreviewed');
  expect(git(g.dir, 'status', '--porcelain').trim().split('\n')).toHaveLength(2);
});

test('viewed-cleared-on-change: 内容が変わると再読み込みで印が外れる', async ({ open }) => {
  const g = await open();
  await g.viewed('report-23').check();
  editResult(g.dir, 'report', 'report-23', '見たあとで変えた期待結果');
  await g.reload();
  await expect(g.card('report-23').getByTestId('changed')).toHaveText('見たあとで変わった');
  await expect(g.viewed('report-23')).not.toBeChecked();
  await expect(g.card('report-23').locator('tr.ins').last()).toContainText('見たあとで変えた期待結果');
  await g.viewed('report-23').check();
  await expect(g.card('report-23').getByTestId('changed')).toHaveCount(0);
});

test('changed-after-viewed-is-not-recorded: 記録の直前に変わっていた要素だけを記録しない', async ({ page, open }) => {
  const g = await open();
  await g.viewed('report-24').check();
  await g.viewed('report-25').check();
  editResult(g.dir, 'report', 'report-24', '印のあとで変えた期待結果');
  writeFileSync(join(g.dir, 'README.md'), '無関係なファイル\n');
  await g.run(2).click();
  await expect(page.getByTestId('notice')).toHaveText('1 件を記録しました。記録しなかった要素: 見たあとで変わったので記録しなかった 1 件。');
  await expect(g.card('report-24').getByTestId('changed')).toBeVisible();
  await expect(g.card('report-25')).toHaveCount(0);
  expect(statesOf(g.dir, 'report-24')).toContain('unreviewed');
  expect(statesOf(g.dir, 'report-25')).not.toContain('unreviewed');
});

test('viewed-cleared-when-not-waiting: 確認待ちでなくなった要素の印を外す', async ({ page, open }) => {
  const g = await open();
  await g.viewed('report-26').check();
  cli(g.dir, 'review', g.uid('report-26'));
  await g.reload();
  await expect(page.getByTestId('notice')).toHaveText('確認待ちでなくなった 1 件の印を外しました。');
  await expect(page.getByTestId('viewed-count')).toHaveText('Viewed 0 / 20 件');
});

test('failed-review-keeps-the-rest: 1件が失敗しても残りを記録する', async ({ page, open }) => {
  const g = await open(breakKeyword);
  await g.viewed('report-24').check();
  // 画面は、必ず失敗する要素に印を付けさせない。照合のあとで失敗する場合を作るため、送る要素に足す。
  const { viewKeys } = await (await page.request.get(`${g.base}/api/snapshot`)).json();
  await page.route('**/api/review', (route) => {
    const { items } = route.request().postDataJSON();
    return route.continue({ postData: JSON.stringify({ items: [...items, { uid: g.uid('report-30'), key: viewKeys[g.uid('report-30')] }] }) });
  });
  await g.run(1).click();
  await expect(page.getByTestId('notice')).toHaveText('1 件を記録しました。記録しなかった要素: 記録に失敗した 1 件。');
  await expect(g.card('report-24')).toHaveCount(0);
  await expect(g.card('report-30').getByTestId('review-failed')).toContainText('keyword');
  expect(statesOf(g.dir, 'report-24')).not.toContain('unreviewed');
  expect(statesOf(g.dir, 'report-30')).toContain('unreviewed');
});

test('unrecordable-has-no-viewed: 必ず失敗する要素には印の代わりに理由を出す', async ({ open }) => {
  const g = await open((dir) => { breakKeyword(dir); apply(dir, { features: [{ uid: uidOf(dir, 'login'), description: '変えた説明' }], remove: [uidOf(dir, 'req-login')] }); });
  await expect(g.card('report-30')).toContainText('検証先のファイルかキーワードが見つからないため、記録できません。');
  await expect(g.viewed('report-30')).toHaveCount(0);
  await expect(g.card('login')).toContainText('満たす要求が存在しないため、記録できません。');
  await expect(g.viewed('login')).toHaveCount(0);
  await expect(g.viewed('report-21')).toHaveCount(1);
});

test('viewed-survives-restart: ページとサーバーを開き直しても印が残る', async ({ page, open }) => {
  const g = await open();
  await g.viewed('report-21').check();
  const port = Number(new URL(g.base).port);
  await g.stop();
  await g.start(g.dir, port);
  await page.reload();
  await expect(g.viewed('report-21')).toBeChecked();
  await expect(g.viewed('report-22')).not.toBeChecked();
});

test('recording-blocks-input: 記録中は印もボタンも操作できない', async ({ page, open }) => {
  const g = await open();
  await g.viewed('report-27').check();
  let first = true;
  await page.route('**/api/snapshot', async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({ response: res, json: first ? { ...body, recording: 2 } : body });
    first = false;
  });
  await page.reload();
  await expect(page.getByRole('button', { name: '記録中です' })).toBeDisabled();
  expect(await page.getByRole('button', { name: '記録中です' }).evaluate((b) => getComputedStyle(b).cursor)).toBe('progress');
  await expect(g.viewed('report-27')).toBeDisabled();
  await expect(g.run(1)).toBeEnabled();
  await expect(g.viewed('report-27')).toBeChecked();
});

test('card-folds-only-by-arrow: カードは矢印だけで開閉し、Viewed の文字を押しても開閉しない', async ({ open }) => {
  const g = await open();
  const card = g.card('report-21');
  await card.locator('summary .kind').click();
  await expect(card).toHaveAttribute('open');
  await card.locator('[data-fold]').click();
  await expect(card).not.toHaveAttribute('open');
  for (const on of [true, false]) {
    await card.locator('label.viewed').click({ position: { x: 40, y: 8 } });
    await expect(g.viewed('report-21')).toBeChecked({ checked: on });
    await expect(card).not.toHaveAttribute('open');
  }
});
