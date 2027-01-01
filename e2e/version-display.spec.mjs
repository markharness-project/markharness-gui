import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BIN, tempDir } from '../test/helpers.mjs';
import { launch } from '../test/gui.mjs';
import { test, expect, cli, shot } from './helpers.mjs';

// 版だけを替えられる markharness。--version のほかは、本物に渡す。
function versionedMarkharness(initial) {
  const win = process.platform === 'win32';
  const file = join(tempDir(), win ? 'markharness.cmd' : 'markharness');
  const install = (version) => writeFileSync(file, win
    ? `@echo off\r\nif "%~1"=="--version" (echo markharness ${version}) else ("${BIN}" %*)\r\n`
    : `#!/bin/sh\nif [ "$1" = --version ]; then echo 'markharness ${version}'; else exec '${BIN}' "$@"; fi\n`, { mode: 0o755 });
  install(initial);
  return { install, remove: () => rmSync(file), env: { MARKHARNESS_BIN: file } };
}

async function guiVersion() {
  const g = launch(['--version']);
  expect(await g.exited).toBe(0);
  return g.out.stdout.trim();
}

test('shows-versions: 使っている GUI と markharness の版を、どの画面でも下端に出す', async ({ page, open }) => {
  const g = await open();
  const gui = await guiVersion(), markharness = cli(g.dir, '--version').stdout.trim();
  expect(gui).toMatch(/^markharness-gui \d+\.\d+\.\d+/);
  expect(markharness).toMatch(/^markharness \d+\.\d+\.\d+/);
  for (const hash of ['#/', '#/graph']) {
    await page.goto(`${g.base}/${hash}`);
    await expect(page.getByTestId('gui-version')).toHaveText(gui);
    await expect(page.getByTestId('markharness-version')).toHaveText(markharness);
    // 狭い窓では、ページ全体がスクロールする。
    await page.setViewportSize({ width: 800, height: 400 });
    for (const y of [0, 100_000]) {
      await page.evaluate((to) => scrollTo(0, to), y);
      await expect(page.getByTestId('gui-version')).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('markharness-version')).toBeInViewport({ ratio: 1 });
    }
    await page.setViewportSize({ width: 1400, height: 900 });
  }
  await shot(page, 'version-display');
});

test('shows-versions-on-failure: 対象プロジェクトを読めなくても、版を出す', async ({ page, open }) => {
  const markharness = versionedMarkharness('9.8.7');
  const g = await open((dir) => rmSync(join(dir, '.markharness', 'bindings'), { recursive: true }), '#/', markharness.env);
  const gui = await guiVersion();
  await expect(page.getByTestId('status-error')).toContainText('bindings');
  await expect(page.getByTestId('gui-version')).toHaveText(gui);
  await expect(page.getByTestId('markharness-version')).toHaveText('markharness 9.8.7');

  markharness.remove();
  await g.reload();
  await expect(page.getByTestId('markharness-version')).toHaveText('markharness 不明');
  await expect(page.getByTestId('status-error')).toContainText('markharness status --json が失敗しました');
  await expect(page.getByTestId('gui-version')).toHaveText(gui);
});

test('reload-updates-markharness-version: 入れ替えた markharness の版を、再読み込みで出す', async ({ page, open }) => {
  const markharness = versionedMarkharness('9.8.7');
  const g = await open(undefined, '#/', markharness.env);
  await expect(page.getByTestId('markharness-version')).toHaveText('markharness 9.8.7');
  markharness.install('9.9.0');
  await g.reload();
  await expect(page.getByTestId('markharness-version')).toHaveText('markharness 9.9.0');
});
