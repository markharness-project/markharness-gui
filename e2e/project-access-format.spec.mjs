import { fakeMarkharness } from '../test/helpers.mjs';
import { test, expect, git, statesOf } from './helpers.mjs';

const UNKNOWN = { format: { format_version: 999 } };
const MISSING = { format: {} };
const REAL = {};

test('rejects-unknown-format: 対応していない版の出力を拒否する', async ({ page, open }) => {
  const markharness = fakeMarkharness(UNKNOWN);
  const g = await open(undefined, '#/', markharness.env);
  await expect(page.getByTestId('status-error')).toHaveText('この markharness の出力の版（format_version: 999）に、GUI は対応していません。対応する版は 0 です。');
  await expect(page.locator('[data-card]')).toHaveCount(0);
  await expect(page.locator('#top')).toContainText('要求 0・機能 0・Scenario 0');

  markharness.set(REAL);
  await g.reload();
  await expect(page.getByTestId('status-error')).toHaveCount(0);
  await expect(g.card('report-21')).toBeVisible();
});

test('rejects-missing-format: 版の無い出力を拒否する', async ({ page, open }) => {
  await open(undefined, '#/', fakeMarkharness(MISSING).env);
  await expect(page.getByTestId('status-error')).toContainText('format_version: なし');
  await expect(page.getByTestId('status-error')).toContainText('markharness を v0.3.0 以降に上げてください。');
  await expect(page.locator('[data-card]')).toHaveCount(0);
  await expect(page.locator('#top')).toContainText('要求 0・機能 0・Scenario 0');
});

test('unknown-format-is-not-recorded: 対応していない版に替わったら記録しない', async ({ page, open }) => {
  const markharness = fakeMarkharness(REAL);
  const g = await open(undefined, '#/', markharness.env);
  await g.viewed('report-21').check();
  markharness.set(UNKNOWN);
  await g.run(1).click();
  await expect(page.getByTestId('status-error')).toContainText('format_version: 999');
  expect(git(g.dir, 'status', '--porcelain').trim()).toBe('');
  expect(statesOf(g.dir, 'report-21')).toContain('unreviewed');

  markharness.set(REAL);
  await g.reload();
  await expect(g.viewed('report-21')).toBeChecked();
});
