// 実験 (b)：行の中の差分の出し方。使い捨て。
// node diff.mjs <pairs.json> <jsdiff の node_modules の親> <out.html>
// pairs.json は [{ name, a, b }]。a は前、b は後の文。
// 行の hunk は git diff --no-index で作り、変わった行の組の中だけを、方法ごとに比べる。
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [pairsPath, jsdiffDir, out] = process.argv.slice(2);
const pairs = JSON.parse(readFileSync(pairsPath, 'utf8'));
const jsdiff = createRequire(join(jsdiffDir, 'x.js'))('diff');
const tmp = mkdtempSync(join(tmpdir(), 'mh-diff-'));
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function gitDiff(a, b, extra = []) {
  writeFileSync(join(tmp, 'a'), a);
  writeFileSync(join(tmp, 'b'), b);
  try { execFileSync('git', ['diff', '--no-index', '--no-color', ...extra, 'a', 'b'], { cwd: tmp, encoding: 'utf8' }); return ''; }
  catch (e) { return e.stdout; }
}

// 自前：文字の LCS。変わった行の組だけに使うので、行の長さの積で足りる。
function lcsRuns(a, b) {
  const A = [...a], B = [...b];
  const dp = Array.from({ length: A.length + 1 }, () => new Uint32Array(B.length + 1));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const runs = [];
  const push = (t, s) => (runs.at(-1)?.t === t ? (runs.at(-1).s += s) : runs.push({ t, s }));
  let i = 0, j = 0;
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) { push('=', A[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) push('-', A[i++]);
    else push('+', B[j++]);
  }
  while (i < A.length) push('-', A[i++]);
  while (j < B.length) push('+', B[j++]);
  return runs;
}
const runsHtml = (runs) => runs.map((r) => (r.t === '=' ? esc(r.s) : `<${r.t === '-' ? 'del' : 'ins'}>${esc(r.s)}</${r.t === '-' ? 'del' : 'ins'}>`)).join('');
const jsRuns = (parts) => parts.map((p) => ({ t: p.added ? '+' : p.removed ? '-' : '=', s: p.value }));

// git の hunk から、消えた行と足された行の組を取る（hunk の中で順に組にする）。
function linePairs(a, b) {
  const lines = gitDiff(a, b, ['-U0']).split('\n').filter((l) => /^[-+][^-+]|^[-+]$/.test(l));
  const minus = lines.filter((l) => l[0] === '-').map((l) => l.slice(1));
  const plus = lines.filter((l) => l[0] === '+').map((l) => l.slice(1));
  return { minus, plus, pairs: minus.map((m, k) => [m, plus[k] ?? '']).slice(0, Math.min(minus.length, plus.length)) };
}

function porcelain(text) {
  // --word-diff=porcelain：' ' 同じ、'-' 消えた、'+' 足された、'~' 改行。
  const body = text.split('\n').slice(text.split('\n').findIndex((l) => l.startsWith('@@')) + 1);
  let html = '';
  for (const l of body) {
    if (l.startsWith('@@')) html += '<br>…<br>';
    else if (l === '~') html += '<br>';
    else if (l[0] === '-') html += `<del>${esc(l.slice(1))}</del>`;
    else if (l[0] === '+') html += `<ins>${esc(l.slice(1))}</ins>`;
    else html += esc(l.slice(1));
  }
  return html;
}

const seg = new Intl.Segmenter('ja', { granularity: 'word' });
const methods = {
  'git word-diff（既定：空白で区切る）': (a, b) => porcelain(gitDiff(a, b, ['--word-diff=porcelain', '-U0'])),
  'git word-diff（--word-diff-regex=.：1文字ずつ）': (a, b) => porcelain(gitDiff(a, b, ['--word-diff=porcelain', '--word-diff-regex=.', '-U0'])),
  '自前の文字 LCS（git の行の組の中）': (a, b) => linePairs(a, b).pairs.map(([x, y]) => runsHtml(lcsRuns(x, y))).join('<br>') + linePairs(a, b).plus.slice(linePairs(a, b).pairs.length).map((l) => `<br><ins>${esc(l)}</ins>`).join(''),
  'jsdiff diffChars（git の行の組の中）': (a, b) => linePairs(a, b).pairs.map(([x, y]) => runsHtml(jsRuns(jsdiff.diffChars(x, y)))).join('<br>') + linePairs(a, b).plus.slice(linePairs(a, b).pairs.length).map((l) => `<br><ins>${esc(l)}</ins>`).join(''),
  'jsdiff diffWords + Intl.Segmenter（語の単位）': (a, b) => linePairs(a, b).pairs.map(([x, y]) => runsHtml(jsRuns(jsdiff.diffWords(x, y, { intlSegmenter: seg })))).join('<br>') + linePairs(a, b).plus.slice(linePairs(a, b).pairs.length).map((l) => `<br><ins>${esc(l)}</ins>`).join(''),
};

const time = (fn, n = 20) => { const t = performance.now(); for (let i = 0; i < n; i++) fn(); return +((performance.now() - t) / n).toFixed(2); };
const timings = {};
let html = `<!doctype html><meta charset=utf-8><style>
body{font:14px/1.7 system-ui,"Yu Gothic UI",sans-serif;margin:16px;max-width:1100px}
h2{font-size:15px;margin:20px 0 4px} h3{font-size:13px;color:#555;margin:10px 0 2px;font-weight:600}
.d{border:1px solid #ddd;border-radius:6px;padding:8px 10px;white-space:pre-wrap}
del{background:#ffd7d5;text-decoration:none;color:#82071e} ins{background:#ccffd8;text-decoration:none;color:#055d20}
</style>`;
for (const p of pairs) {
  html += `<h2>${p.name}</h2>`;
  for (const [name, fn] of Object.entries(methods)) {
    html += `<h3>${name}</h3><div class=d>${fn(p.a, p.b)}</div>`;
    (timings[name] ??= {})[p.name] = time(() => fn(p.a, p.b));
  }
}
writeFileSync(out, html);
rmSync(tmp, { recursive: true, force: true });
console.log(JSON.stringify(timings, null, 1));
