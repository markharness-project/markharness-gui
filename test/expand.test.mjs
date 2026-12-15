import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { cloneRepo, cleanup, cli } from './helpers.mjs';
import { readProject } from '../src/server/project.mjs';
import { expandSteps } from '../public/expand.js';

after(cleanup);

const procedures = { login: ['open', 'sign in'] };
const texts = (steps) => steps.map((s) => s.text);

test('use は、その場で共通手順の各行に置き換わり、どの共通手順から来たかを持つ', () => {
  const out = expandSteps(['first', { use: 'login' }, 'last'], procedures);
  assert.deepEqual(texts(out), ['first', 'open', 'sign in', 'last']);
  assert.deepEqual(out.map((s) => s.from ?? null), [null, 'login', 'login', null]);
});

test('use の名前は前後の空白を除いて引く', () => {
  assert.deepEqual(texts(expandSteps([{ use: ' login ' }], procedures)), ['open', 'sign in']);
});

test('展開できない use は、その場で理由を持つ', () => {
  const out = expandSteps([{ use: 'other' }, { use: ' ' }, { use: null }, { use: 'login' }], procedures);
  assert.deepEqual(out.map((s) => s.error ?? null), [{ unknown: 'other' }, { empty: true }, { empty: true }, null, null]);
});

// 複製の各機能で、2つ以上の Scenario が同じ文で書いている手順を共通手順にし、その行を use に書き換える。
function useProcedures(dir) {
  const before = readProject(dir);
  for (const f of before.features) {
    const scns = before.scenarios.filter((s) => s.feature === f.uid);
    const count = new Map();
    for (const t of scns.flatMap((s) => s.steps)) if (typeof t === 'string') count.set(t, (count.get(t) ?? 0) + 1);
    const shared = [...count].filter(([, n]) => n >= 2).map(([t], i) => [`shared-${i}`, t]);
    if (!shared.length) continue;
    const ff = join(dir, f.path);
    const body = readFileSync(ff, 'utf8').replace(/\n*$/, '\n');
    writeFileSync(ff, `${body}procedures:\n${shared.map(([name, t]) => `  ${name}:\n    - ${JSON.stringify(t)}\n`).join('')}`);
    for (const s of scns) {
      const file = join(dir, s.path);
      const lines = readFileSync(file, 'utf8').split('\n').map((l) => {
        const hit = shared.find(([, t]) => l === `- ${t}`);
        return hit ? `- use: ${hit[0]}` : l;
      });
      writeFileSync(file, lines.join('\n'));
    }
  }
}

test('本物のデータで、GUI の展開が markharness の生成物（generated/）とすべて一致する', (t) => {
  const dir = cloneRepo(useProcedures);
  const build = cli(dir, 'build');
  assert.equal(build.exitCode, 0, build.stdout + build.stderr);
  const project = readProject(dir);
  const procs = new Map(project.features.map((f) => [f.uid, f.procedures]));
  const generated = readdirSync(join(dir, '.markharness', 'generated')).filter((f) => /^[0-9A-Z]{26}\.yml$/.test(f));
  assert.equal(generated.length, project.scenarios.length);
  let viaProcedure = 0;
  for (const f of generated) {
    const want = parse(readFileSync(join(dir, '.markharness', 'generated', f), 'utf8'));
    const s = project.scenarios.find((x) => x.uid === want.case_uid);
    const got = expandSteps(s.steps, procs.get(s.feature));
    assert.deepEqual(texts(got), want.steps, s.path);
    viaProcedure += got.filter((x) => x.from).length;
  }
  assert.ok(viaProcedure > 0, '共通手順を使う Scenario が無く、比べた意味が無い');
  t.diagnostic(`Scenario ${generated.length} 件、共通手順から展開した行 ${viaProcedure}`);
});
