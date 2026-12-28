# 版とリリースのルール

markharness-gui の版は、[Semantic Versioning 2.0.0](https://semver.org/) に従って付ける。付け方は markharness 本体に合わせるが、番号は本体と揃えない(理由は [ADR 0003](../adr/0003-separate-rust-binary-opened-in-browser.md))。

## 公開 API

次の4つを公開 API とする。

- 引数と終了コード
- 読む環境変数(`MARKHARNESS_BIN`、`BROWSER`)
- 既定のアドレス(`http://127.0.0.1:28008/`)
- 必要な markharness の最低の版

既定のアドレスを含めるのは、変わると、ブラウザに保存した Viewed の印が見えなくなるためである。
最低の版を含めるのは、本体の `format_version` が 0.x の間は `0` のままで、出力の形が変わっても GUI が検出できないためである。

画面の見た目、人向けの出力の文言、画面とサーバーの間の HTTP の形は、公開 API に含めない。

## 番号の上げ方

番号は、前のリリースから入った変更で決める。0.x の間は、次のとおり上げる。

- 破壊的変更: `0.Y.0`(Y を上げ、Z を 0 に戻す)
- 機能の追加と直し: `0.y.Z`

公開 API の項目を変える、または消す変更は、破壊的変更とする。必要な markharness の最低の版を上げる変更も含む。引数や環境変数の追加は、機能の追加とする。

## 変更の記録

`CHANGELOG.md` は、[Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/) に従って書く。

- 公開 API か画面の振る舞いを変える PR、または仕様どおりに動かなかった振る舞いを直す PR は、同じ PR で `[Unreleased]` に書く。
- 利用者に影響しない変更(整理、テスト、開発用の文書など)は書かない。
- 破壊的変更には、利用者がすることも書く。

## リリース

1. リリースの PR を作る。`[Unreleased]` の内容を `[<版>] - <日付>` の見出しに移し、`Cargo.toml` と `Cargo.lock` の版を上げる。ほかの変更は入れない。
2. `main` に入れたら、そのマージコミットに注釈付きのタグを打ち、push する。

   ```
   git tag -a v<版> -m "markharness-gui <版>" <マージコミット>
   git push origin v<版>
   ```

3. GitHub Release を作る。本文は、`CHANGELOG.md` のその版の内容をファイルに写して渡す。

   ```
   gh release create v<版> --verify-tag --title "markharness-gui <版>" --notes-file <ファイル>
   ```

- 機能の PR では、版を変えない。並行するブランチで版の行がぶつかるのを防ぐためである。
- タグの push と GitHub Release の作成は、利用者が明示した範囲だけ行う。
