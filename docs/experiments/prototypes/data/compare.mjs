// 実験2: status の件数を、(A) CLI 出力のパースと (B) ファイル直接読み+再実装 で求め、比べる。
// usage: node compare.mjs <projectRoot> <markharness.exe> <strictdoc index.json>
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import YAML from 'yaml';

const [root, mh, sdJson] = process.argv.slice(2);

// ---- A: parse CLI
let t = Date.now();
const out = execFileSync(mh, ['status'], { cwd: root, encoding: 'utf8' });
const tA = Date.now() - t;
const A = { unreviewed: new Set(), suspect: new Set() };
for (const line of out.split(/\r?\n/)) {
  const m = line.match(/^\s+(feature|scenario) (\S+).*?\[([0-9A-Z]{26})\]: (.*)$/);
  if (!m) continue;
  if (/\bunreviewed\b/.test(m[4])) A.unreviewed.add(m[3]);
  if (/\bsuspect\b/.test(m[4])) A.suspect.add(m[3]);
}

// ---- B: direct read
t = Date.now();
const sha = (s) => createHash('sha256').update(s).digest('hex');
const ofText = (s) => sha(s.replaceAll('\r\n', '\n'));
const caseRevision = (steps, results) => sha(JSON.stringify({ steps, results })); // NB: JSON.stringify escapes differ for some control chars
const base = join(root, '.markharness');
const y = (p) => YAML.parse(readFileSync(p, 'utf8'));
const byMid = {};
(function walk(v) {
  if (Array.isArray(v)) return v.forEach(walk);
  if (v && typeof v === 'object') {
    if (v._NODE_TYPE === 'REQUIREMENT' && typeof v.STATEMENT === 'string' && v.MID) byMid[v.MID] = v.STATEMENT;
    Object.values(v).forEach(walk);
  }
})(JSON.parse(readFileSync(sdJson, 'utf8')));
const reqs = {};
for (const f of readdirSync(join(base, 'requirements')).filter((f) => f.endsWith('.yml'))) {
  const r = y(join(base, 'requirements', f));
  reqs[r.uid] = r.statement ?? byMid[r.source?.mid];
}
const B = { unreviewed: new Set(), suspect: new Set() };
for (const dir of readdirSync(join(base, 'features'))) {
  const fp = join(base, 'features', dir, 'feature.yml');
  if (!existsSync(fp)) continue;
  const f = y(fp);
  const r = f.reviewed;
  const sat = [...f.satisfies].sort().join();
  if (!r || r.description !== ofText(f.description) || r.authored_by !== f.authored_by || Object.keys(r.requirements).sort().join() !== sat)
    B.unreviewed.add(f.uid);
  if (r && f.satisfies.some((u) => reqs[u] !== undefined && r.requirements[u] && ofText(reqs[u]) !== r.requirements[u])) B.suspect.add(f.uid);
  for (const sf of readdirSync(join(base, 'features', dir)).filter((n) => n.endsWith('.yml') && n !== 'feature.yml')) {
    const s = y(join(base, 'features', dir, sf));
    const steps = s.steps.flatMap((st) => (typeof st === 'string' ? [st] : f.procedures[st.use.trim()]));
    const sr = s.reviewed;
    if (!sr || caseRevision(steps, s.results) !== sr.case_revision || sr.feature_uid !== f.uid || sr.authored_by !== s.authored_by)
      B.unreviewed.add(s.uid);
    if (sr && sr.feature_description !== ofText(f.description)) B.suspect.add(s.uid);
  }
}
const tB = Date.now() - t;

const diff = (a, b) => [...a].filter((x) => !b.has(x));
for (const k of ['unreviewed', 'suspect']) {
  console.log(`${k}: A(CLI)=${A[k].size} B(direct)=${B[k].size} onlyA=${diff(A[k], B[k]).length} onlyB=${diff(B[k], A[k]).length}`);
}
console.log(`time: A=${tA}ms (incl. strictdoc export) B=${tB}ms (excl. strictdoc export)`);
