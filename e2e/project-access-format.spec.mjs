import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect, git, statesOf } from './helpers.mjs';

const shim = pathToFileURL(join(import.meta.dirname, '..', 'test', 'format-shim.mjs')).href;
const setFormat = (value) => { process.env.MHGUI_TEST_FORMAT = value; };
const useRealFormat = () => { delete process.env.MHGUI_TEST_FORMAT; };
const node = process.execPath;

test.beforeEach(() => { process.env.NODE_OPTIONS = `--import=${shim}`; });
test.afterEach(() => { delete process.env.NODE_OPTIONS; useRealFormat(); });

test('rejects-unknown-format: 対応していない版の出力を拒否する', async ({ page, open }) => {
  setFormat('999');
  const g = await open(undefined, '#/', node);
  await expect(page.getByTestId('status-error')).toHaveText('この markharness の出力の版（format_version: 999）に、GUI は対応していません。対応する版は 0 です。');
  await expect(page.locator('[data-card]')).toHaveCount(0);
  await expect(page.locator('#top')).toContainText('要求 0・機能 0・Scenario 0');

  useRealFormat();
  await g.reload();
  await expect(page.getByTestId('status-error')).toHaveCount(0);
  await expect(g.card('report-21')).toBeVisible();
});

test('rejects-missing-format: 版の無い出力を拒否する', async ({ page, open }) => {
  setFormat('');
  await open(undefined, '#/', node);
  await expect(page.getByTestId('status-error')).toContainText('format_version: なし');
  await expect(page.getByTestId('status-error')).toContainText('markharness を v0.2.1 以降に上げてください。');
  await expect(page.locator('[data-card]')).toHaveCount(0);
  await expect(page.locator('#top')).toContainText('要求 0・機能 0・Scenario 0');
});

test('unknown-format-is-not-recorded: 対応していない版に替わったら記録しない', async ({ page, open }) => {
  const g = await open(undefined, '#/', node);
  await g.viewed('report-21').check();
  setFormat('999');
  await g.run(1).click();
  await expect(page.getByTestId('status-error')).toContainText('format_version: 999');
  expect(git(g.dir, 'status', '--porcelain').trim()).toBe('');
  expect(statesOf(g.dir, 'report-21')).toContain('unreviewed');

  useRealFormat();
  await g.reload();
  await expect(g.viewed('report-21')).toBeChecked();
});
