// 画面の用語・札の名前・確認できるかどうかを置く、唯一の表。
// 「承認」に変えるなら TERM の1行だけ書き換える。
export const TERM = '確認';

export const LABELS = {
  title: 'markharness-gui',
  review: `${TERM}する`,
  attention: `${TERM}待ち`,
  reviewNote: `${TERM}者名は渡しません。CLI が git の user.name を使って記録します。`,
  kinds: { requirement: '要求', feature: '機能', scenario: 'Scenario', binding: 'Binding' },
};

// reviewable: この札があれば markharness review を呼べる
export const MARKS = {
  unreviewed: { label: `未${TERM}`, reviewable: true },
  suspect: { label: `要再${TERM}`, reviewable: true },
  dangling: { label: '宙づり', reviewable: false },
  unguaranteed: { label: '保証なし', reviewable: false },
  binding_stale: { label: 'Binding 古い', reviewable: false },
};

export const REQUIREMENT_TAGS = {
  unsatisfied: '未充足',
  accepted_with_unknowns: '未解決の疑問あり',
};
