// 出力の形は markharness の spec/Formatting.md の「status --json の出力」。
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

export function run(cmd, args, cwd) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, windowsHide: true });
    let stdout = '', stderr = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('error', (e) => resolve({ exitCode: -1, stdout, stderr: e.message }));
    p.on('close', (code) => resolve({ exitCode: code, stdout, stderr }));
  });
}

// 読める出力の版（format_version）。markharness は、読む側に、知らない版の出力を拒否するよう求めている。
const FORMAT_VERSION = 0;

const unknownFormat = (version) => ({
  label: '対応していない版',
  message: `この markharness の出力の版（format_version: ${version ?? 'なし'}）に、GUI は対応していません。対応する版は ${FORMAT_VERSION} です。${version === undefined ? 'markharness を v0.2.1 以降に上げてください。' : ''}`,
});

// 終了コード 0 は要素、1 は構造エラー、それ以外は失敗（標準出力は空で、理由は標準エラー）。
export async function readStatus(bin, root) {
  const r = await run(bin, ['status', '--json'], root);
  if (r.exitCode === 0 || r.exitCode === 1) {
    let json;
    try { json = JSON.parse(r.stdout); } catch {}
    if (json) return json.format_version === FORMAT_VERSION ? { json } : { failure: unknownFormat(json.format_version) };
  }
  return { failure: { label: `失敗 (終了コード ${r.exitCode})`, message: `markharness status --json が失敗しました（終了コード ${r.exitCode}）\n${r.stderr || r.stdout}` } };
}

const UNREVIEWED = {
  not_reviewed: () => '確認したことがない',
  case_revision: () => '展開後の手順か期待結果が、確認時と違う',
  feature: () => '所属する機能が、確認時と違う',
  authored_by: () => 'authored_by が、確認時と違う',
  verification: (s) => `検証手段の種別が、確認時の ${s.reviewed} から ${s.now} に変わった`,
  targets: () => '検証先が、確認時と違う',
  content: (s) => `検証先 ${s.path} の内容が、確認時と違う`,
};

// 判定状態の1つを、札の説明の文にする。id は UID を表示 ID に直す。
function detailOf(s, id) {
  if (s.state === 'suspect' && s.requirement) return `要求 ${id(s.requirement)} の本文が、確認時と違う`;
  if (s.state === 'suspect') return '機能の説明が、確認時と違う';
  if (s.state === 'dangling') return `要求 ${id(s.requirement)} が rejected か、存在しない`;
  if (s.state === 'unguaranteed') return s.reason === 'no_scenario' ? 'Scenario が無い' : `Scenario ${id(s.scenario)} に検証手段の宣言が無い`;
  if (s.state === 'unreviewed' && s.reason) return UNREVIEWED[s.reason]?.(s) ?? s.reason;
  if (s.state === 'binding_stale') return `${s.path}#${s.keyword}: ${s.reason === 'not_regular_file' ? 'ファイルが無い' : 'キーワードが見つからない'}`;
  return null;
}

// UID ごとの札。同じ状態の原因が複数あれば、1つの札にまとめ、説明を並べる。
export function marksOf(json) {
  const all = [...json.requirements, ...json.features, ...json.scenarios];
  const ids = new Map(all.map((e) => [e.uid, e.id]));
  const id = (uid) => ids.get(uid) ?? `${uid}（存在しない）`;
  const out = {};
  for (const e of all) {
    const marks = [];
    for (const s of e.states) {
      const detail = detailOf(s, id);
      const m = marks.find((x) => x.name === s.state);
      if (!m) marks.push({ name: s.state, detail });
      else if (detail) m.detail = m.detail ? `${m.detail}、${detail}` : detail;
    }
    out[e.uid] = marks;
  }
  return out;
}

const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);

// 機能と Scenario ごとの印の鍵。確認したときの値（reviewed）と今の値（current）の組で決まるので、
// 判定に使う内容のどれかが変われば、鍵も変わる。Viewed の印と、記録する直前の照合に使う。
export function viewKeysOf(json) {
  const out = {};
  for (const e of [...json.features, ...json.scenarios]) {
    out[e.uid] = createHash('sha256').update(JSON.stringify(canonical({ reviewed: e.reviewed ?? null, current: e.current }))).digest('hex');
  }
  return out;
}
