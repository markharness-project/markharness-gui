import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, linkSync, readFileSync, writeFileSync } from 'node:fs';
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
  assert.match(await refused(['--port', '0', '--no-open'], { cwd: join(dir, 'tests') }), /no \.markharness\/ in .*tests\. /);
});

test('refuses-unusable-markharness: 存在しない markharness を指されたら、そのパスを示して起動しない', async () => {
  const missing = join(tempDir(), 'no-such-markharness');
  const why = await refused(['--port', '0', '--no-open'], { cwd: makeProject(), env: { MARKHARNESS_BIN: missing } });
  assert.match(why, /cannot run markharness/);
  assert.ok(why.includes(missing), why);
});

test('refuses-used-port: ポートが使用中なら、--port を案内して起動しない', async () => {
  const other = createServer();
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  try {
    const { port } = other.address();
    const why = await refused(['--port', String(port), '--no-open'], { cwd: makeProject() });
    assert.match(why, new RegExp(`port ${port} is already in use.*--port`));
  } finally { other.close(); }
});

test('uses-default-port: ポートの指定が無ければ、28008 で待ち受ける', async () => {
  const g = launch(['--no-open'], { cwd: makeProject() });
  assert.equal(await g.url, 'http://127.0.0.1:28008');
  assert.equal((await fetch('http://127.0.0.1:28008/')).status, 200);
});

test('uses-given-port: --port で指定した空きポートで、待ち受ける', async () => {
  const other = createServer();
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  const { port } = other.address();
  await new Promise((ok) => other.close(ok));
  const g = launch(['--port', String(port), '--no-open'], { cwd: makeProject() });
  assert.equal(await g.url, `http://127.0.0.1:${port}`);
  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
});

test('refuses-bad-arguments: 引数が不正なら、その引数を示して起動しない', async () => {
  const cwd = makeProject();
  for (const [args, shown] of [[['--prot', '1'], '--prot'], [['extra'], 'extra'], [['--port', 'abc'], 'abc'], [['--port', '65536'], '65536'], [['--port', '-1'], '-1'], [['--port'], '--port']]) {
    const why = await refused([...args, '--no-open'], { cwd });
    assert.ok(why.includes(shown), `${args}: ${why}`);
  }
});

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
// 偽のブラウザ。渡された URL をファイルに書く。opened は、書かれた URL を返す。まだなら null。
function fakeBrowser() {
  const dir = tempDir(), file = join(dir, 'opened'), win = process.platform === 'win32';
  const program = join(dir, win ? 'browser.cmd' : 'browser.sh');
  writeFileSync(program, win ? `@>"${file}" echo %~1\r\n` : `#!/bin/sh\necho "$1" > '${file}'\n`, { mode: 0o755 });
  const opened = () => (existsSync(file) && readFileSync(file, 'utf8').trim()) || null;
  return { env: { BROWSER: program }, opened };
}

test('opens-given-browser: BROWSER が指すプログラムに、標準出力と同じ URL を渡す', async () => {
  const browser = fakeBrowser();
  const g = launch(['--port', '0'], { cwd: makeProject(), env: browser.env });
  const url = await g.url;
  for (let i = 0; i < 100 && !browser.opened(); i++) await sleep(50);
  assert.equal(browser.opened(), `${url}/`);
});

test('no-open-shows-url-only: --no-open ではブラウザを開かず、URL だけを出す', async () => {
  const browser = fakeBrowser();
  const g = launch(['--port', '0', '--no-open'], { cwd: makeProject(), env: browser.env });
  const url = await g.url;
  assert.equal((await fetch(`${url}/api/snapshot`)).status, 200);
  await sleep(500);
  assert.equal(browser.opened(), null);
  assert.equal(g.out.stdout.trim(), `${url}/`);
});

test('runs-without-browser: ブラウザを開けなくても、理由を出して動き続ける', async () => {
  const missing = join(tempDir(), 'no-such-browser');
  const g = launch(['--port', '0'], { cwd: makeProject(), env: { BROWSER: missing } });
  const url = await g.url;
  for (let i = 0; i < 100 && !g.out.stderr.includes('\n'); i++) await sleep(50);
  assert.ok(g.out.stderr.includes('cannot open the browser') && g.out.stderr.includes(missing), g.out.stderr);
  assert.equal((await fetch(`${url}/api/snapshot`)).status, 200);
});

test('起動に失敗したら、ブラウザを開かない', async () => {
  const browser = fakeBrowser();
  await refused(['--port', '0'], { cwd: tempDir(), env: browser.env });
  await sleep(500);
  assert.equal(browser.opened(), null);
});
