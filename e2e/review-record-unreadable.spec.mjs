import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from './helpers.mjs';

test('viewed-kept-when-unreadable: 対象プロジェクトを読めない間も印を保つ', async ({ page, open }) => {
  const g = await open();
  await g.viewed('report-21').check();
  const path = join(g.dir, '.markharness', 'requirements', 'req-login.yml');
  const original = readFileSync(path);
  writeFileSync(path, `${original}bogus: 1\n`);
  await g.reload();
  await expect(page.getByTestId('status-error')).toContainText('bogus');
  await expect(page.getByTestId('notice')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('確認待ちはありません');

  writeFileSync(path, original);
  await g.reload();
  await expect(page.getByTestId('status-error')).toHaveCount(0);
  await expect(g.viewed('report-21')).toBeChecked();
  await expect(g.viewed('report-22')).not.toBeChecked();
});
