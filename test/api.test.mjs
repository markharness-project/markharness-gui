import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { request } from 'node:http';
import { parse } from 'yaml';
import { cloneRepo, cleanup, cli, git, uidsWith, BIN } from './helpers.mjs';
import { createApp } from '../src/server/http.mjs';

let dir, app, base, port, snap;
const call = (path, { method = 'GET', headers = {}, body } = {}) =>
  fetch(base + path, { method, headers: { ...(method === 'POST' ? { 'X-Markharness-Gui': '1' } : {}), ...headers }, body: body && JSON.stringify(body) });

before(async () => {
  dir = cloneRepo();
  app = createApp({ project: dir, bin: BIN });
  port = await app.listen(0);
  base = `http://127.0.0.1:${port}`;
  snap = await (await call('/api/snapshot')).json();
});
after(async () => { await app.close(); cleanup(); });

const files = () => git(dir, 'status', '--porcelain').split('\n').filter(Boolean).map((l) => l.slice(3)).sort();
const review = (uid, revision = snap.revision) => call('/api/review', { method: 'POST', body: { uid, revision } });

test('Host が違えば 403、POST にヘッダーが無ければ 403', async () => {
  const status = await new Promise((ok) => request({ host: '127.0.0.1', port, path: '/api/snapshot', headers: { Host: 'evil.example:' + port } }, (res) => { res.resume(); ok(res.statusCode); }).end());
  assert.equal(status, 403);
  const r = await fetch(`${base}/api/review`, { method: 'POST', body: '{}' });
  assert.equal(r.status, 403);
  assert.deepEqual(files(), []);
});

test('revision が古ければ 409 で、何も変わらない', async () => {
  const uid = [...uidsWith(snap, 'unreviewed')][0];
  const r = await review(uid, 'stale');
  assert.equal(r.status, 409);
  assert.deepEqual(files(), []);
});

test('完了条件5: API で review すると、CLI の status と git diff に、その要素の reviewed だけが出る', async () => {
  const scn = snap.scenarios.find((s) => uidsWith(snap, 'unreviewed').has(s.uid));
  const feat = snap.features.find((f) => uidsWith(snap, 'suspect').has(f.uid));
  assert.ok(scn && feat, '対象が無い');
  let revision = snap.revision;
  for (const el of [scn, feat]) {
    const r = await review(el.uid, revision);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.exitCode, 0, j.stderr);
    revision = j.snapshot.revision;
    assert.notEqual(revision, snap.revision);
    const mine = Object.entries(j.snapshot.status.elements).find(([u]) => u === el.uid)?.[1].marks.map((m) => m.name) ?? [];
    assert.ok(!mine.includes('unreviewed') && !mine.includes('suspect'), `GUI: ${mine}`);
    const lines = cli(dir, 'status').stdout.split('\n').filter((l) => l.includes(el.uid));
    assert.ok(lines.every((l) => !/unreviewed|suspect/.test(l)), `CLI: ${lines.join('\n')}`);
  }
  assert.deepEqual(files(), [scn.path, feat.path].sort());
  for (const el of [scn, feat]) {
    const before = parse(git(dir, 'show', `HEAD:${el.path}`));
    const after = parse(readFileSync(join(dir, el.path), 'utf8'));
    const { reviewed: rb, ...restB } = before, { reviewed: ra, ...restA } = after;
    assert.deepEqual(restA, restB);
    assert.notDeepEqual(ra, rb);
  }
});
