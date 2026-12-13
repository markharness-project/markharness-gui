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
