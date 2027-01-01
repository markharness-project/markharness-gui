# markharness-gui

[markharness](https://github.com/markharness-project/markharness) のテスト知識をブラウザで閲覧し、確認を記録するローカル Web アプリです。次のことができます。

- 要求、機能、Scenario(受け入れ条件)、テストのつながりをグラフで見る。
- 確認待ちの要素を、前回の確認からの差分と一緒に見る。
- 見た要素の確認を、まとめて記録する。

## 必要なもの

- markharness v0.3.0 以降
- Git(確認者名として `user.name` を使います)
- Chrome または Edge
- Rust(インストールに使います)

## インストール

```
cargo install --git https://github.com/markharness-project/markharness-gui.git --locked
```

## 使い方

markharness のプロジェクトのルート(`.markharness/` があるディレクトリ)で実行します。

```
markharness-gui
```

ブラウザで `http://127.0.0.1:28008/` が開きます。画面の言語は、右上で日本語と英語から選べます。Ctrl+C で終了します。

オプションの一覧は、`markharness-gui --help` で確認できます。

### 環境変数

| 環境変数 | 説明 |
| --- | --- |
| `MARKHARNESS_BIN` | 使う markharness の実行ファイル(既定: `PATH` にある `markharness`) |
| `BROWSER` | URL を開くプログラム(既定: OS の既定のブラウザ) |

## 開発

「必要なもの」に加えて、Node.js 24 以降が必要です。

```
npm install
npm test        # サーバーと起動のテスト
npm run e2e     # ブラウザでのテスト(Chrome と Edge)
```

開発の進め方は [docs/rules/development.md](docs/rules/development.md) にあります。

## ライセンス

MIT または Apache-2.0 のどちらかを選べます([LICENSE-MIT](LICENSE-MIT)、[LICENSE-APACHE](LICENSE-APACHE))。
