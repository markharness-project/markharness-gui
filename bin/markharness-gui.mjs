#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { existsSync } from 'node:fs';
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

const app = createApp({ project, bin });
const actual = await app.listen(port);
console.log(`http://127.0.0.1:${actual}/  (project: ${project})`);
