export const TERM = '確認';

export const LABELS = {
  title: 'markharness-gui',
  review: `${TERM}する`,
  recording: '記録待ち',
  attention: `${TERM}待ち`,
  reviewNote: `${TERM}者名は渡しません。CLI が git の user.name を使って記録します。`,
  kinds: { requirement: '要求', feature: '機能', scenario: 'Scenario', binding: 'Binding' },
  viewedNote: `Viewed は見た印だけで、記録はしません。印を付けた要素だけを、上のボタンでまとめて${TERM}として記録します。${TERM}者名は CLI が git の user.name を使います。`,
  filter: 'ID・ファイルで絞り込む',
  loadingDiff: '差分を読み込んでいます。確認したときの版を取り出すので、最初は数秒から数十秒かかります。',
  recordingNow: '記録中です',
  changedAfterView: '見たあとで変わった',
  nothingWaiting: `${TERM}待ちはありません。`,
  noChange: '比べる項目に違いはありません。',
  newBase: '新規（全体を追加として表示）',
  baseAt: '確認したときの版',
  noBase: {
    uncommitted: '確認の記録がまだコミットされていないため、確認したときの内容が分かりません。今の内容だけを表示しています。Viewed を付けると、確認したときの内容と比べずに記録します。',
    not_in_history: '確認したときの内容が、履歴のどの版にも見つからないため、確認したときの内容が分かりません。今の内容だけを表示しています。Viewed を付けると、確認したときの内容と比べずに記録します。',
    unreadable: '確認したときの内容がありそうな版を、今の markharness では読めないため、確認したときの内容が分かりません。今の内容だけを表示しています。Viewed を付けると、確認したときの内容と比べずに記録します。読めなかった版：',
  },
  fields: {
    description: '機能の説明', feature_description: '機能の説明', satisfies: '満たす要求', authored_by: '書き手（authored_by）',
    steps: '展開後の手順', results: '期待結果', feature: '所属する機能', mode: '検証手段', targets: '検証先',
  },
  outcomes: { recorded: '記録した', changed: '見たあとで変わったので記録しなかった', gone: `${TERM}待ちでなくなっていたので記録しなかった`, failed: '記録に失敗した' },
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
