// node を markharness の代わりに起動させる。NODE_OPTIONS の --import で読み込む。
// Windows では、スクリプトを markharness の代わりに直接は起動できないためである。
// 返す内容は、呼ばれるたびに、環境変数 MHGUI_TEST_FAKE が指すファイルから読む。形は test/helpers.mjs の fakeMarkharness にある。
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';

const command = basename(process.argv[1] ?? '');
if (['status', 'review'].includes(command)) {
  const { real, status, format, log } = JSON.parse(readFileSync(process.env.MHGUI_TEST_FAKE, 'utf8'));
  if (log) appendFileSync(log, `${process.execPath}\n`);
  const r = command === 'status' && status
    ? { status: 0, stdout: JSON.stringify(status), stderr: '' }
    : spawnSync(real, [command, ...process.argv.slice(2)], { encoding: 'utf8' });
  let out = r.stdout;
  if (command === 'status' && format) {
    const { format_version, ...rest } = JSON.parse(out);
    out = JSON.stringify({ ...format, ...rest });
  }
  process.stderr.write(r.stderr);
  process.stdout.write(out, () => process.exit(r.status));
  await new Promise(() => {});
}
