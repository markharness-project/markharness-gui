import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, linkSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { delimiter, dirname, join } from 'node:path';
import { makeProject, tempDir, fakeMarkharness } from './helpers.mjs';
import { launch } from './gui.mjs';
import { closeAll } from './server.mjs';

after(closeAll);

// 起動せずに終わるのを待つ。起動してしまったら失敗にする。
async function refused(args, options) {
  const g = launch(args, options);
  const url = await g.url.catch(() => null);
  assert.equal(url, null, '起動した');
  assert.equal(await g.exited, 2);
  assert.equal(g.out.stdout, '');
  return g.out.stderr;
}

// 別のディレクトリに置いた、markharness という名前の実行ファイル。中身は node で、偽の markharness として動く。
function nodeAsMarkharness() {
  const file = join(tempDir(), process.platform === 'win32' ? 'markharness.exe' : 'markharness');
  try { linkSync(process.execPath, file); } catch { copyFileSync(process.execPath, file); }
  return file;
}
const EMPTY = { format_version: 0, requirements: [], features: [], scenarios: [] };
// 偽の markharness を PATH の先頭に置いて起動し、読み込みで呼ばれた実行ファイルを返す。
async function calledWith(inPath, env) {
  const log = join(tempDir(), 'log');
  const path = [dirname(inPath), process.env.PATH].join(delimiter);
  const g = launch(['--port', '0', '--no-open'], { cwd: makeProject(), env: { ...fakeMarkharness({ status: EMPTY, log }).env, PATH: path, ...env } });
  const snap = await (await fetch(`${await g.url}/api/snapshot`)).json();
  assert.equal(snap.failure, null);
  return new Set(readFileSync(log, 'utf8').trim().split('\n'));
}

test('uses-given-markharness: MARKHARNESS_BIN が指す markharness だけを呼び、PATH のものは呼ばない', async () => {
  const [inPath, given] = [nodeAsMarkharness(), nodeAsMarkharness()];
  assert.deepEqual(await calledWith(inPath, { MARKHARNESS_BIN: given }), new Set([given]));
});

test('finds-markharness-in-path: MARKHARNESS_BIN が無ければ、PATH の markharness を呼ぶ', async () => {
  const inPath = nodeAsMarkharness();
  assert.deepEqual(await calledWith(inPath, { MARKHARNESS_BIN: undefined }), new Set([inPath]));
});

test('refuses-non-project: 親にプロジェクトがあっても、.markharness/ の無いディレクトリでは起動しない', async () => {
  const dir = makeProject();
  assert.ok(existsSync(join(dir, '.markharness')));
  assert.match(await refused(['--port', '0', '--no-open'], { cwd: join(dir, 'tests') }), /tests に \.markharness\/ がありません/);
});

test('refuses-unusable-markharness: 存在しない markharness を指されたら、そのパスを示して起動しない', async () => {
  const missing = join(tempDir(), 'no-such-markharness');
  const why = await refused(['--port', '0', '--no-open'], { cwd: makeProject(), env: { MARKHARNESS_BIN: missing } });
  assert.match(why, /markharness を起動できません/);
  assert.ok(why.includes(missing), why);
});

test('refuses-used-port: ポートが使用中なら、--port を案内して起動しない', async () => {
  const other = createServer();
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  try {
    const { port } = other.address();
    const why = await refused(['--port', String(port), '--no-open'], { cwd: makeProject() });
    assert.match(why, new RegExp(`ポート ${port} は使用中です.*--port`));
  } finally { other.close(); }
});

test('uses-default-port: ポートの指定が無ければ、28008 で待ち受ける', async () => {
  const g = launch(['--no-open'], { cwd: makeProject() });
  assert.equal(await g.url, 'http://127.0.0.1:28008');
  assert.equal((await fetch('http://127.0.0.1:28008/')).status, 200);
});

test('refuses-bad-arguments: 引数が不正なら、その引数を示して起動しない', async () => {
  const cwd = makeProject();
  for (const [args, shown] of [[['--prot', '1'], '--prot'], [['extra'], 'extra'], [['--port', 'abc'], 'abc'], [['--port', '65536'], '65536'], [['--port', '-1'], '-1'], [['--port'], '--port']]) {
    const why = await refused([...args, '--no-open'], { cwd });
    assert.ok(why.includes(shown), `${args}: ${why}`);
  }
});
