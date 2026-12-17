# markharness-gui

markharness のテスト知識（要求 → 機能 → Scenario → Binding）をブラウザで閲覧し、`markharness review <UID>` を呼んで「確認」を記録する、ローカル単一ユーザー向けの Web アプリです。設計は [docs/design.md](docs/design.md)、技術選定の根拠は [docs/experiments.md](docs/experiments.md) にあります。

## 必要なもの

- Node 24
- `markharness`（`PATH` に置くか、`--markharness` か環境変数 `MARKHARNESS_BIN` で実行ファイルを指す）
- `strictdoc`（`PATH` 上。プロジェクトが StrictDoc を使うときだけ）
- Git（`markharness` が確認者名に使う `user.name`）

## 起動

```
npm install
npm start -- --project <markharness のプロジェクトのパス> [--markharness <実行ファイル>] [--port 4173]
```

表示された URL（`http://127.0.0.1:4173/`）をブラウザで開きます。`127.0.0.1` だけで待ち受けます。最初の読み込みには `markharness status` と StrictDoc の export で数秒かかります。

画面の用語は `public/labels.js` の表にあります。「確認」を「承認」にするには、その表の `TERM` を書き換えます。

## テスト

どちらも、実際の `markharness` リポジトリを OS の一時ディレクトリに `git clone` して使い、元のリポジトリには書きません。`markharness` の場所を変えるときは `MARKHARNESS_REPO`（リポジトリ）と `MARKHARNESS_BIN`（実行ファイル）を設定します。複製したリポジトリは、確認待ちが残っている版（既定は `d04a442`）に固定します。本物のリポジトリで確認が進んでもテストが変わらないようにするためで、`MARKHARNESS_DATA_REV` で版を変えられます。

```
npm test        # node:test。status のパーサーの単体、CLI オラクルとの突き合わせ、HTTP API
npm run e2e     # Playwright（システムの Chrome を使う）。完了条件1〜5。docs/evidence/ にスクリーンショットを書く
```
