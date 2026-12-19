# markharness-gui

markharness のテスト知識（要求 → 機能 → Scenario → Binding）をブラウザで閲覧し、`markharness review <UID>` を呼んで「確認」を記録する、ローカル単一ユーザー向けの Web アプリです。設計は [docs/design.md](docs/design.md)、技術選定の根拠は [docs/experiments.md](docs/experiments.md) にあります。

## 必要なもの

- Node 24
- `markharness`。`status --json` を持つ版が要る。`PATH` に置くか、`--markharness` か環境変数 `MARKHARNESS_BIN` で実行ファイルを指す。
- `strictdoc`。プロジェクトが StrictDoc を使うときだけ、`markharness` が呼ぶ。
- Git（`markharness` が確認者名に使う `user.name`）

## 起動

```
npm install
npm start -- --project <markharness のプロジェクトのパス> [--markharness <実行ファイル>] [--port 4173]
```

表示された URL（`http://127.0.0.1:4173/`）をブラウザで開きます。`127.0.0.1` だけで待ち受けます。読み込みのたびに `markharness status --json` を1回呼びます。プロジェクトが StrictDoc を使うと、数秒かかります。

画面の用語は `public/labels.js` の表にあります。「確認」を「承認」にするには、その表の `TERM` を書き換えます。

## テスト

どちらも、テスト用の小さなプロジェクトを OS の一時ディレクトリに作って使います。作り方は `test/helpers.mjs` の `buildFixture` にあります。要求・機能・Scenario の宣言を `markharness` の `init`・`apply`・`bind`・`review`・`build` に通して作るので、確認待ちや要再確認の状態も `markharness` 自身が作ります。ほかのリポジトリのデータは使いません。必要なのは `markharness` の実行ファイルと git だけです。実行ファイルは `PATH` から探します。別の場所にあるときは `MARKHARNESS_BIN` で指します。

```
npm test        # node:test。判定状態から札を作る処理の単体、CLI オラクルとの突き合わせ、HTTP API
npm run e2e     # Playwright（システムの Chrome を使う）。完了条件1〜5。docs/evidence/ にスクリーンショットを書く
```
