import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeProject, cleanup, cli, git, apply, uidOf, bulkReviewTargets, statusRow, BIN } from '../test/helpers.mjs';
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

    await test.step('4. 確認待ちの一覧が CLI の一括 review の対象と一致し、原因の種類順に並び、差分が出る', async () => {
      const targets = new Set([...bulkReviewTargets('--all-unreviewed'), ...bulkReviewTargets('--all-suspect')]);
      await page.goto(`${base}/#/`);
      const list = page.getByTestId('review-list').locator('[data-jump]');
      await expect(list).toHaveCount(targets.size);
      expect(new Set(await list.evaluateAll((xs) => xs.map((x) => x.dataset.jump)))).toEqual(targets);
      await expect(page.getByTestId('viewed-count')).toHaveText(`Viewed 0 / ${targets.size} 件`);
      await expect(list.first()).toContainText('login');
      await expect(list.first()).toContainText('要求の本文');
      const login = page.locator(`[data-card="${uidOf(dir, 'login')}"]`);
      await expect(login.locator('tr.del td.code')).toHaveText('-利用者はログインできる。');
      await expect(login.locator('tr.ins td.code')).toHaveText('+利用者はパスワードでログインできる。');
      await expect(login.locator('tr.ins ins')).toHaveText('パスワードで');
      await expect(page.locator('.dbody .loading')).toHaveCount(0);
      await page.getByRole('searchbox').fill('report-2');
      await expect(list.locator('visible=true')).toHaveCount(9);
      await page.getByRole('searchbox').fill('');
      await page.screenshot({ path: join(EVIDENCE, '4-attention.png') });
    });

    await test.step('4a. 左の一覧は機能 → Scenario のツリーで、畳んだ状態は再読み込みのあとも残る', async () => {
      const rows = page.locator('.rlist .trow');
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toContainText('機能 login');
      await expect(rows.nth(0).getByTestId('group-count')).toHaveText('0 / 1');
      await expect(rows.nth(1).locator('.thead')).toHaveText('機能 report');
      await expect(rows.nth(1).getByTestId('group-count')).toHaveText('0 / 20');
      const report = page.locator(`[data-group="${uidOf(dir, 'report')}"]`);
      const kids = report.locator('.tchildren [data-jump]');
      await expect(kids.first()).toContainText('report-21');
      await expect(kids).toHaveCount(20);
      expect((await kids.first().boundingBox()).height).toBeLessThan(30);
      await expect(kids.first()).toHaveAttribute('title', /\.markharness\/features\/report\/report-21\.yml/);
      await report.locator('[data-toggle]').click();
      await expect(kids.first()).toBeHidden();
      await page.reload();
      await expect(page.locator('[data-card]').first()).toBeVisible();
      await expect(kids.first()).toBeHidden();
      await page.getByRole('searchbox').fill('report-3');
      await expect(kids.locator('visible=true')).toHaveCount(10);
      await expect(rows.nth(0)).toBeHidden();
      await page.getByRole('searchbox').fill('');
      await expect(kids.first()).toBeHidden();
      await report.locator('[data-toggle]').click();
      await expect(kids.first()).toBeVisible();
    });

    const viewed = (id) => page.locator(`[data-viewed="${uidOf(dir, id)}"]`);
    const card = (id) => page.locator(`[data-card="${uidOf(dir, id)}"]`);

    await test.step('4b. モーダルの「関係グラフで開く」か「関係グラフ」の Ctrl+クリックで関係グラフの該当へ移り、戻ると確認待ちの状態が残る', async () => {
      const uid = uidOf(dir, 'report-25');
      await viewed('report-21').check();
      await card('login').locator('summary .kind').click();
      await expect(card('login')).toHaveAttribute('open');
      await card('login').locator('[data-fold]').click();
      await expect(card('login')).not.toHaveAttribute('open');
      const cards = page.locator('.rcards');
      await card('report-25').scrollIntoViewIfNeeded();
      const top = await cards.evaluate((x) => x.scrollTop);
      expect(top).toBeGreaterThan(0);
      await expect(card('report-25').getByTestId('to-graph')).toHaveText('関係グラフ');
      await card('report-25').getByTestId('to-graph').click();
      await expect(page.locator('#graph-modal')).toBeVisible();
      await expect(page).toHaveURL(/#\/$/);
      await page.locator('#graph-modal [data-modal-open]').click();
      await expect(page.locator('#graph-modal')).toBeHidden();
      await expect(page).toHaveURL(new RegExp(`#/graph\\?focus=${uid}&sel=${uid}$`));
      await expect(page.getByTestId('panel-title')).toHaveText('Scenario report-25');
      await expect(page.locator(`svg.graph a[data-uid="${uid}"]`)).toHaveAttribute('aria-current', 'true');
      await expect(page.locator('#nav a.on')).toHaveText('関係グラフ');
      await page.goBack();
      await expect(page.locator('#nav a.on')).toHaveText('確認待ち');
      await expect(viewed('report-21')).toBeChecked();
      await expect(card('login')).not.toHaveAttribute('open');
      await expect(page.locator('.dbody .loading')).toHaveCount(0);
      expect(await cards.evaluate((x) => x.scrollTop)).toBe(top);
      const [tab] = await Promise.all([page.context().waitForEvent('page'), card('report-25').getByTestId('to-graph').click({ modifiers: ['Control'] })]);
      await expect(tab).toHaveURL(new RegExp(`#/graph\\?focus=${uid}&sel=${uid}$`));
      await tab.close();
      await expect(page.locator('#graph-modal')).toBeHidden();
      await expect(page).toHaveURL(/#\/$/);
      await card('login').locator('[data-fold]').click();
      await expect(card('login')).toHaveAttribute('open');
      await viewed('report-21').uncheck();
      await expect(card('report-21')).not.toHaveAttribute('open');
      await card('report-21').locator('label.viewed').click({ position: { x: 40, y: 8 } });
      await expect(viewed('report-21')).toBeChecked();
      await expect(card('report-21')).not.toHaveAttribute('open');
      await card('report-21').locator('label.viewed').click({ position: { x: 40, y: 8 } });
      await expect(viewed('report-21')).not.toBeChecked();
      await expect(card('report-21')).not.toHaveAttribute('open');
      await card('report-21').evaluate((d) => { d.open = true; });
      await page.goto(`${base}/#/el/${uid}`);
      await expect(page).toHaveURL(new RegExp(`#/graph\\?focus=${uid}&sel=${uid}$`));
      await expect(page.getByTestId('panel-title')).toHaveText('Scenario report-25');
      await page.goto(`${base}/#/`);
    });

    await test.step('4c. 「関係グラフ」で確認待ちの上に近傍を開き、閉じると元のまま。ID はカードを一番上までスクロールする', async () => {
      const uid = uidOf(dir, 'report-25');
      const modal = page.locator('#graph-modal');
      const cards = page.locator('.rcards');
      await expect(page.locator('.dbody .loading')).toHaveCount(0);
      await card('report-25').scrollIntoViewIfNeeded();
      const top = await cards.evaluate((x) => x.scrollTop);
      await card('report-25').locator(`[data-graph="${uid}"]`).click();
      await expect(modal).toBeVisible();
      await expect(card('report-25').locator(`[data-graph="${uid}"]`)).toHaveText('関係グラフ');
      await expect(card('report-25')).toHaveAttribute('open');
      await expect(page).toHaveURL(/#\/$/);
      await expect(modal.getByTestId('modal-title')).toHaveText('Scenario report-25 の近傍');
      await expect(modal.getByTestId('panel-title')).toHaveText('Scenario report-25');
      await expect(page.getByRole('dialog', { name: 'Scenario report-25 の近傍' })).toBeVisible();
      await expect(modal.locator('[data-review]')).toHaveCount(0);
      await expect(modal.getByTestId('crumbs')).toContainText('report');
      await page.screenshot({ path: join(EVIDENCE, '4c-graph-modal.png') });
      const feature = uidOf(dir, 'report');
      await modal.locator(`svg.graph a[data-uid="${feature}"]`).click();
      await expect(modal.getByTestId('panel-title')).toHaveText('機能 report');
      await expect(modal.getByTestId('modal-title')).toHaveText('Scenario report-25 の近傍');
      await expect(modal.locator('[data-review], [data-close], [data-focus-sel]')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(modal).toBeHidden();
      expect(await cards.evaluate((x) => x.scrollTop)).toBe(top);
      await card('report-25').locator(`[data-graph="${uid}"]`).click();
      await expect(modal.getByTestId('panel-title')).toHaveText('Scenario report-25');
      await page.mouse.click(5, 5);
      await expect(modal).toBeHidden();
      await card('report-25').locator(`[data-graph="${uid}"]`).click();
      await modal.locator('[data-modal-close]').click();
      await expect(modal).toBeHidden();
      // 差分の途中までスクロールしてから ID を押すと、カードの先頭が一覧の一番上に来る。
      await cards.evaluate((x, id) => { x.scrollTop += x.querySelector(`[data-card="${id}"]`).getBoundingClientRect().top - x.getBoundingClientRect().top + 150; }, uid);
      await card('report-25').locator('[data-top]').click();
      await expect(modal).toBeHidden();
      await expect.poll(() => cards.evaluate((x, id) => Math.abs(x.querySelector(`[data-card="${id}"]`).getBoundingClientRect().top - x.getBoundingClientRect().top), uid)).toBeLessThan(2);
    });
    const run = (n) => page.getByRole('button', { name: `Viewed の ${n} 件を確認する` });
    const waiting = () => page.getByTestId('review-list').locator('[data-jump]').count();
    const statesOf = (id) => JSON.parse(cli(dir, 'status', '--json').stdout).scenarios.find((x) => x.id === id).states.map((x) => x.state);

    await test.step('5. Viewed は印だけ付け、ボタンで印の付いた要素だけを記録する', async () => {
      const before = cli(dir, 'status').stdout;
      writeFileSync(join(EVIDENCE, 'status-before.txt'), before);
      const total = await waiting();
      await expect(run(0)).toBeDisabled();
      // 0 件は押せないだけで、待っているわけではない。読み込み中のカーソルにしない。
      expect(await run(0).evaluate((b) => getComputedStyle(b).cursor)).toBe('not-allowed');
      for (const id of ['report-21', 'report-22']) {
        await viewed(id).check();
        await expect(card(id)).not.toHaveAttribute('open');
      }
      await expect(page.getByTestId('viewed-count')).toHaveText(`Viewed 2 / ${total} 件`);
      await expect(page.locator(`[data-group="${uidOf(dir, 'report')}"]`).getByTestId('group-count')).toHaveText('2 / 20');
      expect(git(dir, 'status', '--porcelain').trim()).toBe('');
      await page.reload();
      await expect(viewed('report-21')).toBeChecked();
      await expect(viewed('report-23')).not.toBeChecked();
      await run(2).click();
      await expect(page.getByTestId('notice')).toHaveText('2 件を記録しました。');
      await expect(card('report-21')).toHaveCount(0);
      await expect(page.getByTestId('viewed-count')).toHaveText(`Viewed 0 / ${total - 2} 件`);
      await page.screenshot({ path: join(EVIDENCE, '5-after-review.png') });
      const after = cli(dir, 'status').stdout;
      writeFileSync(join(EVIDENCE, 'status-after.txt'), after);
      for (const id of ['report-21', 'report-22']) {
        expect(statusRow(before, uidOf(dir, id))).toContain('unreviewed');
        expect(statusRow(after, uidOf(dir, id)) ?? '').not.toContain('unreviewed');
      }
      expect(statesOf('report-23')).toContain('unreviewed');
      const changed = git(dir, 'status', '--porcelain').trim().split('\n');
      expect(changed).toHaveLength(2);
      const diff = git(dir, 'diff');
      writeFileSync(join(EVIDENCE, 'git-diff.txt'), `${git(dir, 'status', '--porcelain')}\n${diff}`);
      const body = diff.split('\n').filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---)/.test(l));
      expect(body.every((l) => l.startsWith('+reviewed:') || l.startsWith('+  ')), body.join('\n')).toBe(true);
      expect(body.filter((l) => l === '+reviewed:')).toHaveLength(2);
    });

    await test.step('5a. 見たあとで変わった要素は、再読み込みで印が外れ、そう表示される', async () => {
      await viewed('report-23').check();
      apply(dir, { features: [{ uid: uidOf(dir, 'report'), scenarios: [{ uid: uidOf(dir, 'report-23'), results: ['見たあとで変えた期待結果'] }] }] });
      await page.getByRole('button', { name: '再読み込み' }).click();
      await expect(card('report-23').getByTestId('changed')).toHaveText('見たあとで変わった');
      await expect(viewed('report-23')).not.toBeChecked();
      await expect(card('report-23').locator('tr.ins').last()).toContainText('見たあとで変えた期待結果');
      await viewed('report-23').check();
      await expect(card('report-23').getByTestId('changed')).toHaveCount(0);
      await viewed('report-23').uncheck();
    });

    await test.step('5b. 印のあとで変わった要素は記録せず、残りは記録する', async () => {
      await viewed('report-24').check();
      await viewed('report-25').check();
      apply(dir, { features: [{ uid: uidOf(dir, 'report'), scenarios: [{ uid: uidOf(dir, 'report-24'), results: ['印のあとで変えた期待結果'] }] }] });
      await run(2).click();
      await expect(page.getByTestId('notice')).toHaveText('1 件を記録しました。記録しなかった要素: 見たあとで変わったので記録しなかった 1 件。');
      await expect(card('report-24').getByTestId('changed')).toBeVisible();
      await expect(card('report-25')).toHaveCount(0);
      expect(statesOf('report-24')).toContain('unreviewed');
      expect(statesOf('report-25')).not.toContain('unreviewed');
    });

    await test.step('5c. 確認待ちでなくなった要素の印は、読み込むときに外す', async () => {
      await viewed('report-26').check();
      cli(dir, 'review', uidOf(dir, 'report-26'));
      await page.getByRole('button', { name: '再読み込み' }).click();
      await expect(page.getByTestId('notice')).toHaveText('確認待ちでなくなった 1 件の印を外しました。');
      await expect(page.getByTestId('viewed-count')).toContainText('Viewed 0 /');
    });

    await test.step('5e. 記録を流している間に再読み込みしたページは、記録中と出し、終わるまで読み直す', async () => {
      await viewed('report-27').check();
      let first = true;
      await page.route('**/api/snapshot', async (route) => {
        const res = await route.fetch();
        const body = await res.json();
        await route.fulfill({ response: res, json: first ? { ...body, recording: 2 } : body });
        first = false;
      });
      await page.reload();
      await expect(page.getByRole('button', { name: '記録中です' })).toBeDisabled();
      expect(await page.getByRole('button', { name: '記録中です' }).evaluate((b) => getComputedStyle(b).cursor)).toBe('progress');
      await expect(viewed('report-27')).toBeDisabled();
      await expect(run(1)).toBeEnabled();
      await expect(viewed('report-27')).toBeChecked();
      await page.unroute('**/api/snapshot');
      await viewed('report-27').uncheck();
    });

    await test.step('5d. review が必ず失敗する要素には、Viewed を付けさせない', async () => {
      const p = join(dir, 'tests', 'report.test.js');
      writeFileSync(p, readFileSync(p, 'utf8').replace("test('report-30'", "test('renamed-30'"));
      await page.getByRole('button', { name: '再読み込み' }).click();
      await expect(card('report-30')).toContainText('検証先のファイルかキーワードが見つからないため、記録できません。');
      await expect(viewed('report-30')).toHaveCount(0);
      writeFileSync(p, readFileSync(p, 'utf8').replace("test('renamed-30'", "test('report-30'"));
      await page.getByRole('button', { name: '再読み込み' }).click();
      await expect(viewed('report-30')).toHaveCount(1);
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
    await test.step('9. 原因の札は、差分で比べられたら、実際に違った項目の名前に替わる', async () => {
      // status は、機能では「内容が変わった」、Scenario では「手順と期待結果が変わった」としか言わない。
      apply(dir, { features: [{ uid: uidOf(dir, 'login'), description: '確認のあとで変えた説明' }, { uid: uidOf(dir, 'report'), scenarios: [{ uid: uidOf(dir, 'report-05'), results: ['確認のあとで変えた期待結果'] }] }] });
      await page.goto(`${base}/#/`);
      await page.getByRole('button', { name: '再読み込み' }).click();
      await expect(card('login').locator('[data-field="description"]')).toBeVisible();
      await expect(card('login').locator('[data-cause]')).toHaveText(['要求の本文', '機能の説明']);
      await expect(card('report-05').locator('[data-field="results"]')).toBeVisible();
      await expect(card('report-05').locator('[data-cause]')).toHaveText(['期待結果']);
      await expect(page.locator(`.rlist [data-jump="${uidOf(dir, 'report-05')}"] [data-cause]`)).toHaveText(['期待結果']);
      await expect(page.locator(`.rlist [data-jump="${uidOf(dir, 'login')}"] [data-cause]`)).toHaveText(['要求の本文', '機能の説明']);
    });
  } finally {
    await app.close();
    cleanup();
  }
});
