#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { createApp } from '../src/server/http.mjs';

const { values } = parseArgs({ options: { project: { type: 'string' }, markharness: { type: 'string' }, port: { type: 'string', default: '4173' } } });
const fail = (m) => { console.error(`markharness-gui: ${m}`); process.exit(2); };
if (!values.project) fail('--project <path> が必要です');
const project = resolve(values.project);
if (!existsSync(join(project, '.markharness'))) fail(`${project} に .markharness/ がありません`);
const port = Number(values.port);
if (!Number.isInteger(port) || port < 0 || port > 65535) fail(`--port が不正です: ${values.port}`);
const bin = values.markharness ?? process.env.MARKHARNESS_BIN ?? 'markharness';
const probe = spawnSync(bin, ['--version'], { windowsHide: true });
if (probe.error) fail(`markharness を起動できません（${bin}: ${probe.error.code}）。PATH に置くか、--markharness <実行ファイル> か環境変数 MARKHARNESS_BIN で指定してください`);

const app = createApp({ project, bin });
const actual = await app.listen(port);
console.log(`http://127.0.0.1:${actual}/  (project: ${project})`);
