import { test, expect } from '@playwright/test';
import { readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeProject, cleanup, cli, git, bulkReviewTargets, statusRow, BIN } from '../test/helpers.mjs';
import { createApp } from '../src/server/http.mjs';

const EVIDENCE = join(import.meta.dirname, '..', 'docs', 'evidence');
const count = (dir, sub) => readdirSync(join(dir, '.markharness', sub)).filter((f) => f.endsWith('.yml')).length;

test('完了条件をブラウザで通す', async ({ page }) => {
  mkdirSync(EVIDENCE, { recursive: true });
  const dir = makeProject();
  const app = createApp({ project: dir, bin: BIN });
  const base = `http://127.0.0.1:${await app.listen(0)}`;
  try {
    await test.step('1. 最初の画面と件数', async () => {
      const features = readdirSync(join(dir, '.markharness', 'features'), { withFileTypes: true }).filter((e) => e.isDirectory());
      const scenarios = features.reduce((n, d) => n + readdirSync(join(dir, '.markharness', 'features', d.name)).filter((f) => f.endsWith('.yml') && f !== 'feature.yml').length, 0);
      await page.goto(`${base}/#/`);
      await expect(page.locator('main[data-ready=true] h1')).toHaveText('確認待ち');
      await expect(page.locator('#nav a')).toHaveText(['確認待ち', '関係グラフ']);
      await expect(page.locator('#nav a.on')).toHaveText('確認待ち');
      await expect(page.locator('#top .notes')).toContainText(`要求 ${count(dir, 'requirements')}・機能 ${features.length}・Scenario ${scenarios}・Binding ${count(dir, 'bindings')}`);
    });

    await test.step('3. グラフ', async () => {
      await page.goto(`${base}/#/graph`);
      await expect(page.locator('#focus option').first()).toBeAttached();
      const todoOf = (o) => Number(/確認待ち (\d+)/.exec(o)?.[1] ?? 0);
      const option = (await page.locator('#focus optgroup[label="機能"] option').allTextContents()).sort((x, y) => todoOf(y) - todoOf(x))[0];
      const todo = todoOf(option);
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
      expect(statusRow(before, uid)).toContain('unreviewed');
      expect(statusRow(after, uid) ?? '').not.toContain('unreviewed');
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

    await test.step('8. 選んだ要素の上流をパンくずに出し、押すとそのノードまでスクロールする', async () => {
      await page.goto(`${base}/#/graph`);
      await expect(page.locator('main[data-ready=true] svg.graph')).toBeVisible();
      const crumbs = page.getByTestId('crumbs');
      await expect(crumbs).toHaveText('', { useInnerText: true });
      const gridTop = () => page.locator('.two').evaluate((e) => e.getBoundingClientRect().top);
      const unselectedTop = await gridTop();
      const node = (name) => page.locator('svg.graph a[data-kind]').filter({ has: page.locator('title', { hasText: new RegExp(`^${name}(（|$)`) }) });
      const scenario = await node('report-30').getAttribute('data-uid');
      await page.evaluate((uid) => { location.hash = `#/graph?sel=${uid}`; }, scenario);
      await expect(crumbs).toHaveText('要求 2件 ▾ › 機能 report › Scenario report-30', { useInnerText: true });
      expect(await gridTop()).toBe(unselectedTop);
      const list = page.locator('#crumb-reqs');
      await expect(list).toBeHidden();
      await crumbs.getByRole('button', { name: '要求 2件 ▾' }).click();
      await expect(list).toBeVisible();
      expect(await gridTop()).toBe(unselectedTop);
      await expect(list.getByRole('button')).toHaveText(['req-audit', 'req-report']);
      await page.screenshot({ path: join(EVIDENCE, '9-graph-crumbs.png') });
      await page.keyboard.press('Escape');
      await expect(list).toBeHidden();
      await expect(page.locator(`svg.graph a[data-uid="${scenario}"]`)).toHaveAttribute('aria-current', 'true');

      const inPane = (name) => node(name).locator('rect').evaluate((r) => {
        const b = r.getBoundingClientRect(), p = document.querySelector('.gpane').getBoundingClientRect();
        return b.top >= p.top && b.bottom <= p.bottom;
      });
      await page.evaluate(() => { const g = document.querySelector('.gpane'); g.scrollTop = g.scrollHeight; });
      expect(await inPane('report')).toBe(false);
      await crumbs.getByRole('button', { name: 'report', exact: true }).click();
      await expect.poll(() => inPane('report')).toBe(true);
      await expect(node('report')).toHaveClass(/flash/);
      await expect(page.locator(`svg.graph a[data-uid="${scenario}"]`)).toHaveAttribute('aria-current', 'true');
      await expect(crumbs).toHaveText('要求 2件 ▾ › 機能 report › Scenario report-30', { useInnerText: true });

      await crumbs.getByRole('button', { name: 'report-30' }).click();
      await expect.poll(() => inPane('report-30')).toBe(true);
      await page.evaluate(() => { const g = document.querySelector('.gpane'); g.scrollTop = g.scrollHeight; });
      await crumbs.getByRole('button', { name: '要求 2件 ▾' }).click();
      await list.getByRole('button', { name: 'req-report' }).click();
      await expect(list).toBeHidden();
      await expect.poll(() => inPane('req-report')).toBe(true);
      await expect(node('req-report')).toHaveClass(/flash/);

      const feature = await node('report').getAttribute('data-uid');
      await page.evaluate((uid) => { location.hash = `#/graph?sel=${uid}`; }, feature);
      await expect(crumbs).toHaveText('要求 2件 ▾ › 機能 report', { useInnerText: true });
      const login = await node('login').getAttribute('data-uid');
      await page.evaluate((uid) => { location.hash = `#/graph?sel=${uid}`; }, login);
      await expect(crumbs).toHaveText('要求 req-login › 機能 login', { useInnerText: true });
      const requirement = await node('req-report').getAttribute('data-uid');
      await page.evaluate((uid) => { location.hash = `#/graph?sel=${uid}`; }, requirement);
      await expect(crumbs).toHaveText('要求 req-report', { useInnerText: true });
      await page.keyboard.press('Escape');
      await expect(crumbs).toHaveText('', { useInnerText: true });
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
