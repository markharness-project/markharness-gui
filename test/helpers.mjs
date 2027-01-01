import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stringify } from 'yaml';

export const BIN = process.env.MARKHARNESS_BIN ?? 'markharness';
const UID = '[0-9A-Z]{26}';

export const cli = (dir, ...args) => {
  const r = spawnSync(BIN, args, { cwd: dir, encoding: 'utf8' });
  return { exitCode: r.status, stdout: r.stdout, stderr: r.stderr };
};
export const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });

const must = (dir, ...args) => {
  const r = cli(dir, ...args);
  if (r.exitCode !== 0) throw new Error(`markharness ${args.join(' ')}: 終了コード ${r.exitCode}\n${r.stdout}${r.stderr}`);
  return r;
};
export function apply(dir, input) {
  writeFileSync(join(dir, 'input.yml'), stringify(input));
  must(dir, 'apply', 'input.yml');
  rmSync(join(dir, 'input.yml'));
}
export const elements = (dir) => { const j = JSON.parse(must(dir, 'status', '--json').stdout); return [...j.requirements, ...j.features, ...j.scenarios]; };
export const uidOf = (dir, id) => elements(dir).find((e) => e.id === id).uid;

const reportScenario = (i) => {
  const n = String(i).padStart(2, '0');
  const conditions = Array.from({ length: 8 }, (_, k) => `条件 ${k + 1} を選ぶ`);
  const results = Array.from({ length: 4 }, (_, k) => `レポート ${n} の欄 ${k + 1} が表示される`);
  return { id: `report-${n}`, title: `レポート ${n}`, authored_by: 'ai', steps: [{ use: 'prepare-data' }, ...conditions, `レポート ${n} を出す`], results };
};

// テストのデータ。宣言を markharness のコマンドに通して作る。
// - login: 共通手順を使う Scenario。要求の本文を確認の後に変えたので、機能は要再確認。login-ng と logout には Binding が無い。
// - report: Scenario の数は、関係グラフが縦にスクロールするだけある。Scenario は長く、パネルの本文が縦にスクロールする。2つの要求を満たすので、関係グラフで要求が重なる。21〜40 は確認の後に足したので、未確認。report-02 の Binding は手動、ほかは自動。
// Binding は確認の前に宣言する。確認の後に宣言すると、検証手段が確認時と違うので、その Scenario は未確認になる。
// 確認を記録したところで1回コミットし、そのあとの変更をもう1回コミットする。確認待ちの差分の基準が、1つ目のコミットになる。
function buildFixture(dir) {
  git(dir, 'init', '--quiet');
  git(dir, 'config', 'user.name', 'gui-test');
  git(dir, 'config', 'user.email', 'gui-test@example.invalid');
  must(dir, 'init');
  apply(dir, {
    requirements: [
      { id: 'req-login', title: 'ログインできる', status: 'accepted', origin: 'fixture', statement: '利用者はログインできる。\n' },
      { id: 'req-report', title: 'レポートを出せる', status: 'accepted', origin: 'fixture', statement: '利用者はレポートを出せる。\n' },
      { id: 'req-audit', title: 'レポートを監査できる', status: 'accepted', origin: 'fixture', statement: '出したレポートは監査できる。\n' },
    ],
    features: [
      {
        id: 'login', title: 'ログイン', authored_by: 'human', description: 'ログインの仕様\n', satisfies: ['req-login'],
        procedures: { 'open-app': ['アプリを開く', 'ログイン画面を表示する'] },
        scenarios: [
          { id: 'login-ok', title: '正しいパスワード', authored_by: 'ai', steps: [{ use: 'open-app' }, '正しいパスワードを入れる'], results: ['ホーム画面が出る'] },
          { id: 'login-ng', title: '誤ったパスワード', authored_by: 'ai', steps: [{ use: 'open-app' }, '誤ったパスワードを入れる'], results: ['エラーが出る'] },
          { id: 'logout', title: 'ログアウト', authored_by: 'human', steps: [{ use: 'open-app' }, '正しいパスワードを入れる', 'ログアウトする'], results: ['ログイン画面に戻る'] },
        ],
      },
      {
        id: 'report', title: 'レポート', authored_by: 'human', description: 'レポートの仕様\n', satisfies: ['req-report', 'req-audit'],
        procedures: { 'prepare-data': ['データを用意する'] },
        scenarios: Array.from({ length: 20 }, (_, i) => reportScenario(i + 1)),
      },
    ],
  });
  mkdirSync(join(dir, 'tests'));
  writeFileSync(join(dir, 'tests', 'login.test.js'), "test('login-ok', () => {});\n");
  writeFileSync(join(dir, 'tests', 'report.test.js'), Array.from({ length: 40 }, (_, i) => `test('report-${String(i + 1).padStart(2, '0')}', () => {});\n`).join(''));
  const bindReports = () => {
    for (const s of elements(dir).filter((e) => /^report-/.test(e.id) && !e.binding)) {
      if (s.id === 'report-02') must(dir, 'bind', s.uid, '--mode', 'manual');
      else must(dir, 'bind', s.uid, '--mode', 'automated', '--target', `tests/report.test.js#${s.id}`);
    }
  };
  must(dir, 'bind', uidOf(dir, 'login-ok'), '--mode', 'automated', '--target', 'tests/login.test.js#login-ok');
  bindReports();
  must(dir, 'review', '--all-unreviewed', '--by', 'fixture');
  git(dir, 'add', '-A');
  git(dir, 'commit', '--quiet', '-m', 'reviewed');
  apply(dir, { features: [{ uid: uidOf(dir, 'report'), scenarios: Array.from({ length: 20 }, (_, i) => reportScenario(i + 21)) }] });
  bindReports();
  apply(dir, { requirements: [{ uid: uidOf(dir, 'req-login'), statement: '利用者はパスワードでログインできる。\n' }] });
  must(dir, 'map');
  git(dir, 'add', '-A');
  git(dir, 'commit', '--quiet', '-m', 'fixture');
}

// テストが使う一時ディレクトリは、GUI のものも含めて、すべて root の下に作る。
let root = null;
export const tempDir = () => mkdtempSync(join(root ??= mkdtempSync(join(tmpdir(), 'mhgui-test-')), 'd-'));
let fixture = null;

// UID は apply のたびに変わるので、データは1回だけ作り、テストには複製を渡す。
export function makeProject(prepare = () => {}) {
  if (!fixture) { fixture = tempDir(); buildFixture(fixture); }
  const dir = tempDir();
  cpSync(fixture, dir, { recursive: true });
  prepare(dir);
  return dir;
}

// GUI を止めても、GUI が起動した git と markharness は少しの間動き続け、ファイルを使っていて消せないことがある。
// 消せるまで呼び直す。
export const cleanup = async () => {
  if (root) await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  root = fixture = null;
};

// 偽の markharness。env を GUI に渡す。返す内容は、set でテストの途中でも変えられる。
// - {}: 本物の出力をそのまま返す。
// - { format: { format_version: 999 } }: 本物の status --json の版だけを替える。{ format: {} } は、版を消す。
// - { status }: status --json の出力として、status を返す。
// - { log }: ほかと組み合わせる。呼ばれた実行ファイルのパスを、1行ずつ log に足す。
export function fakeMarkharness(initial = {}) {
  const file = join(tempDir(), 'fake.json');
  const set = (reply) => writeFileSync(file, JSON.stringify({ real: BIN, ...reply }));
  set(initial);
  const shim = pathToFileURL(join(import.meta.dirname, 'fake-markharness-shim.mjs')).href;
  return { set, env: { MARKHARNESS_BIN: process.execPath, NODE_OPTIONS: `--import=${shim}`, MHGUI_TEST_FAKE: file } };
}

export function bulkReviewTargets(flag, prepare) {
  const dir = makeProject(prepare);
  const r = cli(dir, 'review', flag, '--by', 'oracle');
  const uids = new Set();
  for (const l of r.stdout.split(/\r?\n/)) { const m = new RegExp(`^reviewed \\S+ \\((${UID})\\)`).exec(l); if (m) uids.add(m[1]); }
  for (const l of r.stderr.split(/\r?\n/)) { const m = new RegExp(`^skipped (${UID}):`).exec(l); if (m) uids.add(m[1]); }
  return uids;
}

// status の出力で、その要素自身の行。札が無い要素は並ばないので undefined。
export const statusRow = (stdout, uid) => stdout.split('\n').find((l) => l.includes(`[${uid}]`));

export const uidsWith = (snap, name) =>
  new Set(Object.entries(snap.marks).filter(([, marks]) => marks.some((m) => m.name === name)).map(([u]) => u));

export function diff(a, b) {
  return { onlyGui: [...a].filter((x) => !b.has(x)), onlyOracle: [...b].filter((x) => !a.has(x)) };
}
