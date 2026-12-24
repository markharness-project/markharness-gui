// 確認待ちの要素ごとに、確認したときの内容と今の内容の差分を作る。
// 直近のコミットとは比べない。確認のあとで2回以上変わった要素で、見ていない変更まで記録させてしまうため。
// 1. reviewed の fingerprint を yml に書き込んだコミット R を、git log -S で探す（YAML は読まない）。
// 2. R と、そのあと比べる値のファイルを変えたコミットの親を、古い順に候補にする。
// 3. 候補を一時ディレクトリの複製に取り出して status --json を呼び、項目ごとに、current の fingerprint が
//    今の reviewed と同じ版を、その項目の基準にする。一致の判定は markharness がしたもので、GUI は計算しない。
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, readStatus } from './status.mjs';
import { causesOf } from '../../public/causes.js';

const MAX_CANDIDATES = 6;
const FINGERPRINT = /^[0-9a-f]{64}$/;
const fingerprints = (v) => (typeof v === 'string' ? (FINGERPRINT.test(v) ? [v] : []) : v && typeof v === 'object' ? Object.values(v).flatMap(fingerprints) : []);
const lines = (xs) => xs.map((x) => `${x}\n`).join('');
const targetsOf = (b) => (b?.targets ?? []).map(({ path, keyword }) => `${path}#${keyword}`);

// 項目ごとに、その版の current が今の reviewed と同じか。
function sameAsReviewed(cur, rev, key) {
  if (key.startsWith('statement:')) return cur.requirements?.[key.slice(10)] === rev.requirements?.[key.slice(10)];
  if (key.startsWith('file:')) {
    const path = key.slice(5), fp = (b) => b?.targets?.find((t) => t.path === path)?.fingerprint;
    return !!fp(rev.binding) && fp(cur.binding) === fp(rev.binding);
  }
  const same = {
    description: () => cur.description === rev.description,
    feature_description: () => cur.feature_description === rev.feature_description,
    satisfies: () => Object.keys(cur.requirements ?? {}).sort().join() === Object.keys(rev.requirements ?? {}).sort().join(),
    authored_by: () => cur.authored_by === rev.authored_by,
    steps: () => cur.case_revision === rev.case_revision,
    results: () => cur.case_revision === rev.case_revision,
    feature: () => cur.feature_uid === rev.feature_uid,
    mode: () => (cur.binding?.mode ?? null) === (rev.binding?.mode ?? null),
    targets: () => targetsOf(cur.binding).join() === targetsOf(rev.binding).join(),
  }[key];
  return same();
}

export function parseHunks(out) {
  const hunks = [];
  let h = null, a = 0, b = 0;
  for (const line of out.split('\n')) {
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (m) { h = { header: line, lines: [] }; hunks.push(h); a = +m[1]; b = +m[2]; continue; }
    if (!h) continue;
    if (line[0] === ' ') h.lines.push({ t: ' ', a: a++, b: b++, text: line.slice(1) });
    else if (line[0] === '-') h.lines.push({ t: '-', a: a++, b: null, text: line.slice(1) });
    else if (line[0] === '+') h.lines.push({ t: '+', a: null, b: b++, text: line.slice(1) });
  }
  return hunks;
}

export function createHistory({ project, bin }) {
  const tmp = mkdtempSync(join(tmpdir(), 'mhgui-history-'));
  const clone = join(tmp, 'clone');
  let chain = Promise.resolve();
  const serial = (fn) => (chain = chain.then(fn, fn));
  const statuses = new Map();
  const diffs = new Map();
  let diffCount = 0;

  const git = async (args, cwd = project) => {
    const r = await run('git', args, cwd);
    return r.exitCode === 0 ? r.stdout : null;
  };

  // 版ごとの status --json。版の中身は変わらないので、一度呼べばサーバーが止まるまで使い回す。
  // 読めなかった版は { error } を返す。古い版の .markharness/ を今の markharness が拒むと、構造エラーになる。
  const statusAt = (rev) => {
    if (!statuses.has(rev)) statuses.set(rev, serial(async () => {
      if (!existsSync(clone) && (await git(['clone', '-q', '--shared', '--no-checkout', project, clone], tmp)) === null) return { error: { message: 'git clone に失敗しました' } };
      if ((await git(['checkout', '-q', '--force', rev], clone)) === null) return { error: { message: 'git checkout に失敗しました' } };
      const { json, failure } = await readStatus(bin, clone);
      if (failure) return { error: { message: `終了コード ${failure.exitCode}: ${failure.message.trim()}` } };
      if (json.errors?.length) return { error: { errors: json.errors.length, path: json.errors[0].path, message: json.errors[0].message } };
      return { json };
    }));
    return statuses.get(rev);
  };

  const fileAt = async (rev, path) => (rev ? git(['show', `${rev}:${path}`]) : (() => { try { return readFileSync(join(project, path), 'utf8'); } catch { return null; } })());

  // 項目の値を、差分に出す文にする。要素の内容は status --json から取り、検証先の中身だけをファイルから読む。
  async function valueOf(json, uid, key, rev) {
    const all = [...json.requirements, ...json.features, ...json.scenarios];
    const byUid = new Map(all.map((e) => [e.uid, e]));
    const e = byUid.get(uid);
    const id = (u) => byUid.get(u)?.id ?? u;
    if (key.startsWith('statement:')) return byUid.get(key.slice(10))?.statement ?? '';
    if (key.startsWith('file:')) return (await fileAt(rev, key.slice(5))) ?? '';
    return {
      description: () => e.description,
      feature_description: () => byUid.get(e.feature)?.description ?? '',
      satisfies: () => lines(e.satisfies.map(id)),
      authored_by: () => lines([e.authored_by]),
      steps: () => lines(e.expanded_steps.map((s) => s.text)),
      results: () => lines(e.results),
      feature: () => lines([id(e.feature)]),
      mode: () => lines([e.binding?.mode ?? 'なし']),
      targets: () => lines(targetsOf(e.binding)),
    }[key]();
  }

  async function hunksOf(before, after) {
    const n = ++diffCount, a = join(tmp, `${n}.a`), b = join(tmp, `${n}.b`);
    writeFileSync(a, before);
    writeFileSync(b, after);
    const r = await run('git', ['diff', '--no-index', '--no-color', '--no-ext-diff', '-U3', a, b], tmp);
    rmSync(a, { force: true });
    rmSync(b, { force: true });
    return parseHunks(r.stdout);
  }

  // 確認を記録したコミットと、項目ごとの基準の版を探す。
  async function findBases(snap, el, keys) {
    const fps = fingerprints(el.reviewed);
    const committed = (await git(['show', `HEAD:${el.path}`])) ?? '';
    if (!fps.every((f) => committed.includes(f))) return { base: 'uncommitted', at: {} };
    const found = [];
    for (const f of new Set(fps)) {
      const c = (await git(['log', '-1', '--format=%H', `-S${f}`, '--', el.path]))?.trim();
      if (!c) return { base: 'not_in_history', at: {} };
      found.push(c);
    }
    const review = (await git(['rev-list', '--no-walk=sorted', ...new Set(found)])).trim().split('\n')[0];
    const paths = relevantPaths(snap, el);
    const touched = ((await git(['rev-list', '--topo-order', '--reverse', '--ancestry-path', '--full-history', `${review}..HEAD`, '--', ...paths])) ?? '').split('\n').filter(Boolean);
    const candidates = [review];
    for (const t of touched) {
      if (candidates.length >= MAX_CANDIDATES) break;
      for (const p of ((await git(['rev-list', '--parents', '-1', t])) ?? '').trim().split(' ').slice(1)) {
        if (await run('git', ['merge-base', '--is-ancestor', review, p], project).then((r) => r.exitCode === 0) && !candidates.includes(p)) { candidates.push(p); break; }
      }
    }
    const at = {};
    const unreadable = [];
    for (const c of candidates) {
      if (keys.every((k) => at[k])) break;
      const { json, error } = await statusAt(c);
      if (error) { unreadable.push({ at: c.slice(0, 7), ...error }); continue; }
      const then = [...json.features, ...json.scenarios].find((x) => x.uid === el.uid);
      if (!then) continue;
      for (const k of keys) if (!at[k] && sameAsReviewed(then.current, el.reviewed, k)) at[k] = { rev: c, json };
    }
    // 一致する版が無く、読めなかった候補があれば、確認したときの内容はその版にあったかもしれない。
    const base = keys.every((k) => at[k]) ? 'found' : unreadable.length ? 'unreadable' : 'not_in_history';
    return { base, at, unreadable: base === 'unreadable' ? unreadable : [] };
  }

  function relevantPaths(json, el) {
    const all = [...json.features, ...json.scenarios];
    const f = el.feature ? all.find((x) => x.uid === el.feature) : el;
    const reqs = json.requirements.filter((r) => (f?.satisfies ?? []).includes(r.uid));
    return [el.path, f?.path, el.binding?.path, ...(el.binding?.targets ?? []).map((t) => t.path), ...reqs.map((r) => r.path), ...(reqs.some((r) => r.source) ? [':(glob)**/*.sdoc'] : [])].filter(Boolean);
  }

  async function compute(snap, el) {
    const keys = causesOf(el).flatMap((c) => c.keys);
    const isNew = !el.reviewed;
    const { base, at, unreadable = [] } = isNew ? { base: 'new', at: {} } : await findBases(snap, el, keys);
    const fields = [];
    for (const key of [...new Set(keys)]) {
      const after = await valueOf(snap, el.uid, key, null);
      const from = at[key];
      const before = isNew ? '' : from ? await valueOf(from.json, el.uid, key, from.rev) : null;
      if (before !== null && before === after) continue;
      fields.push({ key, at: from?.rev.slice(0, 7) ?? null, hunks: before === null ? null : await hunksOf(before, after), text: before === null ? after : null });
    }
    return { uid: el.uid, base, unreadable, fields };
  }

  return {
    // key は要素の印の鍵。内容が変われば鍵も変わるので、鍵ごとに覚える。
    diffOf(snap, el, key) {
      const k = `${el.uid}:${key}`;
      if (!diffs.has(k)) diffs.set(k, compute(snap, el).catch((e) => { diffs.delete(k); throw e; }));
      return diffs.get(k);
    },
    close: () => serial(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })),
  };
}
