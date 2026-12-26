import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { BIN, tempDir } from './helpers.mjs';

// 起動する GUI。環境変数 MARKHARNESS_GUI_BIN があれば、それが指す実行ファイルを、無ければ cargo build が作ったものを起動する。
const EXE = process.platform === 'win32' ? '.exe' : '';
const GUI = process.env.MARKHARNESS_GUI_BIN ?? join(import.meta.dirname, '..', 'target', 'debug', `markharness-gui${EXE}`);

const running = new Set();

// GUI を別プロセスで起動する。env の値を undefined にすると、その環境変数を消す。
// - url: 標準出力に URL が出たら、それで解決する。出さずに終わったら、理由を付けて失敗する。
// - exited: 終わったら、終了コードかシグナルの名前で解決する。
export function launch(args, { cwd, env = {} } = {}) {
  const tmp = tempDir();
  const p = spawn(GUI, args, {
    cwd,
    env: { ...process.env, MARKHARNESS_BIN: BIN, TMPDIR: tmp, TEMP: tmp, TMP: tmp, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const out = { stdout: '', stderr: '' };
  p.stdout.setEncoding('utf8').on('data', (d) => (out.stdout += d));
  p.stderr.setEncoding('utf8').on('data', (d) => (out.stderr += d));
  const exited = new Promise((ok) => p.once('error', (e) => ok(e.message)).once('close', (code, signal) => ok(code ?? signal)));
  const url = new Promise((ok, ng) => {
    createInterface({ input: p.stdout }).on('line', (l) => { const m = /http:\/\/127\.0\.0\.1:\d+/.exec(l); if (m) ok(m[0]); });
    exited.then((code) => ng(new Error(`GUI が URL を出さずに終わりました（${GUI}: ${code}）\n${out.stderr}`)));
  });
  // 起動しないことを確かめるテストは、url を待たない。
  url.catch(() => {});
  const stop = async () => { p.kill(); await exited; running.delete(stop); };
  running.add(stop);
  return { url, exited, out, stop };
}

// プロジェクトを開いた GUI を起動し、URL が出るまで待つ。
export async function startGui(dir, { port = 0, env } = {}) {
  const { url, stop } = launch(['--project', dir, '--port', String(port), '--no-open'], { env });
  return { base: await url, stop };
}

export const stopGuis = () => Promise.all([...running].map((stop) => stop()));
