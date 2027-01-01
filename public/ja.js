// 日本語の文言。en.js と同じ形にする。値を埋める文言は、関数にする。
const structureErrors = (n) => `構造エラー ${n} 件`;
const noBase = (why) => `${why}ため、確認したときの内容が分かりません。今の内容だけを表示しています。Viewed を付けると、確認したときの内容と比べずに記録します。`;
const codeOf = (p) => p.code ?? 'なし';

export const ja = {
  locale: 'ja-JP',
  comma: '、',
  none: 'なし',
  kinds: { requirement: '要求', feature: '機能', scenario: 'Scenario', binding: 'Binding' },
  marks: {
    unreviewed: '未確認', suspect: '要再確認', dangling: '宙づり', unguaranteed: '保証なし', binding_stale: 'Binding 古い',
    unsatisfied: '未充足', accepted_with_unknowns: '未解決の疑問あり',
  },
  // 札の説明。s は判定状態、name は UID を表示 ID に直す関数。
  details: {
    statement: (s, name) => `要求 ${name(s.requirement)} の本文が、確認時と違う`,
    feature_description: () => '機能の説明が、確認時と違う',
    dangling: (s, name) => `要求 ${name(s.requirement)} が rejected か、存在しない`,
    no_scenario: () => 'Scenario が無い',
    undeclared: (s, name) => `Scenario ${name(s.scenario)} に検証手段の宣言が無い`,
    not_reviewed: () => '確認したことがない',
    case_revision: () => '展開後の手順か期待結果が、確認時と違う',
    feature: () => '所属する機能が、確認時と違う',
    authored_by: () => 'authored_by が、確認時と違う',
    verification: (s) => `検証手段の種別が、確認時の ${s.reviewed} から ${s.now} に変わった`,
    targets: () => '検証先が、確認時と違う',
    content: (s) => `検証先 ${s.path} の内容が、確認時と違う`,
    not_regular_file: (s) => `${s.path}#${s.keyword}: ファイルが無い`,
    keyword_not_found: (s) => `${s.path}#${s.keyword}: キーワードが見つからない`,
  },
  missing: (uid) => `${uid}（存在しない）`,

  // サーバーが返す Problem（src/problem.rs）の kind ごとの文。
  problems: {
    status_failed: (p) => `markharness status --json が失敗しました（終了コード ${codeOf(p)}）\n${p.why}`,
    status_unreadable: (p) => `markharness status --json の出力を読めません: ${p.why}`,
    unknown_format: (p) => `この markharness の出力の版（format_version: ${p.version ?? 'なし'}）に、GUI は対応していません。対応する版は ${p.supported} です。${p.version === null ? 'markharness を v0.3.0 以降に上げてください。' : ''}`,
    structure_errors: (p) => `${structureErrors(p.errors)}（${p.path}: ${p.message}）`,
    git_failed: (p) => `${p.command} に失敗しました`,
    recording_aborted: () => '記録の途中で失敗しました',
  },
  failures: { status_failed: (p) => `失敗 (終了コード ${codeOf(p)})`, status_unreadable: () => '読めない出力', unknown_format: () => '対応していない版' },

  // 画面の上部と、読み込み
  attention: '確認待ち',
  graph: '関係グラフ',
  firstLoading: '読み込み中です。status と StrictDoc の読み取りに数秒かかります。',
  loading: '読み込み中です。',
  loadFailed: (why) => `読み込みに失敗しました\n${why}`,
  loadedAt: (time) => `読み込み ${time}`,
  reload: '再読み込み',
  unknownVersion: '不明',
  statusOk: '取得済み',
  structureErrors,
  structureError: '構造エラー',
  counts: (r, f, s, b) => `要求 ${r}・機能 ${f}・Scenario ${s}・Binding ${b}`,

  // 記録
  review: '確認する',
  reviewNote: '確認者名は渡しません。CLI が git の user.name を使って記録します。',
  recording: '記録待ち',
  recordingCount: (n) => `記録待ち ${n} 件`,
  recordingNow: '記録中です',
  lastRecorded: '直近 1 件を記録しました',
  outcomes: { changed: '見たあとで変わったので記録しなかった', gone: '確認待ちでなくなっていたので記録しなかった', failed: '記録に失敗した' },
  recorded: (n) => `${n} 件を記録しました。`,
  // skipped は、[結果, 件数] の並び。
  notRecordedItems(skipped) { return `記録しなかった要素: ${skipped.map(([o, n]) => `${this.outcomes[o]} ${n} 件`).join('、')}。`; },
  notRecorded: '確認を記録しませんでした',
  blockedByStructureErrors: '構造エラーがあるため、記録しませんでした。',
  noResult: (why) => `確認の結果を受け取れませんでした。サーバーが止まっていないか確かめ、再読み込みしてください。\n${why}`,
  marksRemoved: (n) => `確認待ちでなくなった ${n} 件の印を外しました。`,

  // 確認待ちの画面
  viewedNote: 'Viewed は見た印だけで、記録はしません。印を付けた要素だけを、上のボタンでまとめて確認として記録します。確認者名は CLI が git の user.name を使います。',
  viewedCount: (n, all) => `Viewed ${n} / ${all} 件`,
  reviewViewed: (n) => `Viewed の ${n} 件を確認する`,
  filter: 'ID・ファイルで絞り込む',
  nothingWaiting: '確認待ちはありません。',
  changedAfterView: '見たあとで変わった',
  expand: (id) => `${id} を開く`,
  collapse: (id) => `${id} を畳む`,
  toCardTop: 'このカードの先頭へ',
  graphLink: '近傍のグラフを重ねて表示（Ctrl+クリックで関係グラフの画面へ）',
  causes: {
    statement: '要求の本文', feature_content: '機能の内容', feature_description: '機能の説明', case: '手順と期待結果', feature: '所属する機能',
    authored_by: '書き手', verification: '検証手段', targets: '検証先', content: '検証先の内容', new: '新規',
  },
  blocked: {
    target_not_found: '検証先のファイルかキーワードが見つからないため、記録できません。',
    requirement_missing: '満たす要求が存在しないため、記録できません。',
  },

  // 差分
  loadingDiff: '差分を読み込んでいます。確認したときの版を取り出すので、最初は数秒から数十秒かかります。',
  noChange: '比べる項目に違いはありません。',
  newBase: '新規（全体を追加として表示）',
  baseAt: (rev) => `確認したときの版 ${rev}`,
  noBase: {
    uncommitted: noBase('確認の記録がまだコミットされていない'),
    not_in_history: noBase('確認したときの内容が、履歴のどの版にも見つからない'),
    unreadable: `${noBase('確認したときの内容がありそうな版を、今の markharness では読めない')}読めなかった版：`,
  },
  fields: {
    description: '機能の説明', feature_description: '機能の説明', satisfies: '満たす要求', authored_by: '書き手（authored_by）',
    steps: '展開後の手順', results: '期待結果', feature: '所属する機能', mode: '検証手段', targets: '検証先',
  },
  statementOf: (id, title) => `要求 ${id}${title ? `（${title}）` : ' '}の本文`,
  contentOf: (path) => `検証先 ${path}`,

  // 要素の詳細
  notFound: '見つかりません',
  state: '状態',
  noMarks: '札なし',
  origin: '由来',
  statement: '本文',
  unknowns: '未解決の疑問',
  satisfiedBy: 'この要求を満たす機能',
  authoredBy: '作成',
  description: '説明',
  satisfies: '満たす要求',
  recordedReview: '記録された確認',
  steps: '手順',
  procedure: (id) => `（共通手順 ${id}）`,
  results: '期待結果',
  showNeighborhood: 'この要素の近傍を表示',
  close: '閉じる',
  closeDetails: '詳細を閉じる',

  // 関係グラフの画面
  focus: '焦点',
  all: '（全体）',
  clearNeighborhood: '近傍を解除',
  graphNote: '要素を選ぶと、その近傍だけを描きます。点線の枠と右端の札が確認待ちの要素です。押すと右に詳細を開き、そこで確認することができます。開いている間は、その要素から上流（要求）と下流（Binding）へつながる要素を青で示し、つながらない要素を薄くします。',
  waitingSuffix: (n) => `（確認待ち ${n}）`,
  columnHead: (kind, n, waiting) => `${kind} (${n}${waiting ? `、確認待ち ${waiting}` : ''})`,
  nodeTitle: (label, note) => `${label}（${note}）`,
  todoSeparator: '・',
  manual: '手動',
  upstream: '選んだ要素の上流',
  requirementCount: (n) => `要求 ${n}件`,
  neighborhood: '近傍',
  neighborhoodOf: (el) => `${el} の近傍`,
  openGraph: '関係グラフで開く ↗',
  closeGraph: 'グラフを閉じる',
};
