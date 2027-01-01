import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fakeMarkharness, makeProject } from '../test/helpers.mjs';
import { test, expect, cli, shot } from './helpers.mjs';

const heading = (page) => page.locator('main h1');
const choose = (page, name) => page.locator('#language').selectOption({ label: name });

for (const [locale, title] of [['ja-JP', '確認待ち'], ['en-US', 'Awaiting review'], ['fr-FR', 'Awaiting review']]) {
  test.describe(locale, () => {
    test.use({ locale });
    test(`first-language-from-browser: 選ぶ前は、ブラウザの第1言語で決まる (${locale})`, async ({ page, open }) => {
      await open();
      await expect(heading(page)).toHaveText(title);
      await expect(page.locator('html')).toHaveAttribute('lang', locale === 'ja-JP' ? 'ja' : 'en');
    });
  });
}

test('switch-keeps-work: 言語を切り替えても、読み直さず、作業の状態を保つ', async ({ page, open }) => {
  const g = await open();
  await g.diffsLoaded();
  await g.viewed('report-21').check();
  await g.viewed('report-22').check();
  await g.run(2).click();
  await expect(page.getByTestId('notice')).toHaveText('2 件を記録しました。');
  await g.viewed('report-23').check();
  await page.locator('[data-toggle]').first().click();
  await page.locator('[data-filter]').fill('report-');
  await g.cards.evaluate((e) => { e.scrollTop = 700; });
  const work = () => page.evaluate(() => ({
    marks: [...document.querySelectorAll('[data-viewed]:checked')].map((x) => x.dataset.viewed),
    closed: [...document.querySelectorAll('details.card:not([open])')].map((x) => x.dataset.card),
    shut: [...document.querySelectorAll('[data-toggle][aria-expanded=false]')].map((x) => x.dataset.toggle),
    filter: document.querySelector('[data-filter]').value,
    shown: [...document.querySelectorAll('.rcards [data-card]')].filter((x) => !x.hidden).length,
    scroll: document.querySelector('.rcards').scrollTop,
  }));
  const before = await work();
  expect(before).toMatchObject({ marks: [g.uid('report-23')], shut: [g.uid('login')], filter: 'report-', scroll: 700 });
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));

  await choose(page, 'English');
  await expect(heading(page)).toHaveText('Awaiting review');
  await expect(page.getByTestId('notice')).toHaveText('Recorded 2 reviews.');
  await expect(page.locator('#language')).toBeFocused();
  expect(await work()).toEqual(before);

  await page.goto(`${g.base}/#/graph?focus=${g.uid('report')}&sel=${g.uid('report-30')}`);
  const pane = page.getByTestId('graph-pane');
  await pane.evaluate((e) => { e.scrollTop = 200; });
  await choose(page, '日本語');
  await expect(heading(page)).toHaveText('関係グラフ');
  await expect(page.getByTestId('panel-title')).toHaveText('Scenario report-30');
  await expect(page.locator('#focus')).toHaveValue(g.uid('report'));
  expect(await pane.evaluate((e) => e.scrollTop)).toBe(200);
  expect(requests).toEqual([]);
});

test('chosen-language-is-kept: 選んだ言語は、開き直しても、別のプロジェクトでも使う', async ({ page, open }) => {
  const g = await open();
  await choose(page, 'English');
  await page.reload();
  await expect(heading(page)).toHaveText('Awaiting review');
  await expect(page.locator('#language')).toHaveValue('en');

  await g.stop();
  const other = makeProject();
  await g.start(other, Number(new URL(g.base).port));
  await page.reload();
  await expect(page.getByTestId('project')).toHaveText(other);
  await expect(heading(page)).toHaveText('Awaiting review');
});

// 画面の文と、title などの属性から、日本語の字を含むものを集める。言語の選択だけは、どちらの言語でも日本語の字を含む。
const japanese = (page) => page.evaluate(() => {
  const found = [], add = (s) => { if (/[\u3000-\u30ff\u4e00-\u9fff\uff00-\uffef]/.test(s ?? '')) found.push(s); };
  for (const e of document.body.querySelectorAll('*')) {
    if (e.closest('#language, script')) continue;
    for (const n of e.childNodes) if (n.nodeType === Node.TEXT_NODE) add(n.data);
    for (const a of ['title', 'aria-label', 'placeholder', 'label', 'data-todo']) add(e.getAttribute(a));
  }
  return found;
});

test.describe('en-US', () => {
  test.use({ locale: 'en-US' });

  test('only-gui-text-switches: 英語の画面に、GUI の日本語が残らない', async ({ page, open }) => {
    const R = '01AAAAAAAAAAAAAAAAAAAAAAR1', F = '01AAAAAAAAAAAAAAAAAAAAAAAF', S = '01AAAAAAAAAAAAAAAAAAAAAAAS', T = '01AAAAAAAAAAAAAAAAAAAAAAAT', GONE = '01AAAAAAAAAAAAAAAAAAAAGONE';
    const scenario = (uid, id, states) => ({
      uid, id, path: `${id}.yml`, title: id, authored_by: 'ai', feature: F, steps: ['step'], results: ['result'], expanded_steps: [{ text: 'step', procedure: 'open' }],
      reviewed: uid === S ? { by: 'someone', case_revision: 'a'.repeat(64) } : null, current: { case_revision: 'c' }, binding: { case_uid: uid, path: 'b.yml', mode: 'manual', targets: null }, states,
    });
    const status = {
      format_version: 0,
      requirements: [{ uid: R, id: 'req', title: 'title', path: 'r.yml', status: 'accepted', origin: 'o', source: null, statement: 'statement\n', unknowns: ['unknown'], states: [{ state: 'accepted_with_unknowns' }, { state: 'unsatisfied' }] }],
      features: [{
        uid: F, id: 'feat', path: 'f.yml', title: 'feat', authored_by: 'ai', description: 'description\n', satisfies: [R, GONE], procedures: {}, reviewed: null, current: {},
        states: [{ state: 'unreviewed' }, { state: 'suspect', requirement: R }, { state: 'dangling', requirement: GONE }, { state: 'unguaranteed', reason: 'undeclared', scenario: S }],
      }],
      scenarios: [
        scenario(S, 'changed', ['case_revision', 'feature', 'authored_by', 'verification', 'targets', 'content'].map((reason) => ({ state: 'unreviewed', reason, path: 'a.js', reviewed: 'undeclared', now: 'manual' })).concat({ state: 'suspect' })),
        scenario(T, 'stale', [{ state: 'unreviewed', reason: 'not_reviewed' }, { state: 'binding_stale', path: 'a.js', keyword: 'k', reason: 'keyword_not_found' }]),
      ],
    };
    const g = await open(undefined, '#/', fakeMarkharness({ status }).env);
    await g.diffsLoaded();
    await expect(page.getByTestId('no-base').first()).toContainText('is not committed yet');
    await expect(page.locator(`[data-card="${T}"]`)).toContainText('Cannot be recorded');
    expect(await japanese(page)).toEqual([]);
    await shot(page, 'language-en-queue');
    await page.locator(`[data-graph="${S}"]`).click();
    await expect(page.getByTestId('modal-title')).toHaveText('Neighborhood of Scenario changed');
    expect(await japanese(page)).toEqual([]);
    await page.getByRole('button', { name: 'Close the graph' }).click();
    for (const uid of [R, F, S, T, GONE]) {
      await page.goto(`${g.base}/#/graph?sel=${uid}`);
      await expect(page.locator('.panel .uid').first()).toHaveText(uid);
      expect(await japanese(page)).toEqual([]);
    }
  });

  test('only-gui-text-switches: プロジェクトの内容と、markharness のメッセージは訳さない', async ({ page, open }) => {
    const g = await open();
    await expect(g.card('login').locator('tr.ins td.code')).toHaveText('+利用者はパスワードでログインできる。');
    await page.goto(`${g.base}/#/graph?sel=${g.uid('login-ok')}`);
    await expect(page.getByTestId('panel-body')).toContainText('正しいパスワードを入れる');
    await expect(page.locator('.panel').getByRole('button', { name: 'Close the details' })).toBeInViewport({ ratio: 1 });
    await shot(page, 'language-en-graph');

    await page.goto(`${g.base}/#/`);
    const path = join(g.dir, '.markharness', 'requirements', 'req-login.yml');
    writeFileSync(path, `${readFileSync(path, 'utf8')}bogus: 1\n`);
    const { stdout } = cli(g.dir, 'status', '--json');
    const { message } = JSON.parse(stdout).errors[0];
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect(page.getByTestId('status-error').first()).toContainText('Structure error');
    await expect(page.getByTestId('status-error').first()).toContainText(message);
    await choose(page, '日本語');
    await expect(page.getByTestId('status-error').first()).toContainText('構造エラー');
    await expect(page.getByTestId('status-error').first()).toContainText(message);
  });
});
