# 実験の記録

2026-12-14、Windows 11、Node 24.19、Python 3.12、markharness `d04a442`（`target/release`）、StrictDoc 0.30.1。
対象データは `../markharness` を `git clone` したコピー（要求 76、機能 14、Scenario 174、Binding 174）。元のリポジトリは変更していない。
プロトタイプは `docs/experiments/prototypes/` に置く。使い捨てで、製品のコードではない。

## 1. 技術構成

**測ったもの**: 3案に同じ最小の縦切り（`markharness status` を子プロセスで呼び、結果をページに出す）を作り、`prototypes/stack/measure.mjs` で次を測った。

| 項目 | A: Node 標準 http + 素の JS | B: Vite + React + Node | C: Python 標準 http.server + 素の JS |
|---|---|---|---|
| 起動までのコマンド | `npm install` → `npm start` | `npm install` → `vite build` → `node server` | `pip install pyyaml` → `python server.py` |
| install の時間（npm キャッシュあり） | 1.8 s | 6.9 s | 3.6 s（既に入っていた） |
| サーバー起動（3回の中央値） | 206 ms | 2134 ms（build 込み） | 161 ms |
| 推移的な依存の数 | 1（`yaml`） | 66 | 1（PyYAML） |
| `node_modules` | 1.2 MB | 46 MB | なし |
| `/api/status` の応答 | 6.2 s | 5.7 s | 5.5 s |

**観察**: 応答時間は3案とも `markharness status` の 5.5〜6 s（大半は StrictDoc export）で決まる。構成の差は起動と依存にだけ出る。B の起動の大半は build だった。C は A と同等だが、E2E（Playwright）とテストに Node が要るので、実行環境が Node と Python の2つになる。

**推奨: A**。依存が1つで、build の手順が無い。E2E と同じ Node だけで動く。GUI は「読む」と「1つのコマンドを呼ぶ」だけで、React が役立つ規模のフォームや状態を持たない。

## 2. データの取得方法

**測ったもの**: `prototypes/data/compare.mjs` で、unreviewed と suspect の要素（UID の集合）を2つの方法で求め、集合として比べた。

- A（CLI パース）: `markharness status` の行から `[UID]: ...unreviewed...` などを拾い、UID で重複を除く。
- B（直接読み）: `.markharness/` の YAML を `src/model.rs` の定義どおりに読み、`judge.rs` の判定（description・authored_by・satisfies の fingerprint、手順の展開と case_revision、StrictDoc の MID から引いた要求本文）を JS で再実装する。

| 条件 | unreviewed A / B | suspect A / B | 片方だけにある UID |
|---|---|---|---|
| clone したまま | 174 / 174 | 3 / 3 | 0 |
| `review --all-unreviewed` の後、機能の description と Scenario の results（制御文字、U+2028、`\`）を変更 | 2 / 2 | 11 / 11 | 0 |
| さらに `review --all-suspect` の後、確認済みの機能が参照する要求の STATEMENT を変更 | 2 / 2 | 1 / 1 | 0 |

| 時間 | A | B |
|---|---|---|
| 1回の取得 | 5.2〜5.5 s | 0.2 s ＋ StrictDoc export 4.9〜5.2 s |

**観察**:
- 試した条件では、どちらも status と一致した。
- B は判定規則を4つ（機能の unreviewed・suspect、Scenario の unreviewed・suspect）と、手順の展開、case_revision の JSON 形、StrictDoc の MID 解決を複製する。本体の規則が変われば、黙って食い違う。一致は「今は合っている」ことしか示さない。
- B が速いのは StrictDoc を読まない場合だけで、suspect を出すには結局 export が要る。速さの利点は無い。
- B は binding_stale（git の観測）、dangling、unguaranteed をまだ持たない。足すとさらに複製が増える。
- A だけでは画面が作れない。status は状態のある要素しか出さず、機能の UID も確認できるときしか出さない。本文・手順・期待結果も出さない。

**推奨: 役割で分ける**。判定状態は status の出力だけから取る（GUI は判定を計算しない）。要素の内容（本文、手順、関係）は `.markharness/` を `model.rs` の定義どおりに読む（判定はしない）。件数は status と一致する前提が構造で保たれ、本体の規則の変更にも追従する。

## 3. 関係グラフの描画

**測ったもの**: 実データ（438 ノード、425 辺）で、全体と、1機能（`dev-flow-operation`、34 ノード）に絞った近傍を、2案で描いた。

| | A: Cytoscape.js（breadthfirst） | B: 自作 SVG（段ごとの4列） |
|---|---|---|
| 全体 | ![](experiments/img/graph-cy-all.png) | ![](experiments/img/graph-svg-all.png) |
| 1機能の近傍 | ![](experiments/img/graph-cy-focus.png) | ![](experiments/img/graph-svg-focus.png) |
| 描画時間（全体 / 近傍） | 149 ms / 21 ms | 4 ms / 0 ms |
| 依存 | cytoscape（約 0.4 MB） | なし |

**観察**:
- 全体は、どちらも読めない。A は1段に最大 174 個が横に並び、ラベルが重なる。B は縦にスクロールすれば読めるが、174 本の線が束になる。
- 近傍では、A はつながりの形がわかりやすいが、Scenario と Binding のラベルが重なって読めない。B はラベルがすべて読め、「要求 → 機能 → Scenario → Binding」の段がそのまま列になる。
- A は最初、数字で始まる UID を `#` のセレクタに渡して配置が壊れた。ライブラリ固有の落とし穴がある。

**推奨: B**。画面は「選んだ要素の近傍」を主にし、全体は列の一覧として縦にスクロールさせる。依存が増えず、段の構造が markharness のモデルと一致する。

## 4. StrictDoc の表示

**測ったもの**: L2 文書を2案で表示した。

| | A: export JSON を自前で描画 | B: StrictDoc の HTML を iframe で埋め込む |
|---|---|---|
| 画面 | ![](experiments/img/sd-json.png) | ![](experiments/img/sd-html.png) |
| export の時間 | 4.9〜5.2 s | 5.5 s（初回 14.4 s） |
| 出力 | 1ファイル、304 KB | 130 ファイル、24 MB |
| markharness の要求との対応 | MID で引けて、札（`markharness: tkt-con-001`）と遷移を付けられる | iframe の中なので付けられない |
| 本文の書式（RST） | `` ``code`` `` などが生のまま出る | 正しく整形される。目次、検索、TRACE 表示も付く |

**観察**: GUI は、`source.mid` を持つ要求の本文を出すために、A の JSON export をもともと必要とする。B はそれに加えて、もう1回の export と 24 MB の出力が要る。B の整形と目次は優れているが、markharness の要素とつなげられない。

**推奨: A**。追加の export が要らず、要求と StrictDoc の項目を相互にたどれる。RST の整形は、段落と改行を保つ範囲にとどめる。整形済みの文書が要るときは、StrictDoc 自身（`strictdoc server`）を使ってもらう。

## 出力先

StrictDoc の export は、OS の一時ディレクトリに書く。対象プロジェクトの中には書かない（`git diff` に確認記録以外を出さないため）。

## 5. 関係グラフの2ペイン（グラフと詳細パネル）

**前提の確認**（`prototypes/panel/measure.mjs`、ウィンドウ 1400×900）:
- グラフは幅 1280px、`viewBox="0 0 1280 858"` の固定サイズの SVG で、ズームの仕組みはない。「表示位置」にあたるのは、`.scroll` 枠のスクロール位置とページのスクロール位置。
- 焦点 `tkt-con-001` で枠を 189px スクロールしてから Scenario のノードを押すと、`#/el/<uid>` に移る。そこでは押したノードを焦点にしてグラフが描き直され、枠のスクロール位置は 0 に戻る。グラフはページの 719px の位置（下端 900px の画面ではほぼ外）に出る。今の不満は、この2点（描き直しと詳細画面への遷移）から生じている。

**使ったデータ**: 近傍のノードがいちばん多い焦点は要求 `tkt-con-001`（81 ノード）。パネル幅で描いて、詳細がいちばん長いのは要求 `common-constraints`（本文 1519px、パネルの表示域 682px）。264 要素のうち 23 要素が、パネルの1画面に収まらない。

### 5.1 1280px のグラフを約 65% の幅（879px）に収める

| | 縮小して収める | 横スクロールのまま | 列幅を一律に詰める（216/200） | 列ごとに幅を変える（140/190/280/190） |
|---|---|---|---|---|
| 画面 | ![](experiments/img/panel-fit-scale.png) | ![](experiments/img/panel-fit-scroll.png) | ![](experiments/img/panel-fit-narrow.png) | （計算のみ） |
| 文字の大きさ | 11px → 7.5px | 11px | 11px | 11px |
| 81 ノードのうち、スクロールせずに見えるもの | 81 | 7（Scenario 列から右が枠の外） | 71 | 71（行の高さは一律案と同じ。推定） |
| 「…」で切れるラベル。`tkt-con-001` の近傍 81 ノード | 28（今と同じ） | 28 | 39（Scenario 37） | （下の表） |

列ごとの幅は、全14機能をそれぞれ焦点にして描いた 438 ノードで、切れるラベルを `truncation.mjs` で数えて決めた（列幅の合計はどれも 800px）。

| 列幅（要求/機能/Scenario/Binding） | 要求 | 機能 | Scenario | Binding |
|---|---|---|---|---|
| 今（280 × 4、合計 1120px） | 0 | 0 | 121 | 0 |
| 100/190/320/190 | 32 | 2 | 75 | 81 |
| 140/200/300/160 | 0 | 0 | 103 | 172 |
| **140/190/280/190** | **0** | **2** | **121** | **81** |
| 140/200/260/200 | 0 | 0 | 152 | 19 |

**観察**: 縮小案は全体が見えるが、7.5px では Scenario 名と札が読めない。横スクロール案では、確認の対象である Scenario の列が最初から見えない。要求の ID は最長 18 字で、140px あれば切れない。最初は1つの焦点だけで数えて要求列を 100px にしたが、`feature-review` を焦点にすると `tkt-cmd-revi…` と切れたので、全機能で数え直した。

**推奨: 列ごとに幅を変える（140/190/280/190）**。4列が枠に収まり、11px のまま読める。Scenario 列は今と同じ 280px なので、Scenario 名の切れ方は今と変わらない。代わりに Binding の 81 件が `automated: tests/revi…` のように切れる。切れた名前は、ノードの `title` とパネルで全部読める。

### 5.2 ノードを切り替えたとき、状態をどう保つか

`measure.mjs` で、A（`common-constraints`）を選ぶ → グラフ枠を (30, 40) までスクロールする → パネル本文を末尾までスクロールする → B（`bad-display-id-is-structure-error`）を選ぶ、の順に操作した。各フレームの位置を `requestAnimationFrame` で 300ms 記録した。

| | パネルだけを描き直す | 全体を描き直して位置を戻す |
|---|---|---|
| グラフ枠の位置（前 → 後） | (30, 40) → (30, 40) | (30, 40) → (30, 40) |
| パネル本文 | 先頭（0） | 先頭（0） |
| 位置がずれたフレーム（切り替え / 確認後の描き直し） | 0 / 0 | 0 / 0 |
| 描き直しの時間 | 0.5〜0.8 ms | 3.2〜4.6 ms |
| 押したノードのキーボードフォーカス | 残る | 消える（`body` に移る） |

**観察**: どちらも、ちらつきと位置ずれは出なかった。違いはフォーカスだけだった。ただし「確認する」の後は札が変わるのでグラフも描き直す必要があり、部分描き直し案でも位置を戻す処理が要る。

**推奨: 全体を描き直して位置を戻す**。選択を URL に載せると、ノードの切り替えはどれも `hashchange` → `render()` を通る。描き直しが1か所だけになり、戻る・進む・再読み込みでも同じ処理を通る。消えるフォーカスは、描き直しの後で選択中のノードに戻す。

### 5.3 ページの組み方

| | 高さを固定した2ペイン（ページはスクロールしない） | グラフ側を sticky にする（パネルはページと一緒に流れる） |
|---|---|---|
| 画面 | ![](experiments/img/panel-layout-fixed.png) | ![](experiments/img/panel-layout-sticky.png) |
| A の本文を末尾まで読んだ時の `window.scrollY` | 0 | 837 |
| B に切り替えた後の `window.scrollY` | 0（変わらない） | 89（ページの高さが縮んで動く） |
| グラフと B のノードが画面内にあるか | ある | ある |

**観察**: sticky 案では、パネル本文のスクロールがページのスクロールになる。本文を先頭に戻すとページの位置も動き、「本文だけをスクロールする」「切り替えでページの位置を変えない」の2つを同時に満たせない。

**推奨: 高さを固定した2ペイン**。

## 6. 確認待ちを差分で見る画面

2026-12-22、markharness `1b48677`（`target/release` は `2948e97` からの build）。対象は `../markharness` を `git clone` した複製で、確認待ちは 20 件（機能 1、Scenario 19）。試作は `prototypes/review/`。

### 6.1 確認したときの版を見つける

**方法**（`base.mjs`、結果は `result-a.json`）:
1. 要素の `reviewed` にある fingerprint（64 桁）ごとに、`git log -1 -S<fingerprint> -- <要素の yml>` で、その値を書き込んだコミットを探す。いちばん新しいものを「確認を記録したコミット」R とする。YAML は読まない。
2. R から HEAD までに、比べる値が入るファイル（要素と機能の yml、Binding、検証先、要求の yml、要求が StrictDoc から本文を引くときは `*.sdoc`）を変えたコミットを `git rev-list --ancestry-path` で並べる。候補は R と、それらのコミットの親（R を含む側の親）である。
3. 候補を古い順に、一時ディレクトリの `git clone --shared` に取り出し、`markharness status --json` を呼ぶ。比べる項目ごとに、その時点の `current` の fingerprint が今の `reviewed` と同じなら、その項目の基準はその版になる。

**結果**:

| | 件数 |
|---|---|
| 確認待ち | 20 |
| 確認したことがない（全体を追加として出す） | 1 |
| すべての項目で、fingerprint が一致する版が見つかった | 19 |
| R そのもので一致した | 18 |
| R が古い形で、今の CLI では読めなかった（`targets[0]: unknown field 'fingerprint'`） | 1（機能 status-json。3つ目の候補 `6416545` で一致） |
| HEAD~1 の値を基準にすると、差分が変わる | 1（機能 status-json の要求の本文。`9250bc8`＝HEAD~1 で変わったので、HEAD~1 との差分には出ない） |

`status --json` は1回 4.8〜5.4 s かかった（StrictDoc の export がほとんど）。試した版は 4 つで、版ごとの結果は全要素で使い回せる。

**観察**: 当初の「R だけを試す」案では、要素のまとまりで一致を見ていた。その案は、古い形のために 1 件で見つからなかった。項目ごとに見ると、関係するファイルが変わる前の新しい版で一致した。HEAD~1 は、この複製では 19 件中 18 件で同じ結果になった。ただし残りの 1 件は、要求の本文の変更を見せないまま記録させてしまう。

**推奨: 項目ごとに fingerprint が一致する版を探す**。一致を判定するのは本体の `status --json` で、GUI は fingerprint を計算しない。一致する版が無い項目は「基準が見つからない」と出す。

### 6.2 行の中の差分

**方法**（`diff.mjs`、`pairs.json`）: 行の hunk は `git diff --no-index` で作る。変わった行の組の中だけを、次の方法で比べた。使ったのは、`../markharness` の履歴にある日本語の書き換え 5 例である。

![](experiments/img/review-inline-diff.png)

| | 結果 | 1組の時間（最大 511 字、200 回の平均） | 依存 |
|---|---|---|---|
| git `--word-diff`（既定） | 空白で区切るので、日本語の行の大半がまとめて置き換わる | git の起動 1 回 28 ms | なし |
| git `--word-diff-regex=.` | 1 バイトずつ切るので、`f70d1c0` で文字が「��」に化けた | 同上 | なし |
| 自前の文字 LCS | 5 例とも、変わった字だけに印が付いた | 0.28 ms | なし |
| jsdiff `diffChars` | 自前と同じ | 0.06 ms | `diff` 9.0.0 |
| jsdiff `diffWords` + `Intl.Segmenter` | 語の単位。5 例では自前と同じ範囲 | 0.09 ms | 同上 |

**推奨: 行の hunk は git、行の中は自前の文字 LCS**。結果は jsdiff と同じで、実行時の依存が要らない。画面の hunk は `git diff` そのものなので、同じ2つの版の `git diff` と一致する。

### 6.3 配置

**方法**（`layout.html`、`layout-measure.mjs`、1280×800）: 6.1 の 20 件で、全件に Viewed を付けるまでの操作を数えた。

| | 全件を縦に並べる（Viewed で畳む） | 1件ずつ（j/k で送る、v で Viewed） |
|---|---|---|
| 画面 | ![](experiments/img/review-layout-all.png) | ![](experiments/img/review-layout-one.png) |
| 操作の数 | クリック 20 | キー 39（v と j） |
| 1画面に見える要素 | 5 | 1 |
| 見るためのスクロール | 0（差分が短い） | 0 |

**観察**: 19 件の Scenario のうち 18 件は、同じ「機能の説明」の差分（1行の追加）だった。縦に並べると、同じ差分が続くことが一目で分かる。1件ずつでは、同じ画面を 18 回送ることになる。

**推奨: 全件を縦に並べ、Viewed で畳む**。操作が少なく、GitHub の Files changed と同じ形である。

### 6.4 要求の本文の差分の範囲

基準 `6416545` から HEAD までに変わった `.sdoc` は 2 つで、変わった行は 125 行ある。そのうち要求 `tkt-cmd-status-003` の本文に当たるのは 1 行だけで、残りの 124 行は開発者ガイドの変更である。要求が入っている `.sdoc` に絞るには、MID で `.sdoc` を探す必要があり、「StrictDoc を読まない」に触れる。statement だけなら、`status --json` の値で 1 行の追加として出る。fingerprint も statement だけから計算している。

**推奨: statement だけを見せる**。

### 6.5 記録の流し方

**方法**: 複製で、確認待ちの Scenario 3 件のうち 1 件（C）の検証先のキーワードを消し、`review` が失敗するようにした。

| | 結果 |
|---|---|
| `review A C B`（1回） | 終了コード 2。0 件記録 |
| `review A`、`review C`、`review B`（1件ずつ） | A と B を記録、C は終了コード 2。`status --json` で A と B の状態は空、C は残る |
| 1回の時間 | 1 件 5.0 s、2 件まとめても 5.0 s（StrictDoc の export がほとんど） |

**観察**: 1 回で呼ぶと、1 件の失敗で全件が記録されない。1 件ずつ呼ぶと、失敗した要素だけが残る。ただし 20 件で約 100 s かかる。C の失敗は `binding_stale`（キーワードが無い）が原因で、流す前に分かる。

**推奨: まとめて 1 回呼び、失敗したら 1 件ずつ呼び直す**。ふだんは 5 s で終わり、失敗したときだけ、失敗した要素を見分けるために時間をかける。流す前に分かる失敗（`binding_stale` の要素）には、Viewed を付けられないようにする。記録できたかどうかは、終了コードではなく、流したあとの `status --json` で要素ごとに判定する。

### 6.6 Viewed の印の保存先

**方法**（`storage.mjs`）: 同じポートのサーバーと、同じプロファイルの Chrome で、印を両方に保存し、起動し直した。

| | localStorage | サーバーのメモリ |
|---|---|---|
| ページを再読み込み | 残る | 残る |
| ブラウザを起動し直す | 残る | 残る |
| サーバーを起動し直す | 残る | 消える |
| `127.0.0.1` で付けて `localhost` で開く | 無い（origin が違う） | 消えたまま |

**推奨: localStorage に、プロジェクトのパスごとに置く**。サーバーを起動し直しても残る。印は `reviewed` と `current` の組に結び付けるので、古い印は読み込むときに外れる。`localhost` で開くと印が見えないことは、README に書く。記録を流している途中かどうかは、ブラウザを閉じても続くように、サーバーが持つ。

### 6.7 実データで最後まで確認する

`../markharness` を新しく複製し、この画面だけで、確認待ちの全件を確認した（ブラウザの操作は Playwright）。

| | 結果 |
|---|---|
| 確認待ち | 20 件（Viewed を付けられないもの 0、基準が見つからないもの 0） |
| 全件の差分が出るまで | 40.6 s（過去の版 4 つで `status --json` を呼ぶ時間がほとんど） |
| 操作 | Viewed のクリック 20 回と、記録のボタン 1 回 |
| 記録 | 16.1 s。1 回の `review` で 20 件とも記録した |
| 記録のあとの `status --json` | unreviewed と suspect は 0 件。変わったファイルは、記録した 20 件の yml だけ |
