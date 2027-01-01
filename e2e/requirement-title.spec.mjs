import { test, expect, cli, shot } from './helpers.mjs';
import { fakeMarkharness } from '../test/helpers.mjs';

const nodeOf = (page, uid) => page.locator(`svg.graph a[data-uid="${uid}"]`);
// StrictDoc が無くても確かめられるように、TITLE の無い要求を、status --json の出力で再現する。
const withoutTitles = (dir) => {
  const status = JSON.parse(cli(dir, 'status', '--json').stdout);
  return { status: { ...status, requirements: status.requirements.map((r) => ({ ...r, title: null })) } };
};

test('graph-shows-requirement-title: 関係グラフで要求のタイトルが分かる', async ({ page, open }) => {
  const g = await open(undefined, '#/graph');
  const body = page.getByTestId('panel-body');
  await nodeOf(page, g.uid('req-report')).click();
  await expect(page.getByTestId('panel-title')).toHaveText('要求 req-report');
  await expect(body).toContainText('レポートを出せる / 状態 accepted');
  await shot(page, 'requirement-title-panel');

  await nodeOf(page, g.uid('report')).click();
  await expect(page.getByTestId('panel-title')).toHaveText('機能 report');
  await expect(body.locator('div', { hasText: 'req-report' })).toHaveText('req-report レポートを出せる');
  await expect(body.locator('div', { hasText: 'req-audit' })).toHaveText('req-audit レポートを監査できる');
  await shot(page, 'requirement-title-satisfies');

  await expect(nodeOf(page, g.uid('req-report')).locator('title')).toHaveText('req-report（レポートを出せる）');
  await expect(nodeOf(page, g.uid('req-report')).locator('text')).toHaveText('req-report');
});

test('untitled-requirement-shows-id: タイトルの無い要求は表示 ID だけで示す', async ({ page, open }) => {
  const markharness = fakeMarkharness();
  const g = await open(undefined, '#/graph', markharness.env);
  markharness.set(withoutTitles(g.dir));
  await g.reload();
  await expect(nodeOf(page, g.uid('req-report')).locator('title')).toHaveText('req-report');
  const body = page.getByTestId('panel-body');
  await nodeOf(page, g.uid('req-report')).click();
  await expect(page.getByTestId('panel-title')).toHaveText('要求 req-report');
  await expect(body.locator('p', { hasText: 'accepted' })).toHaveText('状態 accepted / 由来 fixture');
  await nodeOf(page, g.uid('report')).click();
  await expect(body.locator('div', { hasText: 'req-report' })).toHaveText('req-report');
});

test('diff-names-requirement-title: 要求の本文の差分の見出しで、要求のタイトルが分かる', async ({ page, open }) => {
  const markharness = fakeMarkharness();
  const g = await open(undefined, '#/', markharness.env);
  const head = g.card('login').locator('[data-field^="statement:"] .fhead');
  await expect(head).toContainText('要求 req-login（ログインできる）の本文');
  await shot(page, 'requirement-title-diff');
  markharness.set(withoutTitles(g.dir));
  await g.reload();
  await expect(head).toContainText('要求 req-login の本文');
});
