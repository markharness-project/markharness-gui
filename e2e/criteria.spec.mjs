import { test, expect } from '@playwright/test';
import { readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { cloneRepo, cleanup, cli, git, oracle, BIN } from '../test/helpers.mjs';
import { createApp } from '../src/server/http.mjs';

const EVIDENCE = join(import.meta.dirname, '..', 'docs', 'evidence');
const count = (dir, sub) => readdirSync(join(dir, '.markharness', sub)).filter((f) => f.endsWith('.yml')).length;

test('完了条件 1〜5 をブラウザで通す', async ({ page }) => {
  mkdirSync(EVIDENCE, { recursive: true });
  const dir = cloneRepo();
  const app = createApp({ project: dir, bin: BIN });
  const base = `http://127.0.0.1:${await app.listen(0)}`;
  try {
    // 1. 知識
    const features = readdirSync(join(dir, '.markharness', 'features'), { withFileTypes: true }).filter((e) => e.isDirectory());
    const scenarios = features.reduce((n, d) => n + readdirSync(join(dir, '.markharness', 'features', d.name)).filter((f) => f.endsWith('.yml') && f !== 'feature.yml').length, 0);
    const want = { requirement: count(dir, 'requirements'), feature: features.length, scenario: scenarios, binding: count(dir, 'bindings') };
    await page.goto(`${base}/#/`);
    await expect(page.locator('main[data-ready=true] [data-count=requirement]')).toBeVisible();
    for (const [k, n] of Object.entries(want)) await expect(page.locator(`[data-count=${k}]`)).toHaveText(String(n));
    const uids = (sel) => page.$$eval(sel, (els) => new Set(els.map((e) => e.dataset.uid)).size);
    expect([await uids('.req'), await uids('.ftr'), await uids('.scn'), await uids('.bnd')]).toEqual([want.requirement, want.feature, want.scenario, want.binding]);
    await page.locator('.req').first().locator('> summary').click();
    await page.locator('.req').first().locator('.ftr > summary').first().click();
    await page.screenshot({ path: join(EVIDENCE, '1-knowledge.png') });

    // 2. StrictDoc
    await page.goto(`${base}/#/strictdoc`);
    const l2 = page.locator('summary', { hasText: 'markharness High-Level Requirements (L2)' });
    await expect(l2).toBeVisible();
    await l2.click();
    await expect(page.locator('.doc[open] .card.linked').first()).toBeVisible();
    await page.screenshot({ path: join(EVIDENCE, '2-strictdoc.png') });

    // 3. グラフ
    await page.goto(`${base}/#/graph`);
    await page.locator('#focus').selectOption({ label: 'feature-review' });
    for (const k of ['requirement', 'feature', 'scenario', 'binding']) await expect(page.locator(`svg.graph a[data-kind=${k}]`).first()).toBeVisible();
    await page.screenshot({ path: join(EVIDENCE, '3-graph.png') });

    // 4. 確認待ち = CLI オラクル
    const oracleUnreviewed = oracle('--all-unreviewed'), oracleSuspect = oracle('--all-suspect');
    await page.goto(`${base}/#/attention`);
    await expect(page.getByTestId('count-unreviewed')).toHaveText(String(oracleUnreviewed.size));
    await expect(page.getByTestId('count-suspect')).toHaveText(String(oracleSuspect.size));
    await page.screenshot({ path: join(EVIDENCE, '4-attention.png') });

    // 5. 確認する
    const before = cli(dir, 'status').stdout;
    writeFileSync(join(EVIDENCE, 'status-before.txt'), before);
    const row = page.locator('[data-list=unreviewed] li').filter({ hasText: 'Scenario' }).first();
    const uid = await row.getAttribute('data-uid');
    await row.getByRole('button', { name: '確認する' }).click();
    await expect(page.locator(`[data-list=unreviewed] li[data-uid="${uid}"]`)).toHaveCount(0);
    await expect(page.getByTestId('count-unreviewed')).toHaveText(String(oracleUnreviewed.size - 1));
    await page.screenshot({ path: join(EVIDENCE, '5-after-review.png') });
    const after = cli(dir, 'status').stdout;
    writeFileSync(join(EVIDENCE, 'status-after.txt'), after);
    expect(before.split('\n').filter((l) => l.includes(uid)).every((l) => l.includes('unreviewed'))).toBe(true);
    expect(after.split('\n').filter((l) => l.includes(uid)).every((l) => !l.includes('unreviewed'))).toBe(true);
    const changed = git(dir, 'status', '--porcelain').trim().split('\n');
    expect(changed).toHaveLength(1);
    const diff = git(dir, 'diff');
    writeFileSync(join(EVIDENCE, 'git-diff.txt'), `${git(dir, 'status', '--porcelain')}\n${diff}`);
    const body = diff.split('\n').filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---)/.test(l));
    expect(body.every((l) => l.startsWith('+reviewed:') || l.startsWith('+  ')), body.join('\n')).toBe(true);
    expect(body[0]).toBe('+reviewed:');
  } finally {
    await app.close();
    cleanup();
  }
});
