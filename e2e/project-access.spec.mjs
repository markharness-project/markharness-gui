import { appendFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from './helpers.mjs';

test('shows-structure-errors: 構造エラーのファイルと内容を出す', async ({ page, open }) => {
  await open((dir) => appendFileSync(join(dir, '.markharness', 'requirements', 'req-login.yml'), 'bogus: 1\n'));
  await expect(page.getByTestId('status-error')).toContainText('.markharness/requirements/req-login.yml');
  await expect(page.getByTestId('status-error')).toContainText('bogus');
});

test('shows-status-failure: status の失敗とその理由を出す', async ({ page, open }) => {
  await open((dir) => rmSync(join(dir, '.markharness', 'bindings'), { recursive: true }));
  await expect(page.getByTestId('status-error')).toContainText('markharness status --json が失敗しました（終了コード 2）');
  await expect(page.getByTestId('status-error')).toContainText('bindings');
});

test('reload-runs-once: 再読み込みは一度に1回だけ走る', async ({ page, open }) => {
  const g = await open();
  await g.diffsLoaded();
  // 続けて押し終わるまで、再読み込みを終わらせない。
  let finish;
  const pressed = new Promise((ok) => (finish = ok));
  await page.route('**/api/reload', async (r) => { await pressed; await r.continue(); });
  const reloads = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/reload')) reloads.push(r); });
  const button = page.getByRole('button', { name: '再読み込み' });
  await button.click();
  await expect(button).toBeDisabled();
  await button.click({ force: true });
  await button.click({ force: true });
  await expect(page.locator('main .loading')).toHaveCount(1);
  finish();
  await expect(page.locator('main[data-ready=true]')).toBeVisible();
  await expect(button).toBeEnabled();
  await expect(page.locator('main .loading')).toHaveCount(0);
  expect(reloads).toHaveLength(1);
});
