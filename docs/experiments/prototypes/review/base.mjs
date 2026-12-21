// 実験 (a)：確認時の版の復元。使い捨て。
// node base.mjs <project> <markharness> > result.json
// 確認待ちの要素ごとに、今の reviewed の fingerprint を yml に書き込んだコミット（基準）を git log -S で探す。
// 基準のコミットで status --json を呼び、その要素の current が今の reviewed と一致するかを見る。
// HEAD~1 でも status --json を呼び、比べる値が基準と同じか（HEAD~1 の diff で足りるか）を見る。
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [project, bin] = process.argv.slice(2);
const git = (args, cwd = project) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 }).trim();
const status = (cwd) => {
  const t = Date.now();
  let out;
  try { out = execFileSync(bin, ['status', '--json'], { cwd, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { out = e.stdout; if (e.status !== 1) return { json: null, ms: Date.now() - t, error: String(e.stderr).slice(0, 200) }; }
  return { json: JSON.parse(out), ms: Date.now() - t };
};
const fps = (v) => (typeof v === 'string' ? (/^[0-9a-f]{64}$/.test(v) ? [v] : []) : v && typeof v === 'object' ? Object.values(v).flatMap(fps) : []);
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const byUid = (json) => new Map([...(json?.features ?? []), ...(json?.scenarios ?? [])].map((e) => [e.uid, e]));


// 原因ごとに比べる値。要素の内容は status --json の出力だけから取る。検証先の中身だけは git から読む。
function compared(json, el, rev) {
  if (!json) return null;
  if (json.errors) return { structure_error: json.errors.map((e) => e.message.slice(0, 120)) };
  const all = byUid(json);
  const reqs = new Map(json.requirements.map((r) => [r.uid, r]));
  const e = all.get(el.uid);
  if (!e) return { missing: true };
  const out = {};
  for (const s of el.states) {
    if (s.state === 'suspect' && s.requirement) out[`statement:${s.requirement}`] = reqs.get(s.requirement)?.statement ?? null;
    if (s.state === 'suspect' && !s.requirement) out.feature_description = all.get(e.feature)?.description ?? null;
    if (s.state === 'unreviewed' && el.feature === undefined) Object.assign(out, { description: e.description, satisfies: e.satisfies, authored_by: e.authored_by });
    if (s.reason === 'not_reviewed') Object.assign(out, { steps: e.expanded_steps.map((x) => x.text), results: e.results });
    if (s.reason === 'case_revision') Object.assign(out, { steps: e.expanded_steps.map((x) => x.text), results: e.results });
    if (s.reason === 'feature') out.feature = e.feature;
    if (s.reason === 'authored_by') out.authored_by = e.authored_by;
    if (s.reason === 'verification') out.mode = e.binding?.mode ?? null;
    if (s.reason === 'targets') out.targets = e.binding?.targets ?? null;
    if (s.reason === 'content') { try { out[`file:${s.path}`] = rev ? git(['show', `${rev}:${s.path}`]) : null; } catch { out[`file:${s.path}`] = null; } }
  }
  return out;
}

const now = status(project);
const waiting = [...byUid(now.json).values()].filter((e) => e.states.some((s) => ['unreviewed', 'suspect'].includes(s.state)));
const head = git(['rev-parse', 'HEAD']);
const order = git(['rev-list', 'HEAD']).split('\n');
const rows = waiting.map((el) => {
  if (!el.reviewed) return { id: el.id, kind: 'new', values: compared(now.json, el, null), states: el.states };
  const keys = fps(el.reviewed);
  const inHead = (() => { try { return git(['show', `HEAD:${el.path}`]); } catch { return ''; } })();
  if (!keys.every((k) => inHead.includes(k))) return { id: el.id, kind: 'uncommitted' };
  const commits = keys.map((k) => git(['log', '-1', '--format=%H', `-S${k}`, '--', el.path])).filter(Boolean);
  if (commits.length !== keys.length) return { id: el.id, kind: 'not_in_history' };
  const base = commits.sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
  return { id: el.id, uid: el.uid, el, states: el.states, kind: 'found', base, ahead: order.indexOf(base) };
});

const tmp = mkdtempSync(join(tmpdir(), 'mh-base-'));
const clone = join(tmp, 'c');
git(['clone', '-q', '--shared', '--no-checkout', project, clone], tmp);
const cache = new Map();
const at = (rev) => {
  if (!cache.has(rev)) { git(['checkout', '-q', '--force', rev], clone); cache.set(rev, status(clone)); }
  return cache.get(rev);
};
const prev = git(['rev-parse', 'HEAD~1']);
// 項目ごとに、その時点の current の fingerprint が今の reviewed と同じか。同じなら、その項目の内容は確認したときと同じ。
function fieldMatches(cur, rev, k) {
  const t = (b) => (b?.targets ?? []).map(({ path, keyword }) => ({ path, keyword }));
  if (k.startsWith('statement:')) return cur.requirements?.[k.slice(10)] === rev.requirements?.[k.slice(10)];
  if (k.startsWith('file:')) return (cur.binding?.targets ?? []).some((x) => x.path === k.slice(5) && rev.binding?.targets?.some((y) => y.path === x.path && y.fingerprint === x.fingerprint));
  return {
    feature_description: () => cur.feature_description === rev.feature_description,
    description: () => cur.description === rev.description,
    satisfies: () => same(Object.keys(cur.requirements ?? {}).sort(), Object.keys(rev.requirements ?? {}).sort()),
    authored_by: () => cur.authored_by === rev.authored_by,
    steps: () => cur.case_revision === rev.case_revision,
    results: () => cur.case_revision === rev.case_revision,
    feature: () => cur.feature_uid === rev.feature_uid,
    mode: () => cur.binding?.mode === rev.binding?.mode,
    targets: () => same(t(cur.binding), t(rev.binding)),
  }[k]();
}
const strip = (r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'by'));
// 比べる値が入るファイル。広めに取っても安全（最初に触れたコミットが早まり、基準が古くなるだけ）。
const relevant = (el) => {
  const all = byUid(now.json);
  const f = el.feature ? all.get(el.feature) : el;
  const reqs = now.json.requirements.filter((r) => (f.satisfies ?? []).includes(r.uid));
  return [el.path, f.path, el.binding?.path, ...(el.binding?.targets ?? []).map((t) => t.path), ...reqs.map((r) => r.path), ...(reqs.some((r) => r.source) ? [':(glob)**/*.sdoc'] : [])].filter(Boolean);
};
for (const r of rows.filter((r) => r.kind === 'found')) {
  // 確認を記録したコミットの子孫だけをたどる。マージの先では、確認の記録を含む側の親を取る。
  const touch = git(['rev-list', '--topo-order', '--reverse', '--ancestry-path', '--full-history', `${r.base}..HEAD`, '--', ...relevant(r.el)]).split('\n').filter(Boolean);
  r.firstTouch = touch[0]?.slice(0, 7) ?? null;
  const isAncestor = (a, b) => { try { execFileSync('git', ['merge-base', '--is-ancestor', a, b], { cwd: project }); return true; } catch { return false; } };
  const parentOf = (c) => git(['rev-list', '--parents', '-1', c]).split(' ').slice(1).find((p) => isAncestor(r.base, p));
  const candidates = [...new Set([r.base, ...touch.map(parentOf).filter(Boolean)])].slice(0, 6);
  const keys = Object.keys(compared(now.json, r.el, null));
  r.fields = {};
  r.tried = [];
  for (const c of candidates) {
    if (keys.every((k) => r.fields[k])) break;
    const st = at(c);
    const be = byUid(st.json).get(r.uid);
    r.tried.push(c.slice(0, 7) + (st.json && !st.json.errors ? '' : '(x)'));
    if (!be) continue;
    for (const k of keys) if (!r.fields[k] && fieldMatches(be.current, r.el.reviewed, k)) r.fields[k] = c;
  }
  const p = compared(at(prev).json, r.el, prev);
  const nowv = compared(now.json, r.el, null);
  r.result = Object.fromEntries(keys.map((k) => {
    const c = r.fields[k];
    if (!c) return [k, 'not_found'];
    const base = compared(at(c).json, r.el, c)[k];
    (r.values ??= {})[k] = { before: base, after: nowv[k] };
    return [k, { at: c.slice(0, 7), changed: !same(base, nowv[k]), headMinus1Same: same(base, p?.[k]) }];
  }));
  r.commitsTouching = touch.length;
}
for (const r of rows) delete r.el;
rmSync(tmp, { recursive: true, force: true });
const timings = [...cache].map(([rev, s]) => ({ rev: rev.slice(0, 7), ms: s.ms, error: s.error ?? null }));
console.log(JSON.stringify({ head: head.slice(0, 7), nowMs: now.ms, rows: rows.map((r) => ({ ...r, base: r.base?.slice(0, 7) })), timings }, null, 1));
