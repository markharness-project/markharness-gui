# CHANGELOG

markharness-gui の変更の記録。書き方は [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/) に従い、版は [Semantic Versioning 2.0.0](https://semver.org/) に従う。0.x の間の番号の上げ方と、記録の約束は、[版とリリースのルール](docs/rules/release.md) に書く。

## [Unreleased]

## [0.2.0] - 2027-01-01

### Added

- 要求のタイトルを、関係グラフの詳細、グラフの要求に重ねる説明、差分の見出しに示す。([#15](https://github.com/markharness-project/markharness-gui/issues/15))

### Changed

- **破壊的変更** 必要な markharness を、v0.3.0 以降に上げる。次の順で移行する。
  1. 確認待ちの要素の確認を記録し、コミットする。タイトルの無い要求を含む版を markharness 0.3.0 は読めないので、確認待ちのまま移行すると、その要素の差分が出ないことがある。
  2. markharness を v0.3.0 以降に上げ、[リリースノート](https://github.com/markharness-project/markharness/releases/tag/v0.3.0)に従って `.markharness/` を移行する。

## [0.1.3] - 2027-01-01

### Added

- 画面の下端に、markharness-gui の版と、読み込みに使った markharness の版を示す。

## [0.1.2] - 2027-01-01

### Fixed

- Scenario か Feature の改名や、Scenario の別の Feature への移動があると、確認したときとの差分が出ず、理由だけが出ることがあった。([#10](https://github.com/markharness-project/markharness-gui/issues/10))

## [0.1.1] - 2026-12-29

### Added

- 画面の言語を、日本語と英語から選べる。選んだ言語はブラウザに残る。

### Changed

- 言語を選ぶまでは、ブラウザの第1言語が日本語でなければ、画面を英語で示す。
- ターミナルに出す文言(`--help`、起動できない理由、警告)を、英語にした。
- 検証手段の差分で、宣言が無いことを、「なし」ではなく `undeclared` と示す。

### Fixed

- 確認待ちを絞り込んでいる間に印を付けると、差分のスクロールの位置がずれることがあった。

## [0.1.0] - 2026-12-28

最初のリリース。markharness v0.2.1 以降が必要である。

### Added

- 起動: `markharness-gui` で、今いるディレクトリのプロジェクトを、既定のブラウザに開く。引数 `--project`、`--port`(既定は 28008)、`--no-open` を持つ。起動できないときは、理由を示し、終了コード2を返す。
- 環境変数: `MARKHARNESS_BIN` で使う markharness を、`BROWSER` で URL を開くプログラムを指定できる。
- 関係グラフ: 要求、Feature、Scenario、Binding のつながりをたどり、選んだ要素の上流と下流を示す。
- 確認待ちの一覧: 確認待ちの要素を Feature ごとにまとめ、原因の種類の順に並べる。表示 ID とファイルで絞り込める。
- 差分: 最後に確認したときの内容と、今の内容の違いを示す。
- 確認の記録: Viewed の印を付けた要素だけを、`markharness review` でまとめて記録する。関係グラフからは、1件ずつ記録できる。
