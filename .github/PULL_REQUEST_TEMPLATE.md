## 概要

<!-- 何を変えたか。結論を先に書く。 -->

## 理由

<!-- なぜ変えるか。関連する Issue があれば書く。 -->

## 確認

すべての変更:

- [ ] 1 つの PR は 1 つの目的に絞った。大きい変更は、複数の PR に分けた
- [ ] 用語は `GLOSSARY.md` に合わせた。新しい用語は `GLOSSARY.md` に書いた
- [ ] 判断の理由を残す必要があるときは、ADR に書いた
- [ ] コード、ログ、この説明に、秘密情報を含めていない

コードを変えたとき(該当しなければ、この節を消す):

- [ ] `cargo fmt --check` と `cargo clippy --all-targets -- -D warnings` が通る
- [ ] `npm test` が通る
- [ ] `npm run e2e` が通る
- [ ] 足した・変えた振る舞いを、要求と Scenario に書き、`markharness review` と `markharness bind` を済ませた
- [ ] 関係する Scenario を、実際に動かして確かめた
