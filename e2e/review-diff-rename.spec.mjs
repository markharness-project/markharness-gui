import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, git, editResult } from './helpers.mjs';

const renameAndEdit = (dir) => {
  editResult(dir, 'report', 'report-05', '変えた期待結果');
  const file = (id) => join(dir, '.markharness', 'features', 'report', `${id}.yml`);
  renameSync(file('report-05'), file('renamed'));
  writeFileSync(file('renamed'), readFileSync(file('renamed'), 'utf8').replace('id: report-05', 'id: renamed'));
};
const CASES = [
  ['diff-follows-rename: 改名と内容の変更を1つのコミットに入れても、確認したときの内容と比べる', (dir) => { renameAndEdit(dir); git(dir, 'add', '-A'); git(dir, 'commit', '--quiet', '-m', 'rename and edit'); }],
  ['diff-follows-uncommitted-rename: 改名と内容の変更をコミットしていなくても、確認したときの内容と比べる', renameAndEdit],
];
for (const [title, prepare] of CASES) {
  test(title, async ({ open }) => {
    const g = await open(prepare);
    const card = g.card('renamed');
    await expect(card.locator('tr.del td.code')).toHaveText([1, 2, 3, 4].map((i) => `-レポート 05 の欄 ${i} が表示される`));
    await expect(card.locator('tr.ins td.code')).toHaveText('+変えた期待結果');
    await expect(card.locator('[data-field]')).toHaveCount(1);
    await expect(card.getByTestId('no-base')).toHaveCount(0);
  });
}
