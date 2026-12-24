# 読み取りは status --json、書き込みは review だけにする

GUI が `.markharness/` の YAML や StrictDoc を自分で読み、判定や fingerprint を計算すると、markharness と判定が食い違うおそれがある。
そこで、要素の内容と判定状態は `markharness status --json` の出力だけから取り、対象プロジェクトへの書き込みは `markharness review` を呼ぶことだけにする。例外として、検証先のファイルの中身と、確認を記録したコミットは、git と作業ツリーから直接調べる。

## Consequences

- 読み込みのたびに markharness を起動するので、StrictDoc を使うプロジェクトでは数秒かかる。
