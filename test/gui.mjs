import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { BIN, tempDir } from './helpers.mjs';

// 起動する GUI。環境変数 MARKHARNESS_GUI_BIN があれば、それが指す実行ファイルを、無ければ Node 版を起動する。
const NODE_GUI = [process.execPath, join(import.meta.dirname, '..', 'bin', 'markharness-gui.mjs')];
const [command, ...prefix] = process.env.MARKHARNESS_GUI_BIN ? [process.env.MARKHARNESS_GUI_BIN] : NODE_GUI;

const running = new Set();

// GUI を別プロセスで起動し、標準出力に URL が出るまで待つ。
export async function startGui(dir, { port = 0, env = {} } = {}) {
  const tmp = tempDir();
  const p = spawn(command, [...prefix, '--project', dir, '--port', String(port), '--no-open'], {
    env: { ...process.env, MARKHARNESS_BIN: BIN, TMPDIR: tmp, TEMP: tmp, TMP: tmp, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stderr = '';
  p.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
  const exited = new Promise((ok) => p.once('error', (e) => ok(e.message)).once('close', (code, signal) => ok(`終了コード ${code ?? signal}`)));
  const stop = async () => { p.kill(); await exited; running.delete(stop); };
  running.add(stop);
  const base = await new Promise((ok, ng) => {
    createInterface({ input: p.stdout }).on('line', (l) => { const m = /http:\/\/127\.0\.0\.1:\d+/.exec(l); if (m) ok(m[0]); });
    exited.then((why) => ng(new Error(`GUI が URL を出さずに終わりました（${command}: ${why}）\n${stderr}`)));
  });
  return { base, stop };
}

export const stopGuis = () => Promise.all([...running].map((stop) => stop()));
