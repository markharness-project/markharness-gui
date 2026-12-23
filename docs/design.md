# 設計

markharness のテスト知識（Requirement → Feature → Scenario → Binding）をブラウザで閲覧し、`markharness review <UID>` で確認を記録する、ローカル単一ユーザー向けの Web アプリ。

## 不変の約束

1. GUI は `.markharness/` に書かない。書き込みは `markharness review <UID>` を子プロセスで呼ぶことだけ。
2. 判定状態と、要素の内容（要求の本文、展開後の手順、期待結果、関係、Binding）は、`markharness status --json` の出力だけから取る。確認したときの内容も、過去の版で `status --json` を呼んで取る。GUI は判定も fingerprint も計算せず、YAML も StrictDoc も読まない。git から中身を読むのは、検証先のファイルだけである。出力の形は markharness の `spec/Formatting.md` の「status --json の出力」で決まる。
3. 対象プロジェクトの中に、何も書かない。過去の版は、OS の一時ディレクトリの `git clone --shared` に取り出す。
4. 確認は「人が見た内容」の記録である。Viewed の印は、要素の鍵（`reviewed` と `current` の組の sha256）に結び付ける。記録の直前に、サーバーが要素ごとに今の鍵と照合し、違う要素だけを記録しない。無関係なファイルが変わっても、ほかの要素の記録は止めない。

## 構成

Node 24 の標準 `http` と素の ES モジュール。実行時の依存は無い（`yaml` はテストのデータを作るときだけ使う）。build の手順は無い。

```
bin/markharness-gui.mjs       引数を読み、サーバーを起動する（境界: 引数の検証はここだけ）
src/server/
  status.mjs                  status --json の実行、判定状態から札を作る処理、要素の鍵（純粋関数）
  snapshot.mjs                status.mjs から Snapshot を組む
  history.mjs                 確認したときの版を探し、項目ごとの差分を作る
  http.mjs                    経路、Host 検査、記録の流し方、静的ファイル
public/                       index.html、app.js、views、graph、labels、style.css
  causes.js                   原因（states）から比べる項目と並び順を引く表。history.mjs も使う
  review.js                   確認待ちの画面（一覧と差分）
  inline.js                   行の中の差分（文字の LCS）
  viewed.js                   Viewed の印（localStorage）
test/                         node:test（札を作る処理の単体、CLI オラクルとの結合、差分の基準、API）
e2e/                          Playwright（完了条件1〜5、確認待ちの端の場合、スクリーンショット）
```

## データの形

```ts
type Uid = string                       // 26文字の ULID
type Snapshot = {
  project: string                       // 絶対パス
  loadedAt: string
  requirements: Requirement[]           // status --json の requirements をそのまま。statement は StrictDoc から引いた本文を含む
  features: Feature[]                   // status --json の features をそのまま
  scenarios: Scenario[]                 // status --json の scenarios をそのまま。expanded_steps と binding を持つ
  marks: Record<Uid, Mark[]>            // 要素ごとの札。states から作る
  viewKeys: Record<Uid, string>         // 機能と Scenario の鍵。reviewed と current を正規化した JSON の sha256
  recording: number                     // GET /api/snapshot だけが付ける。記録を流している途中の件数
  errors: { path: string, message: string }[]       // 構造エラー（終了コード 1）。このとき要素は空
  failure: { exitCode: number, message: string } | null   // 終了コード 2 などの失敗。標準エラーをそのまま入れる
}
type Mark = { name: MarkName, detail: string | null }   // detail は、原因を日本語にした説明
type MarkName = 'unreviewed'|'suspect'|'dangling'|'unguaranteed'|'binding_stale'|'unsatisfied'|'accepted_with_unknowns'

type Diff = {
  key: string                           // 計算したときの要素の鍵
  base: 'found' | 'new' | 'uncommitted' | 'not_in_history' | 'unreadable'
  unreadable: { at: string, errors?: number, path?: string, message: string }[]   // base が unreadable のとき、読めなかった候補と、最初の構造エラーか失敗の理由
  fields: Field[]                       // 比べる項目のうち、値が違うものだけ
}
type Field = {
  key: string                           // 'statement:<Uid>'、'description'、'steps'、'file:<path>' など（public/causes.js）
  at: string | null                     // 基準の版（短い SHA）
  hunks: Hunk[] | null                  // git diff --no-index の hunk。基準が無ければ null
  text: string | null                   // 基準が無いときの今の内容
}
type Hunk = { header: string, lines: { t: ' ' | '-' | '+', a: number | null, b: number | null, text: string }[] }
```

### 確認したときの版

1. 要素の `reviewed` にある fingerprint ごとに、`git log -1 -S<fingerprint> -- <要素の yml>` で、その値を書き込んだコミットを探す。いちばん新しいものが、確認を記録したコミット R である。`HEAD` の yml にどれかが無ければ `uncommitted`、履歴に無ければ `not_in_history`。
2. R から HEAD までに、比べる値のファイルを変えたコミットを `git rev-list --ancestry-path` で並べる。候補は R と、それらのコミットの親（R を含む側）で、古い順に最大 6 つ。
3. 候補で `status --json` を呼び、項目ごとに、その版の `current` の fingerprint が今の `reviewed` と同じなら、その版を項目の基準にする。fingerprint が同じなので、内容は確認したときと同じである。どの候補でも一致しない項目があるとき、読めなかった候補（今の markharness が古い版の `.markharness/` を構造エラーとして拒む、など）があれば `unreadable`、無ければ `not_in_history`。
4. 版ごとの `status --json` と、鍵ごとの差分は、サーバーが止まるまで覚える。

札の名前、画面の文言、確認できるかどうかは、`public/labels.js` の1つの表に置く。条件分岐を画面ごとに書かない。

### 判定状態から札を作る

`states` の1つ1つが、札の1つの原因になる。同じ状態の原因が複数あれば（たとえば2つの要求の本文が変わった機能の `suspect`）、札は1つにまとめ、説明を「、」で並べる。説明に出す UID は表示 ID に直す。存在しない要求は、UID の後に「（存在しない）」と書く。

手動の Binding の `targets` は `null` である（ファイルに書けない項目なので、値が無い）。画面では、検証先なしとして扱う。

## HTTP

| 経路 | 動作 |
|---|---|
| `GET /api/snapshot` | 最後に組んだ Snapshot。起動時に1回組む |
| `POST /api/reload` | 組み直す |
| `GET /api/diff/<uid>` | その要素の `Diff`。最初は過去の版を取り出すので、数秒から数十秒かかる |
| `POST /api/review` | 本文 `{ items: { uid, key }[] }`。下の手順で記録し、組み直して `{ results: { uid, outcome, message? }[], snapshot }` を返す。`outcome` は `recorded`、`changed`（鍵が違う）、`gone`（確認待ちでない）、`failed` |

記録の手順。流している間に届いた要求は、次の1回にまとめる。

1. `status --json` を呼び、要素ごとに鍵を照合する。
2. 残った要素を、`markharness review <uid...>` の1回で記録する。
3. 1回が失敗したら（1件の失敗で何も記録されない）、1件ずつ呼び直し、失敗した要素だけを残す。

`127.0.0.1` だけで待ち受ける。`Host` ヘッダーが `127.0.0.1:<port>` か `localhost:<port>` でなければ 403（DNS rebinding 対策）。POST は `X-Markharness-Gui: 1` が無ければ 403（別のページからの送信は、この独自ヘッダーのために事前確認が要り、サーバーが許さないので届かない）。

## 画面

ハッシュで切り替える1ページ。上部に、対象プロジェクト、読み込んだ時刻、再読み込み、出所の注記。

- `#/`（`#/attention`）確認待ち: 最初に開く画面。unreviewed か suspect の機能と Scenario を、左に「機能 → Scenario」のツリーで並べ、右に要素ごとの差分を同じ順に縦に並べる。機能は、その機能と中の Scenario のうち最も前の原因の順（`public/causes.js` の表の順）、機能の中の Scenario は原因の種類順。機能そのものが確認待ちでなければ、機能の行は見出しだけになる。Scenario の行は1行（ID と原因の札。ファイルは title と右の差分）にし、機能の行から縦の線と枝でつなぐ。機能の行は太字にし、一覧をスクロールしても上に貼り付く。機能の行には、原因のファイルと「Viewed 済み / 件数」を出す。機能の行は畳める（localStorage に残す）。絞り込みに当たった要素は、機能の行と一緒に出し、畳んだ機能も開いて見せる。差分には行番号、hunk の見出し、文字単位の行内差分を出す。原因の札は、status が返す原因の種類で出す（機能の内容、手順と期待結果など）。差分を読み込んで、確認したときの版と比べられたら、札を実際に違った項目の名前（機能の説明など）に替える。新規と、確認したときの版が分からないときは替えない。要求の本文は statement だけを比べる（`.sdoc` の差分は、ほかの要求や文書の変更を含むため）。上に「Viewed n / m 件」と「Viewed の n 件を確認する」。
  - 差分の見出しの ID を押すと、そのカードを一覧の一番上までスクロールする（GitHub の Files changed のファイル名と同じ）。
  - 「関係グラフ」を押すと、確認待ちの上にモーダルを開き、その要素の近傍を、関係グラフと同じパンくず・グラフ・パネルで出す（Notion のピーク表示と同じ）。URL は変えない。ノードやパンくずを押すと、モーダルの中で選択が変わる。パネルには「確認する」を出さない（記録は Viewed から行う）。「この要素の近傍を表示」と、パネルの「閉じる」も出さない。パネルのリンクが近傍の外の要素を指すときは、関係グラフと同じく、その要素を焦点にし直す。「グラフを閉じる」、Esc、外側のクリックで閉じ、確認待ちはそのまま残る。
  - モーダルの見出しの「関係グラフで開く ↗」と、「関係グラフ」の Ctrl+クリックは、関係グラフの画面に移る（`#/graph?focus=<UID>&sel=<UID>`）。戻ると、印、読み込んだ差分、カードの開閉、一覧のスクロールはそのまま残る。
  - カードは見出しの左の矢印（▶ / ▼）だけで開閉する。見出しのほかの場所を押しても開閉しない。ID、「関係グラフ」、矢印は、重ねるとその部品だけ色が変わる。
  - Viewed は印を付けて差分を畳むだけで、記録しない。印は localStorage に、プロジェクトのパスごとに置く。
  - 読み込むたびに、印の鍵を今の鍵と比べる。違えば印を外し、「見たあとで変わった」と出す（もう一度 Viewed を付けるまで）。確認待ちでなくなった要素の印は外し、件数を一度だけ知らせる。
  - 確認したことがない要素は、全体を追加として出す。確認したときの内容が分からないとき（`uncommitted`、`not_in_history`、`unreadable`）は、今の内容を全文出し、その理由と「比べずに記録する」ことを示す。`unreadable` では、読めなかった版と、最初の構造エラーも出す。Viewed は付けられる。
  - review が必ず失敗する要素（`binding_stale`、存在しない要求を満たす機能）には、Viewed を出さず理由を書く。
  - 記録を流している間は、ボタンとチェックを止める。そのあいだに開いたページは「記録中です」と出し、終わるまで1秒ごとに読み直す。
- `#/graph` 関係グラフ: 4列の SVG。焦点の要素を選ぶと、その近傍だけを描く。ノードを押すと、右のパネルに詳細を開く（`?focus=` と `?sel=`）。選んでいる間は、グラフの上の1行に、選んだ要素から上流の要求・機能・Scenario を並べる（パンくず）。名前を押すと、選択は変えずに、グラフをそのノードまでスクロールして光らせる。要求が2件以上なら「要求 2件 ▾」に畳み、押したときだけ一覧をグラフの上に重ねて開く。一覧が開いている間、Esc は一覧だけを閉じる。行は折り返さず、収まらない分は末尾を「…」で切る。選んでいないときは、この行を空けておく。行が出入りしてグラフが上下に動かないようにするため。
- `#/el/<UID>`: パネルやグラフの中の要素へのリンク。押したときは横取りしてパネルを開く。新しいタブで開かれたときは `#/graph?focus=<UID>&sel=<UID>` に置き換える。独立した詳細画面は持たない。

## 決めたこと

- 画面の用語は「確認」（GLOSSARY の用語。「承認」は責任者の判断に残す）。`public/labels.js` の `TERM` の1か所で変わる。
- 一括確認（`--all-unreviewed`、`--all-suspect`）は出さない。1件ずつ内容を見て Viewed の印を付け、印の付いた要素だけをまとめて記録する。全件を選ぶ操作や、見ていない要素を記録する操作は出さない。
- 確認者名は `--by` を渡さず、CLI が git の `user.name` を使う。
- 確認待ちを、最後に確認したときの内容と今の内容の差分で見せる。基準は「今の `reviewed` を書き込んだコミット」で、直近のコミットの diff は使わない。markharness は変えない。
- 一覧は「機能 → Scenario」のツリーにし、原因の種類順は機能の並びと機能の中の並びに使う。原因の種類ごとにまとめる形は採らない（要素の2つ目の原因が見出しから外れ、同じ機能が2か所に分かれる。まとめて見る効果も薄い）。
- 記録を流す前に、対象の一覧を出して確かめる手間は入れない。
- 確認したときの内容が分からない要素にも、警告を出したうえで Viewed を付けられる。
- 確認したときの版は、項目ごとに fingerprint が一致する版を探す。直近のコミット（HEAD~1）と比べると、確認のあとに2回以上変わった要素で、見ていない変更まで記録させてしまう。
- 行の中の差分は、自前の文字単位の LCS で作る。git の word-diff は日本語では使えない。差分のライブラリも入れない。
- 記録は `review` をまとめて1回呼び、失敗したときだけ1件ずつ呼び直す。1回の呼び出しは1件の失敗で何も記録しないが、1件ずつでは件数に比例して遅い（1回約 5 秒）。
- Viewed の印は、サーバーではなく localStorage に置く。サーバーを起動し直しても残すため。
- 確認待ちは、全件を縦に並べて Viewed で畳む。1件ずつ送る形は採らない（同じ差分が続くことが見えず、操作も多い）。
- 構成は Node の標準 `http` と素の JS。build の手順と UI のフレームワークは入れない。関係グラフは自作の SVG で、グラフのライブラリは入れない。

## ADR

- [0001 docs には今の実装に当てはまることだけを置く](adr/0001-docs-hold-only-current-implementation.md)
