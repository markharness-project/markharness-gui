# markharness-gui

markharness のテスト知識（要求 → 機能 → Scenario → Binding）をブラウザで閲覧し、`markharness review <UID>` を呼んで「確認」を記録する、ローカル単一ユーザー向けの Web アプリです。仕様、用語、判断の理由の場所は、[AGENTS.md](AGENTS.md) にあります。

## 必要なもの

- Node 24
- `markharness`。v0.2.1 以降が要る。`PATH` に置くか、`--markharness` か環境変数 `MARKHARNESS_BIN` で実行ファイルを指す。
- `strictdoc`。プロジェクトが StrictDoc を使うときだけ、`markharness` が呼ぶ。
- Git（`markharness` が確認者名に使う `user.name`）

## 起動

```
npm install
npm start -- --project <markharness のプロジェクトのパス> [--markharness <実行ファイル>] [--port 4173]
```

表示された URL（`http://127.0.0.1:4173/`）をブラウザで開きます。`127.0.0.1` だけで待ち受けます。読み込みのたびに `markharness status --json` を1回呼びます。プロジェクトが StrictDoc を使うと、数秒かかります。

最初の画面は確認待ちです。要素ごとに、最後に確認したときの内容と今の内容の差分が出ます。見た要素に「Viewed」の印を付け、「Viewed の n 件を確認する」を押すと、印を付けた要素だけを記録します。確認したときの内容は、過去の版を OS の一時ディレクトリに取り出して `markharness status --json` を呼んで求めるので、最初の1件は数秒から数十秒かかります。

Viewed の印はブラウザの localStorage に置きます。サーバーを起動し直しても残ります。localStorage はアドレスごとに分かれるので、`127.0.0.1` で付けた印は `localhost` で開くと見えません。同じアドレスで開いてください。

画面の用語は `public/labels.js` の表にあります。「確認」を「承認」にするには、その表の `TERM` を書き換えます。

## テスト

どちらも、テスト用の小さなプロジェクトを OS の一時ディレクトリに作って使います。作り方は `test/helpers.mjs` の `buildFixture` にあります。要求・機能・Scenario の宣言を `markharness` の `init`・`apply`・`bind`・`review`・`build` に通して作るので、確認待ちや要再確認の状態も `markharness` 自身が作ります。ほかのリポジトリのデータは使いません。必要なのは `markharness` の実行ファイルと git だけです。実行ファイルは `PATH` から探します。別の場所にあるときは `MARKHARNESS_BIN` で指します。

```
npm test        # node:test
npm run e2e     # Playwright（システムの Chrome を使う）。docs/evidence/ にスクリーンショットを書く（git の管理外）
```

テストは、GUI を別プロセスとして起動し、外から見える動きだけを確かめます。環境変数 `MARKHARNESS_GUI_BIN` で実行ファイルを指すと、Node 版の代わりに、それを起動します。

Scenario を検証するテストの名前は `<Scenario の表示 ID>:` で始め、これを `markharness bind` のキーワードにします。
