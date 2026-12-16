import { test, expect } from '@playwright/test';
import { readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { cloneRepo, cleanup, cli, git, bulkReviewTargets, BIN } from '../test/helpers.mjs';
import { createApp } from '../src/server/http.mjs';

const EVIDENCE = join(import.meta.dirname, '..', 'docs', 'evidence');
const count = (dir, sub) => readdirSync(join(dir, '.markharness', sub)).filter((f) => f.endsWith('.yml')).length;

test('完了条件 1〜7 をブラウザで通す', async ({ page }) => {
  mkdirSync(EVIDENCE, { recursive: true });
  const dir = cloneRepo();
  const app = createApp({ project: dir, bin: BIN });
  const base = `http://127.0.0.1:${await app.listen(0)}`;
  try {
    await test.step('1. 知識', async () => {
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
    });

    await test.step('2. StrictDoc', async () => {
      await page.goto(`${base}/#/strictdoc`);
      const l2 = page.locator('summary', { hasText: 'markharness High-Level Requirements (L2)' });
      await expect(l2).toBeVisible();
      await l2.click();
      await expect(page.locator('.doc[open] .card.linked').first()).toBeVisible();
      await page.screenshot({ path: join(EVIDENCE, '2-strictdoc.png') });
    });

    await test.step('3. グラフ', async () => {
      await page.goto(`${base}/#/graph`);
      const option = (await page.locator('#focus option').allTextContents()).find((o) => o.startsWith('feature-review'));
      const todo = Number(/確認待ち (\d+)/.exec(option)[1]);
      await page.locator('#focus').selectOption({ label: option });
      await expect(page.locator('svg.graph a[data-todo]')).toHaveCount(todo);
      for (const k of ['requirement', 'feature', 'scenario', 'binding']) await expect(page.locator(`svg.graph a[data-kind=${k}]`).first()).toBeVisible();
      await page.screenshot({ path: join(EVIDENCE, '3-graph.png') });
    });

    const unreviewed = await test.step('4. 確認待ちの件数が CLI の一括 review の対象と一致する', async () => {
      const targets = { unreviewed: bulkReviewTargets('--all-unreviewed'), suspect: bulkReviewTargets('--all-suspect') };
      await page.goto(`${base}/#/attention`);
      await expect(page.getByTestId('count-unreviewed')).toHaveText(String(targets.unreviewed.size));
      await expect(page.getByTestId('count-suspect')).toHaveText(String(targets.suspect.size));
      await page.screenshot({ path: join(EVIDENCE, '4-attention.png') });
      return targets.unreviewed;
    });

    await test.step('5. 確認する', async () => {
      const before = cli(dir, 'status').stdout;
      writeFileSync(join(EVIDENCE, 'status-before.txt'), before);
      const row = page.locator('[data-list=unreviewed] li').filter({ hasText: 'Scenario' }).first();
      const uid = await row.getAttribute('data-uid');
      await row.getByRole('button', { name: '確認する' }).click();
      await expect(page.locator(`[data-recording="${uid}"]`)).toBeVisible({ timeout: 1000 });
      await expect(page.getByTestId('recording')).toHaveText('記録待ち 1 件', { timeout: 1000 });
      await expect(page.locator(`[data-list=unreviewed] li[data-uid="${uid}"]`)).toHaveCount(0);
      await expect(page.getByTestId('recording')).toHaveText('直近 1 件を記録しました');
      await expect(page.getByTestId('count-unreviewed')).toHaveText(String(unreviewed.size - 1));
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
    });

    await test.step('6. 関係グラフの詳細パネル', async () => {
      const where = () => page.evaluate(() => {
        const g = document.querySelector('.gpane'), b = document.querySelector('.pbody');
        return { left: g.scrollLeft, top: g.scrollTop, windowY: scrollY, body: b?.scrollTop ?? null, paneWidth: g.getBoundingClientRect().width };
      });
      const select = async (uid) => {
        const box = await page.locator(`svg.graph a[data-uid="${uid}"] rect`).boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await expect(page.locator(`svg.graph a[data-uid="${uid}"]`)).toHaveAttribute('aria-current', 'true');
      };
      const title = page.getByTestId('panel-title');

      await page.goto(`${base}/#/graph`);
      await expect(page.locator('main[data-ready=true] svg.graph')).toBeVisible();
      const longest = await page.evaluate(async () => {
        const uids = [...new Set([...document.querySelectorAll('svg.graph a')].map((a) => a.getAttribute('href').slice('#/el/'.length)))];
        const heights = [];
        for (const uid of uids) {
          const shown = new Promise((ok) => addEventListener('hashchange', () => setTimeout(ok), { once: true }));
          location.hash = `#/graph?sel=${uid}`;
          await shown;
          heights.push({ uid, h: document.querySelector('.pbody').scrollHeight });
        }
        return heights.sort((x, y) => y.h - x.h)[0];
      });
      const A = longest.uid;
      await page.goto(`${base}/#/graph?focus=${A}`);
      await expect(page.locator('main[data-ready=true] svg.graph')).toBeVisible();
      const nameOf = async (uid) => (await page.locator(`svg.graph a[data-uid="${uid}"] title`).textContent()).replace(/（.*$/, '');
      const aName = await nameOf(A);

      await select(A);
      await expect(title).toContainText(aName);
      await expect(title).toBeFocused();
      await page.evaluate(() => { const g = document.querySelector('.gpane'); g.scrollLeft = 30; g.scrollTop = 40; const b = document.querySelector('.pbody'); b.scrollTop = b.scrollHeight; });
      const before = await where();
      expect(before.top).toBeGreaterThan(0);
      expect(before.body).toBeGreaterThan(0);

      const B = await page.evaluate((a) => {
        const pane = document.querySelector('.gpane').getBoundingClientRect();
        const inside = (r) => r.top >= pane.top && r.bottom <= pane.bottom && r.left >= pane.left && r.right <= pane.right;
        const nodes = [...document.querySelectorAll('svg.graph a[data-kind=scenario]')].filter((n) => n.dataset.uid !== a && inside(n.querySelector('rect').getBoundingClientRect()));
        return (nodes.find((n) => n.dataset.todo) ?? nodes[0]).dataset.uid;
      }, A);
      const bName = await nameOf(B);
      await select(B);
      await expect(title).toContainText(bName);
      const after = await where();
      expect({ left: after.left, top: after.top, windowY: after.windowY }).toEqual({ left: before.left, top: before.top, windowY: before.windowY });
      expect(after.body).toBe(0);
      await expect(page.locator(`svg.graph a[data-uid="${A}"]`)).not.toHaveAttribute('aria-current', 'true');
      await expect(page.locator(`svg.graph a[data-uid="${B}"]`)).toBeFocused();
      const rect = await page.locator(`svg.graph a[data-uid="${B}"] rect`).evaluate((r) => { const b = r.getBoundingClientRect(); return b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth; });
      expect(rect).toBe(true);
      await page.screenshot({ path: join(EVIDENCE, '7-graph-panel.png') });

      await page.goBack();
      await expect(title).toContainText(aName);
      await expect(page.locator(`svg.graph a[data-uid="${A}"]`)).toHaveAttribute('aria-current', 'true');
      await page.keyboard.press('Escape');
      await expect(page.locator('.panel')).toHaveCount(0);
      await expect(page.locator(`svg.graph a[data-uid="${A}"]`)).toBeFocused();
      expect((await where()).paneWidth).toBeGreaterThan(before.paneWidth);

      await select(B);
      await page.evaluate(() => { const g = document.querySelector('.gpane'); g.scrollLeft = 30; g.scrollTop = 40; const b = document.querySelector('.pbody'); b.scrollTop = 6; });
      const beforeReview = await where();
      expect(beforeReview.body).toBe(6);
      await page.locator('.panel').getByRole('button', { name: '確認する' }).click();
      await expect(page.getByTestId('recording')).toHaveText('記録待ち 1 件', { timeout: 1000 });
      await expect(page.getByTestId('recording')).toHaveText('直近 1 件を記録しました');
      await expect(page.locator('.panel [data-review]')).toHaveCount(0);
      await expect(title).toContainText(bName);
      const afterReview = await where();
      const bodyEnd = await page.locator('.pbody').evaluate((b) => b.scrollHeight - b.clientHeight);
      expect(afterReview).toEqual({ ...beforeReview, body: Math.min(beforeReview.body, bodyEnd) });

      const classOf = (uid) => page.locator(`svg.graph a[data-uid="${uid}"]`).getAttribute('class');
      expect(await classOf(A)).toContain('rel');
      expect(await classOf(`b:${B}`)).toContain('rel');
      const sibling = await page.locator(`svg.graph a[data-kind=scenario]:not([data-uid="${B}"])`).first().getAttribute('data-uid');
      expect(await classOf(sibling)).toContain('dim');
      await page.screenshot({ path: join(EVIDENCE, '8-graph-related.png') });

      await page.getByRole('button', { name: 'この要素の近傍を表示' }).click();
      await expect(page.locator('svg.graph a.focus')).toHaveAttribute('data-uid', B);
      await expect(page.locator(`svg.graph a[data-uid="${B}"]`)).toHaveAttribute('aria-current', 'true');
      await expect(title).toContainText(bName);
      await expect(page.getByRole('button', { name: 'この要素の近傍を表示' })).toHaveCount(0);

      await page.getByRole('button', { name: '近傍を解除' }).click();
      await expect(page.locator('#focus')).toHaveValue('');
      await expect(page.locator('svg.graph a.focus')).toHaveCount(0);
      await expect(page.locator('svg.graph a[data-kind=feature]')).toHaveCount(await page.locator('#focus optgroup[label="機能"] option').count());
      await expect(page.locator(`svg.graph a[data-uid="${B}"]`)).toHaveAttribute('aria-current', 'true');
      await expect(title).toContainText(bName);
      await expect(page.getByRole('button', { name: '近傍を解除' })).toHaveCount(0);
    });

    await test.step('7. 再読み込みは一度に1回だけ走る', async () => {
      await page.goto(`${base}/#/attention`);
      await expect(page.locator('main[data-ready=true]')).toBeVisible();
      const reloads = [];
      page.on('request', (r) => { if (r.url().endsWith('/api/reload')) reloads.push(r); });
      const button = page.getByRole('button', { name: '再読み込み' });
      await button.click();
      await expect(button).toBeDisabled();
      await button.click({ force: true });
      await button.click({ force: true });
      await expect(page.locator('main .loading')).toHaveCount(1);
      await expect(page.locator('main[data-ready=true]')).toBeVisible();
      await expect(button).toBeEnabled();
      await expect(page.locator('main .loading')).toHaveCount(0);
      expect(reloads).toHaveLength(1);
    });
  } finally {
    await app.close();
    cleanup();
  }
});
