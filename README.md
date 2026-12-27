# markharness-gui

markharness のテスト知識（要求 → 機能 → Scenario → Binding）をブラウザで閲覧し、`markharness review <UID>` を呼んで「確認」を記録する、ローカル単一ユーザー向けの Web アプリです。

本体（[markharness](https://github.com/markharness-project/markharness)）とは別の実行ファイル `markharness-gui` で、本体の `markharness gui` から起動されることを前提に作っています。`gui` コマンドは、本体にまだありません（[markharness#20](https://github.com/markharness-project/markharness/issues/20)）。それまでは、`markharness-gui` を直接実行します。

仕様、用語、判断の理由の場所は、[AGENTS.md](AGENTS.md) にあります。

## 必要なもの

- `markharness` v0.2.1 以降。GUI には含まれないので、別に導入する
- Git（`markharness` が確認者名に使う `user.name` を設定しておく）
- `strictdoc`。プロジェクトが StrictDoc を使うときだけ、`markharness` が呼ぶ。
- Chrome か Edge の最新版
- 導入のときだけ、Rust のツールチェーン

## 導入

次を実行します。画面のファイルは実行ファイルに含まれるので、リポジトリを手元に置く必要はありません。

```
cargo install --git https://github.com/markharness-project/markharness-gui.git --locked
```

## 起動

markharness のプロジェクトのルートで、次を実行します。

```
markharness-gui
```

URL（`http://127.0.0.1:28008/`）を表示し、既定のブラウザで開きます。Ctrl+C で止めます。

| 引数 | 意味 |
| --- | --- |
| `--project <パス>` | 今いるディレクトリの代わりに開く、プロジェクトのルート |
| `--port <番号>` | 待ち受けるポート。既定は 28008。2つのプロジェクトを同時に開くときは、別のポートを指定する。0 なら、OS が選ぶ空きポートを使う |
| `--no-open` | ブラウザを開かず、URL の表示だけをする |

| 環境変数 | 意味 |
| --- | --- |
| `MARKHARNESS_BIN` | 使う `markharness` の実行ファイル。無ければ、`PATH` から探す。引数では指定できない |
| `BROWSER` | 既定のブラウザの代わりに、URL を開くプログラム。引数は付けられない |

### 本体から呼び出すときの約束

本体などのプログラムから `markharness-gui` を起動するときは、次を当てにできます。

- **対象プロジェクト:** 今いるディレクトリを開きます。親ディレクトリのプロジェクトは探しません。
- **使う markharness:** 呼び出し元は、`MARKHARNESS_BIN` に自分の実行ファイルのパスを入れて、使う版を指定します。GUI は、読み込みにも記録にも、それだけを使います。
- **標準出力:** 待ち受けを始めたら、URL を1行だけ出します。最初の読み込みの終わりは待ちません。
- **標準エラー:** 起動できない理由と、ブラウザを開けない理由を出します。ブラウザを開けなくても、GUI は動き続けます。
- **終了コード:** 起動できないときと、待ち受けを続けられなくなったときは 2 です。Ctrl+C で止めると 130 です。どちらも無ければ、動き続けます。

## 画面と動き

`127.0.0.1` だけで待ち受けます。読み込みのたびに `markharness status --json` を1回呼びます。プロジェクトが StrictDoc を使うと、数秒から十数秒かかります。

最初の画面は確認待ちです。要素ごとに、最後に確認したときの内容と今の内容の差分が出ます。見た要素に「Viewed」の印を付け、「Viewed の n 件を確認する」を押すと、印を付けた要素だけを記録します。確認したときの内容は、過去の版を OS の一時ディレクトリに取り出して `markharness status --json` を呼んで求めるので、最初の1件は数秒から数十秒かかります。

Viewed の印はブラウザの localStorage に置きます。GUI を起動し直しても残ります。localStorage はアドレスごとに分かれるので、ポートを変えるか、`localhost` で開くと、`127.0.0.1:28008` で付けた印は見えません。同じアドレスで開いてください。

画面の用語は `public/labels.js` の表にあります。「確認」を「承認」にするには、このリポジトリを取得して表の `TERM` を書き換え、`cargo install --path . --locked` で入れ直します。

## テスト

どちらも、テスト用の小さなプロジェクトを OS の一時ディレクトリに作って使います。作り方は `test/helpers.mjs` の `buildFixture` にあります。要求・機能・Scenario の宣言を `markharness` の `init`・`apply`・`bind`・`review`・`build` に通して作るので、確認待ちや要再確認の状態も `markharness` 自身が作ります。ほかのリポジトリのデータは使いません。必要なのは、Node 24、Rust のツールチェーン、`markharness` の実行ファイル、git です。`markharness` は `PATH` から探します。別の場所にあるときは `MARKHARNESS_BIN` で指します。

```
npm install     # 最初の1回だけ
npm test        # node:test
npm run e2e     # Playwright（システムの Chrome と Edge を使う）。docs/evidence/ にスクリーンショットを書く（git の管理外）
```

テストは、GUI を別プロセスとして起動し、外から見える動きだけを確かめます。どちらのコマンドも、先に `cargo build` を実行し、できた実行ファイルを起動します。環境変数 `MARKHARNESS_GUI_BIN` で実行ファイルを指すと、代わりに、それを起動します。

Scenario を検証するテストの名前は `<Scenario の表示 ID>:` で始め、これを `markharness bind` のキーワードにします。

## ライセンス

MIT または Apache-2.0 のどちらかを選べます([LICENSE-MIT](LICENSE-MIT)、[LICENSE-APACHE](LICENSE-APACHE))。
