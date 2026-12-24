import { bulkReviewTargets } from '../test/helpers.mjs';
import { test, expect, editResult, shot } from './helpers.mjs';

test('queue-matches-bulk-review: 確認待ちが CLI の一括 review の対象と一致する', async ({ page, open }) => {
  const g = await open();
  await expect(page.locator('main h1')).toHaveText('確認待ち');
  await expect(page.locator('#nav a')).toHaveText(['確認待ち', '関係グラフ']);
  await expect(page.locator('#nav a.on')).toHaveText('確認待ち');
  await expect(page.locator('#top .notes')).toContainText('要求 3・機能 2・Scenario 43・Binding 41');
  const targets = new Set([...bulkReviewTargets('--all-unreviewed'), ...bulkReviewTargets('--all-suspect')]);
  await expect(g.list).toHaveCount(targets.size);
  expect(new Set(await g.list.evaluateAll((xs) => xs.map((x) => x.dataset.jump)))).toEqual(targets);
  await expect(page.getByTestId('viewed-count')).toHaveText(`Viewed 0 / ${targets.size} 件`);
  await g.diffsLoaded();
  await shot(page, 'queue');
});

test('queue-groups-by-feature: 確認待ちを Feature ごとにまとめる', async ({ page, open }) => {
  const g = await open();
  const rows = page.locator('.rlist .trow');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('[data-jump]')).toContainText('機能 login');
  await expect(rows.nth(0).getByTestId('group-count')).toHaveText('0 / 1');
  await expect(rows.nth(1).locator('.thead')).toHaveText('機能 report');
  await expect(rows.nth(1).locator('[data-jump]')).toHaveCount(0);
  await expect(rows.nth(1).getByTestId('group-count')).toHaveText('0 / 20');
  await expect(page.locator(`[data-group="${g.uid('report')}"] .tchildren [data-jump]`)).toHaveCount(20);
  await g.viewed('report-21').check();
  await expect(rows.nth(1).getByTestId('group-count')).toHaveText('1 / 20');
});

test('queue-orders-by-cause: 確認待ちを原因の種類の順に並べる', async ({ page, open }) => {
  const g = await open((dir) => editResult(dir, 'report', 'report-05', '確認のあとで変えた期待結果'));
  await expect(page.locator('.rlist .trow .lid, .rlist .trow .thead')).toHaveText(['機能 login', '機能 report']);
  const kids = page.locator(`[data-group="${g.uid('report')}"] .tchildren .lid`);
  await expect(kids).toHaveCount(21);
  expect((await kids.allTextContents()).slice(0, 3)).toEqual(['report-05', 'report-21', 'report-22']);
});

test('queue-filter-shows-collapsed: 絞り込みに当たった要素は畳んだ Feature の中でも見える', async ({ page, open }) => {
  const g = await open();
  const report = page.locator(`[data-group="${g.uid('report')}"]`);
  const kids = report.locator('.tchildren [data-jump]');
  await report.locator('[data-toggle]').click();
  await expect(kids.first()).toBeHidden();
  await page.reload();
  await expect(g.card('login')).toBeVisible();
  await expect(kids.first()).toBeHidden();
  await page.getByRole('searchbox').fill('report-3');
  await expect(kids.locator('visible=true')).toHaveCount(10);
  await expect(report.locator('.thead')).toBeVisible();
  await expect(g.card('login')).toBeHidden();
  await expect(page.locator(`[data-group="${g.uid('login')}"]`)).toBeHidden();
  await page.getByRole('searchbox').fill('');
  await expect(kids.first()).toBeHidden();
  await report.locator('[data-toggle]').click();
  await expect(kids.first()).toBeVisible();
});
