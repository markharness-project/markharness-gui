import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const REPO = process.env.MARKHARNESS_REPO ?? 'C:/Users/papa/work/markharness';
export const BIN = process.env.MARKHARNESS_BIN ?? join(REPO, 'target/release/markharness.exe');
const UID = '[0-9A-Z]{26}';

const made = [];
// 本物のリポジトリは読むだけ。作業は OS の一時ディレクトリに clone したものにする。
export function cloneRepo(prepare = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mhgui-clone-'));
  execFileSync('git', ['clone', '--quiet', REPO, dir]);
  made.push(dir);
  prepare(dir);
  return dir;
}
// .git の read-only なファイルで rmSync が EPERM になる Windows では、rmdir に任せる。
const remove = (d) => {
  try { rmSync(d, { recursive: true, force: true, maxRetries: 3 }); }
  catch { if (process.platform === 'win32') spawnSync('cmd', ['/c', 'rmdir', '/s', '/q', d]); }
};
export const cleanup = () => made.splice(0).forEach(remove);

export const cli = (dir, ...args) => {
  const r = spawnSync(BIN, args, { cwd: dir, encoding: 'utf8' });
  return { exitCode: r.status, stdout: r.stdout, stderr: r.stderr };
};
export const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });

// 新しい clone で一括 review を実行し、「review の対象になった UID」の集合を返す。
export function oracle(flag, prepare) {
  const dir = cloneRepo(prepare);
  const r = cli(dir, 'review', flag, '--by', 'oracle');
  const uids = new Set();
  for (const l of r.stdout.split(/\r?\n/)) { const m = new RegExp(`^reviewed \\S+ \\((${UID})\\)`).exec(l); if (m) uids.add(m[1]); }
  for (const l of r.stderr.split(/\r?\n/)) { const m = new RegExp(`^skipped (${UID}):`).exec(l); if (m) uids.add(m[1]); }
  return uids;
}

export const uidsWith = (snap, name) =>
  new Set(Object.entries(snap.status.elements).filter(([, e]) => e.marks.some((m) => m.name === name)).map(([u]) => u));

export function diff(a, b) {
  return { onlyGui: [...a].filter((x) => !b.has(x)), onlyOracle: [...b].filter((x) => !a.has(x)) };
}
