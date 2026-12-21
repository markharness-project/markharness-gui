// 確認待ちの原因（status --json の states の1つ1つ）を、差分で比べる項目に直す表。
// 配列の順が、確認待ちの一覧の並び順（原因の種類順）になる。サーバー（src/server/history.mjs）も同じ表を使う。
const isFeature = (el) => el.feature === undefined;

export const CAUSES = [
  { id: 'statement', label: '要求の本文', match: (s) => s.state === 'suspect' && !!s.requirement, keys: (s) => [`statement:${s.requirement}`] },
  { id: 'feature_content', label: '機能の内容', match: (s, el) => s.state === 'unreviewed' && isFeature(el) && !!el.reviewed, keys: () => ['description', 'satisfies', 'authored_by'] },
  { id: 'feature_description', label: '機能の説明', match: (s, el) => s.state === 'suspect' && !s.requirement && !isFeature(el), keys: () => ['feature_description'] },
  { id: 'case', label: '手順と期待結果', match: (s) => s.reason === 'case_revision', keys: () => ['steps', 'results'] },
  { id: 'feature', label: '所属する機能', match: (s) => s.reason === 'feature', keys: () => ['feature'] },
  { id: 'authored_by', label: '書き手', match: (s) => s.reason === 'authored_by', keys: () => ['authored_by'] },
  { id: 'verification', label: '検証手段', match: (s) => s.reason === 'verification', keys: () => ['mode'] },
  { id: 'targets', label: '検証先', match: (s) => s.reason === 'targets', keys: () => ['targets'] },
  { id: 'content', label: '検証先の内容', match: (s) => s.reason === 'content', keys: (s) => [`file:${s.path}`] },
  { id: 'new', label: '新規', match: (s, el) => s.reason === 'not_reviewed' || (s.state === 'unreviewed' && isFeature(el) && !el.reviewed), keys: (s, el) => (isFeature(el) ? ['description', 'satisfies'] : ['steps', 'results']) },
];

export const isWaiting = (el) => el.states.some((s) => s.state === 'unreviewed' || s.state === 'suspect');

// 要素の原因を、表の順に重複なく並べる。
export function causesOf(el) {
  const out = [];
  for (const c of CAUSES) {
    const keys = el.states.filter((s) => c.match(s, el)).flatMap((s) => c.keys(s, el));
    if (keys.length) out.push({ id: c.id, label: c.label, keys: [...new Set(keys)] });
  }
  return out;
}

export const rankOf = (el) => CAUSES.findIndex((c) => el.states.some((s) => c.match(s, el)));

// review が必ず失敗するので、Viewed を付けさせない理由。付けられるなら null。
export function blockedReason(el, has) {
  if (el.states.some((s) => s.state === 'binding_stale')) return '検証先のファイルかキーワードが見つからないため、記録できません。';
  if (el.states.some((s) => s.state === 'dangling' && !has(s.requirement))) return '満たす要求が存在しないため、記録できません。';
  return null;
}
