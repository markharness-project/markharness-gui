// 確認できる札。
export const REVIEWABLE = new Set(['unreviewed', 'suspect']);

// 判定状態の state と reason から、文言の表（details）の鍵を決める。
const keyOf = (s) => ({
  suspect: s.requirement ? 'statement' : 'feature_description',
  dangling: 'dangling',
  unguaranteed: s.reason === 'no_scenario' ? 'no_scenario' : 'undeclared',
  binding_stale: s.reason === 'not_regular_file' ? 'not_regular_file' : 'keyword_not_found',
}[s.state] ?? s.reason);

// 札の説明。1つの札に原因が複数あれば並べる。説明の無い札は空文字。ids は、UID から表示 ID への Map。
export function markDetail(mark, ids, labels) {
  const name = (uid) => ids.get(uid) ?? labels.missing(uid);
  return mark.states.map((s) => labels.details[keyOf(s)]?.(s, name) ?? s.reason).filter(Boolean).join(labels.comma);
}
