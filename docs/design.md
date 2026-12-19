# 設計

markharness のテスト知識（Requirement → Feature → Scenario → Binding）をブラウザで閲覧し、`markharness review <UID>` で確認を記録する、ローカル単一ユーザー向けの Web アプリ。根拠は [experiments.md](experiments.md)、旧GUIとの関係は [legacy-adr-review.md](legacy-adr-review.md)。

## 不変の約束

1. GUI は `.markharness/` に書かない。書き込みは `markharness review <UID>` を子プロセスで呼ぶことだけ。
2. 判定状態と、要素の内容（要求の本文、展開後の手順、期待結果、関係、Binding）は、`markharness status --json` の出力だけから取る。GUI は判定を計算せず、YAML も StrictDoc も読まない。出力の形は markharness の `spec/Formatting.md` の「status --json の出力」で決まる。
3. 対象プロジェクトの中に、何も書かない。
4. 確認は「人が見た内容」の記録である。画面に出した時点の `revision` と今の `revision` が違えば、記録せず 409 を返す。

## 構成

Node 24 の標準 `http` と素の ES モジュール。実行時の依存は無い（`yaml` はテストのデータを作るときだけ使う）。build の手順は無い。

```
bin/markharness-gui.mjs       引数を読み、サーバーを起動する（境界: 引数の検証はここだけ）
src/server/
  project.mjs                 revision の計算
  status.mjs                  status --json の実行と、判定状態から札を作る処理（純粋関数）
  snapshot.mjs                上の2つから Snapshot を組む
  http.mjs                    経路、Host 検査、静的ファイル
public/                       index.html、app.js、views、graph、labels、style.css
test/                         node:test（札を作る処理の単体、CLI オラクルとの結合）
e2e/                          Playwright（完了条件1〜5とスクリーンショット）
```

## データの形

```ts
type Uid = string                       // 26文字の ULID
type Snapshot = {
  project: string                       // 絶対パス
  loadedAt: string
  revision: string                      // .markharness/（generated を除く）と *.sdoc の内容の sha256
  requirements: Requirement[]           // status --json の requirements をそのまま。statement は StrictDoc から引いた本文を含む
  features: Feature[]                   // status --json の features をそのまま
  scenarios: Scenario[]                 // status --json の scenarios をそのまま。expanded_steps と binding を持つ
  marks: Record<Uid, Mark[]>            // 要素ごとの札。states から作る
  errors: { path: string, message: string }[]       // 構造エラー（終了コード 1）。このとき要素は空
  failure: { exitCode: number, message: string } | null   // 終了コード 2 などの失敗。標準エラーをそのまま入れる
}
type Mark = { name: MarkName, detail: string | null }   // detail は、原因を日本語にした説明
type MarkName = 'unreviewed'|'suspect'|'dangling'|'unguaranteed'|'binding_stale'|'unsatisfied'|'accepted_with_unknowns'
```

札の名前、画面の文言、確認できるかどうかは、`public/labels.js` の1つの表に置く。条件分岐を画面ごとに書かない。

### 判定状態から札を作る

`states` の1つ1つが、札の1つの原因になる。同じ状態の原因が複数あれば（たとえば2つの要求の本文が変わった機能の `suspect`）、札は1つにまとめ、説明を「、」で並べる。説明に出す UID は表示 ID に直す。存在しない要求は、UID の後に「（存在しない）」と書く。

手動の Binding の `targets` は `null` である（ファイルに書けない項目なので、値が無い）。画面では、検証先なしとして扱う。

## HTTP

| 経路 | 動作 |
|---|---|
| `GET /api/snapshot` | 最後に組んだ Snapshot。起動時に1回組む |
| `POST /api/reload` | 組み直す |
| `POST /api/review` | 本文 `{ uid, revision }`。revision が今と違えば 409。`markharness review <uid>` を呼び、組み直して `{ exitCode, stdout, stderr, snapshot }` を返す |

`127.0.0.1` だけで待ち受ける。`Host` ヘッダーが `127.0.0.1:<port>` か `localhost:<port>` でなければ 403（DNS rebinding 対策）。POST は `X-Markharness-Gui: 1` が無ければ 403（別のページからの送信は、この独自ヘッダーのために事前確認が要り、サーバーが許さないので届かない）。

## 画面

ハッシュで切り替える1ページ。上部に、対象プロジェクト、読み込んだ時刻、再読み込み、出所の注記。

- `#/`（`#/attention`）確認待ち: 最初に開く画面。unreviewed と suspect の一覧と件数（UID で重複を除く）。行ごとに「確認する」。残りの件数を見るダッシュボードとして使う。
- `#/graph` 関係グラフ: 4列の SVG。焦点の要素を選ぶと、その近傍だけを描く。ノードを押すと、右のパネルに詳細を開く（`?focus=` と `?sel=`）。選んでいる間は、グラフの上の1行に、選んだ要素から上流の要求・機能・Scenario を並べる（パンくず）。名前を押すと、選択は変えずに、グラフをそのノードまでスクロールして光らせる。要求が2件以上なら「要求 2件 ▾」に畳み、押したときだけ一覧をグラフの上に重ねて開く。一覧が開いている間、Esc は一覧だけを閉じる。行は折り返さず、収まらない分は末尾を「…」で切る。選んでいないときは、この行を空けておく。行が出入りしてグラフが上下に動かないようにするため。
- `#/el/<UID>` 詳細: 要素の内容、上下の関係、近傍のグラフ、status の札、「確認する」。確認待ちの一覧から開く。

2026-12-18 に、知識（要求からの木）と StrictDoc（export の文書）の画面を外した。確認の作業は関係グラフと確認待ちで足り、知識は関係グラフの「（全体）」と重なり、StrictDoc の文書は `strictdoc server` で読める。必要になったら git の履歴から戻す。2026-12-20 に、要求の本文も `status --json` から取るようにし、GUI は StrictDoc を呼ばなくなった。

## 利用者が決めたこと（2026-12-14）

- 画面の用語は「確認」（GLOSSARY の用語。「承認」は責任者の判断に残す）。`public/labels.js` の `TERM` の1か所で変わる。
- 一括確認（`--all-unreviewed`、`--all-suspect`）は出さない。1件ずつ内容を見てから記録する。
- 確認者名は `--by` を渡さず、CLI が git の `user.name` を使う。
