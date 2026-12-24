import { test, expect, git, shot, statesOf } from './helpers.mjs';

const nodeOf = (page, uid) => page.locator(`svg.graph a[data-uid="${uid}"]`);

test('graph-highlights-lineage: 選んだ要素につながる上流と下流を区別して示す', async ({ page, open }) => {
  const g = await open(undefined, '#/graph');
  await nodeOf(page, g.uid('report-05')).click();
  await expect(page.getByTestId('panel-title')).toHaveText('Scenario report-05');
  await expect(nodeOf(page, g.uid('report-05'))).toHaveAttribute('aria-current', 'true');
  for (const uid of [g.uid('report'), g.uid('req-report'), g.uid('req-audit'), `b:${g.uid('report-05')}`]) await expect(nodeOf(page, uid)).toHaveClass(/\brel\b/);
  for (const id of ['report-06', 'login', 'req-login']) await expect(nodeOf(page, g.uid(id))).toHaveClass(/\bdim\b/);
  await shot(page, 'graph-lineage');
});

test('graph-focus-draws-neighborhood: 焦点を選ぶと近傍だけを描く', async ({ page, open }) => {
  const g = await open(undefined, '#/graph');
  await page.locator('#focus').selectOption(g.uid('login-ok'));
  await expect(nodeOf(page, g.uid('login-ok'))).toHaveClass(/\bfocus\b/);
  const drawn = await page.locator('svg.graph a').evaluateAll((xs) => xs.map((x) => x.dataset.uid));
  expect(new Set(drawn)).toEqual(new Set([...['req-login', 'login', 'login-ok', 'login-ng', 'logout'].map(g.uid), `b:${g.uid('login-ok')}`]));
});

test('crumbs-show-upstream: パンくずに上流が並び、押すとそのノードを示す', async ({ page, open }) => {
  await open(undefined, '#/graph');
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
  await shot(page, 'graph-crumbs');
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

test('graph-over-queue-keeps-work: 確認待ちに重ねて開いたグラフを閉じると元の状態に戻る', async ({ page, open }) => {
  const g = await open();
  const card = g.card('report-25'), modal = page.locator('#graph-modal');
  await g.diffsLoaded();
  await g.card('login').locator('[data-fold]').click();
  await card.scrollIntoViewIfNeeded();
  const top = await g.cards.evaluate((x) => x.scrollTop);
  expect(top).toBeGreaterThan(0);
  const unchanged = async () => {
    await expect(modal).toBeHidden();
    expect(await g.cards.evaluate((x) => x.scrollTop)).toBe(top);
    await expect(g.card('login')).not.toHaveAttribute('open');
    await expect(card).toHaveAttribute('open');
  };
  await card.getByTestId('to-graph').click();
  await expect(modal).toBeVisible();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('dialog', { name: 'Scenario report-25 の近傍' })).toBeVisible();
  await expect(modal.getByTestId('panel-title')).toHaveText('Scenario report-25');
  await expect(modal.getByTestId('crumbs')).toContainText('report');
  await expect(modal.locator('svg.graph a[data-kind=scenario]')).toHaveCount(40);
  await expect(modal.getByRole('button', { name: /確認する/ })).toHaveCount(0);
  await expect(modal.locator('[data-review], [data-close], [data-focus-sel]')).toHaveCount(0);
  await shot(page, 'graph-modal');
  await modal.locator(`svg.graph a[data-uid="${g.uid('report')}"]`).click();
  await expect(modal.getByTestId('panel-title')).toHaveText('機能 report');
  await expect(modal.getByTestId('modal-title')).toHaveText('Scenario report-25 の近傍');
  await page.keyboard.press('Escape');
  await unchanged();
  await card.getByTestId('to-graph').click();
  await expect(modal.getByTestId('panel-title')).toHaveText('Scenario report-25');
  await page.mouse.click(5, 5);
  await unchanged();
  await card.getByTestId('to-graph').click();
  await modal.locator('[data-modal-close]').click();
  await unchanged();
});

test('graph-page-keeps-work: 関係グラフの画面から戻っても作業の状態が残る', async ({ page, open }) => {
  const g = await open();
  const uid = g.uid('report-25'), card = g.card('report-25');
  const there = new RegExp(`#/graph\\?focus=${uid}&sel=${uid}$`);
  await g.diffsLoaded();
  await g.viewed('report-21').check();
  await g.card('login').locator('[data-fold]').click();
  await card.scrollIntoViewIfNeeded();
  const top = await g.cards.evaluate((x) => x.scrollTop);
  expect(top).toBeGreaterThan(0);
  await card.getByTestId('to-graph').click();
  await page.locator('#graph-modal [data-modal-open]').click();
  await expect(page).toHaveURL(there);
  await expect(page.getByTestId('panel-title')).toHaveText('Scenario report-25');
  await expect(page.locator('#nav a.on')).toHaveText('関係グラフ');
  await page.goBack();
  await expect(page.locator('#nav a.on')).toHaveText('確認待ち');
  await expect(g.viewed('report-21')).toBeChecked();
  await expect(g.card('login')).not.toHaveAttribute('open');
  await expect(card).toHaveAttribute('open');
  await g.diffsLoaded();
  expect(await g.cards.evaluate((x) => x.scrollTop)).toBe(top);
  const [tab] = await Promise.all([page.context().waitForEvent('page'), card.getByTestId('to-graph').click({ modifiers: ['Control'] })]);
  await expect(tab).toHaveURL(there);
  await tab.close();
  await expect(page).toHaveURL(/#\/$/);
});

test('graph-panel-records-one: 関係グラフのパネルから1件を記録する', async ({ page, open }) => {
  const g = await open(undefined, '#/graph');
  const button = page.locator('.panel').getByRole('button', { name: '確認する' });
  await nodeOf(page, g.uid('report-25')).click();
  await expect(page.getByTestId('panel-title')).toHaveText('Scenario report-25');
  const where = () => page.evaluate(() => ['.gpane', '.pbody'].map((x) => document.querySelector(x).scrollTop));
  await page.evaluate(() => { document.querySelector('.gpane').scrollTop = 40; document.querySelector('.pbody').scrollTop = 6; });
  expect(await where()).toEqual([40, 6]);
  await button.click();
  await expect(page.getByTestId('recording')).toHaveText('記録待ち 1 件', { timeout: 1000 });
  await expect(page.getByTestId('recording')).toHaveText('直近 1 件を記録しました');
  await expect(button).toHaveCount(0);
  await expect(page.getByTestId('panel-title')).toHaveText('Scenario report-25');
  // 「確認する」が消えて本文が短くなるので、パネルは、短くなった本文の終わりまでに収まる。
  const end = await page.locator('.pbody').evaluate((b) => b.scrollHeight - b.clientHeight);
  expect(await where()).toEqual([40, Math.min(6, end)]);
  expect(statesOf(g.dir, 'report-25')).not.toContain('unreviewed');
  expect(git(g.dir, 'status', '--porcelain').trim().split('\n')).toHaveLength(1);
  await nodeOf(page, g.uid('report-05')).click();
  await expect(page.getByTestId('panel-title')).toHaveText('Scenario report-05');
  await expect(button).toHaveCount(0);
});

test('element-links-show-target: 一覧の ID とリンクは、要素のカードと関係グラフを示す', async ({ page, open }) => {
  const g = await open();
  const uid = g.uid('report-25');
  await g.diffsLoaded();
  // 差分の途中までスクロールしてから ID を押すと、カードの先頭が一覧の一番上に来る。
  await g.cards.evaluate((x, id) => { x.scrollTop += x.querySelector(`[data-card="${id}"]`).getBoundingClientRect().top - x.getBoundingClientRect().top + 150; }, uid);
  await g.card('report-25').locator('[data-top]').click();
  await expect.poll(() => g.cards.evaluate((x, id) => Math.abs(x.querySelector(`[data-card="${id}"]`).getBoundingClientRect().top - x.getBoundingClientRect().top), uid)).toBeLessThan(2);
  await page.goto(`${g.base}/#/el/${uid}`);
  await expect(page).toHaveURL(new RegExp(`#/graph\\?focus=${uid}&sel=${uid}$`));
  await expect(page.getByTestId('panel-title')).toHaveText('Scenario report-25');
});

test('graph-reselect-keeps-scroll: ノードを選び直しても、グラフのスクロールと近傍を保つ', async ({ page, open }) => {
  const g = await open(undefined, '#/graph');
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
  await page.goto(`${g.base}/#/graph?focus=${A}`);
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
  await shot(page, 'graph-panel');

  await page.goBack();
  await expect(title).toContainText(aName);
  await expect(page.locator(`svg.graph a[data-uid="${A}"]`)).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.panel')).toHaveCount(0);
  await expect(page.locator(`svg.graph a[data-uid="${A}"]`)).toBeFocused();
  expect((await where()).paneWidth).toBeGreaterThan(before.paneWidth);

  await select(B);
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
