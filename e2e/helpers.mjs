import { test as base, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeProject, cleanup, cli, git, apply, uidOf } from '../test/helpers.mjs';
import { startGui, stopGuis } from '../test/gui.mjs';

export { expect, cli, git, apply, uidOf };

// 見た目を目で確かめるためのスクリーンショット。git では管理しない。
const EVIDENCE = join(import.meta.dirname, '..', 'docs', 'evidence');
export const shot = (page, name) => { mkdirSync(EVIDENCE, { recursive: true }); return page.screenshot({ path: join(EVIDENCE, `${name}.png`) }); };

export const statesOf = (dir, id) => {
  const j = JSON.parse(cli(dir, 'status', '--json').stdout);
  return [...j.features, ...j.scenarios].find((x) => x.id === id).states.map((x) => x.state);
};

// open(prepare, hash, env) は、テスト用のプロジェクトを作り、GUI を起動して画面を開く。
export const test = base.extend({
  projects: [async ({}, use) => { await use(); await cleanup(); }, { scope: 'worker', auto: true }],
  open: async ({ page }, use) => {
    const start = (dir, port, env) => startGui(dir, { port, env });
    await use(async (prepare, hash = '#/', env) => {
      const dir = makeProject(prepare);
      const { base, stop } = await start(dir, 0, env);
      await page.goto(`${base}/${hash}`);
      await expect(page.locator('main[data-ready=true]')).toBeVisible();
      const uids = new Map();
      const uid = (id) => { if (!uids.has(id)) uids.set(id, uidOf(dir, id)); return uids.get(id); };
      const card = (id) => page.locator(`[data-card="${uid(id)}"]`);
      const viewed = (id) => page.locator(`[data-viewed="${uid(id)}"]`);
      return {
        dir, base, start, stop, uid, card, viewed,
        run: (n) => page.getByRole('button', { name: `Viewed の ${n} 件を確認する` }),
        reload: () => page.getByRole('button', { name: '再読み込み' }).click(),
        list: page.getByTestId('review-list').locator('[data-jump]'),
        cards: page.locator('.rcards'),
        diffsLoaded: () => expect(page.locator('.dbody .loading')).toHaveCount(0),
      };
    });
    await stopGuis();
  },
});

export const editResult = (dir, feature, id, text) =>
  apply(dir, { features: [{ uid: uidOf(dir, feature), scenarios: [{ uid: uidOf(dir, id), results: [text] }] }] });
