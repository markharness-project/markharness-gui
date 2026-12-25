#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { createApp } from '../src/server/http.mjs';

// --no-open は、Rust 版と同じ引数でテストするために受け取る。Node 版は、もともとブラウザを開かない。
const { values } = parseArgs({ options: { project: { type: 'string' }, markharness: { type: 'string' }, port: { type: 'string', default: '4173' }, 'no-open': { type: 'boolean' } } });
const fail = (m) => { console.error(`markharness-gui: ${m}`); process.exit(2); };
if (!values.project) fail('--project <path> が必要です');
const project = resolve(values.project);
if (!existsSync(join(project, '.markharness'))) fail(`${project} に .markharness/ がありません`);
const port = Number(values.port);
if (!Number.isInteger(port) || port < 0 || port > 65535) fail(`--port が不正です: ${values.port}`);
const bin = values.markharness ?? process.env.MARKHARNESS_BIN ?? 'markharness';
const probe = spawnSync(bin, ['--version'], { windowsHide: true, encoding: 'utf8', timeout: 10000 });
if (probe.error || probe.status !== 0) {
  const why = probe.error?.code ?? [`終了コード ${probe.status ?? probe.signal}`, probe.stderr.trim()].filter(Boolean).join(": ");
  fail(`markharness を起動できません（${bin} --version: ${why}）。PATH に置くか、--markharness <実行ファイル> か環境変数 MARKHARNESS_BIN で指定してください`);
}

const app = createApp({ project, bin });
const actual = await app.listen(port);
console.log(`http://127.0.0.1:${actual}/  (project: ${project})`);
