// node を markharness の代わりに起動させ、status --json の format_version だけを書き換える。
// NODE_OPTIONS の --import で読み込む。Windows では、スクリプトを markharness の代わりに直接は起動できないため。
// 書き換える値は、環境変数 MHGUI_TEST_FORMAT に JSON で書く。空文字列なら項目を消し、変数が無ければ書き換えない。
import { spawnSync } from 'node:child_process';
import { basename } from 'node:path';

const command = basename(process.argv[1] ?? '');
if (['status', 'review'].includes(command)) {
  const r = spawnSync(process.env.MARKHARNESS_BIN ?? 'markharness', [command, ...process.argv.slice(2)], { encoding: 'utf8' });
  const format = process.env.MHGUI_TEST_FORMAT;
  let out = r.stdout;
  if (command === 'status' && format !== undefined) {
    const { format_version, ...rest } = JSON.parse(out);
    out = JSON.stringify(format ? { format_version: JSON.parse(format), ...rest } : rest);
  }
  process.stderr.write(r.stderr);
  process.stdout.write(out, () => process.exit(r.status));
  await new Promise(() => {});
}
