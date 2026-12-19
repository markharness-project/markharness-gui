export const TERM = '確認';

export const LABELS = {
  title: 'markharness-gui',
  review: `${TERM}する`,
  recording: '記録待ち',
  attention: `${TERM}待ち`,
  reviewNote: `${TERM}者名は渡しません。CLI が git の user.name を使って記録します。`,
  kinds: { requirement: '要求', feature: '機能', scenario: 'Scenario', binding: 'Binding' },
};

export const MARKS = {
  unreviewed: { label: `未${TERM}`, reviewable: true },
  suspect: { label: `要再${TERM}`, reviewable: true },
  dangling: { label: '宙づり', reviewable: false },
  unguaranteed: { label: '保証なし', reviewable: false },
  binding_stale: { label: 'Binding 古い', reviewable: false },
  unsatisfied: { label: '未充足', reviewable: false },
  accepted_with_unknowns: { label: '未解決の疑問あり', reviewable: false },
};
