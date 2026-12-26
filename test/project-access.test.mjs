import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { request } from 'node:http';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { parse } from 'yaml';
import { git } from './helpers.mjs';
import { serve, closeAll, files, states } from './server.mjs';

after(closeAll);

test('only-reviewed-is-written: 差分の表示から記録までを通しても、変わるのは記録した要素の reviewed だけ', async () => {
  const s = await serve();
  const refs = () => [git(s.dir, 'for-each-ref'), git(s.dir, 'worktree', 'list'), git(s.dir, 'rev-parse', 'HEAD')];
  const before = refs();
  // 確認したことがある Feature と、確認したことがない Scenario。
  const items = [s.item('login'), s.item('report-21')];
  const diff = await (await s.call(`/api/diff/${items[0].uid}`)).json();
  assert.equal(diff.base, 'found');
  assert.deepEqual(files(s.dir), []);
  assert.deepEqual((await s.review(items)).results.map((r) => r.outcome), ['recorded', 'recorded']);
  const paths = items.map(({ uid }) => [...s.snap.features, ...s.snap.scenarios].find((e) => e.uid === uid).path);
  assert.deepEqual(files(s.dir), [...paths].sort());
  for (const path of paths) {
    const { reviewed: was, ...restWas } = parse(git(s.dir, 'show', `HEAD:${path}`));
    const { reviewed: now, ...restNow } = parse(readFileSync(join(s.dir, path), 'utf8'));
    assert.deepEqual(restNow, restWas);
    assert.notDeepEqual(now, was);
  }
  assert.deepEqual(refs(), before);
});

test('listens-on-loopback: 127.0.0.1 だけで待ち受ける', async () => {
  const s = await serve();
  const accepts = (host) => new Promise((ok) => {
    const c = connect({ host, port: s.port, timeout: 5000 });
    const done = (yes) => { c.destroy(); ok(yes); };
    c.once('connect', () => done(true)).once('error', () => done(false)).once('timeout', () => done(false));
  });
  // この機械のほかのアドレス。0.0.0.0 や :: で待ち受けていれば、このどれかにつながる。
  // fe80:: で始まるアドレスは、インターフェースの指定が要るので除く。:: で待ち受けていることは、::1 で分かる。
  const own = Object.values(networkInterfaces()).flat().filter((a) => !a.scopeid).map((a) => a.address);
  const others = [...new Set(['127.0.0.2', '::1', ...own])].filter((a) => a !== '127.0.0.1');
  assert.equal(await accepts('127.0.0.1'), true);
  assert.deepEqual(await Promise.all(others.map(async (a) => [a, await accepts(a)])), others.map((a) => [a, false]));
});

test('rejects-other-host: Host が違えば 403 を返し、内容を返さない', async () => {
  const s = await serve();
  const res = await new Promise((ok) => request({ host: '127.0.0.1', port: s.port, path: '/api/snapshot', headers: { Host: `evil.example:${s.port}` } }, (r) => {
    let body = '';
    r.on('data', (d) => (body += d)).on('end', () => ok({ status: r.statusCode, body: JSON.parse(body) }));
  }).end());
  assert.equal(res.status, 403);
  assert.deepEqual(Object.keys(res.body), ['error']);
});

test('rejects-post-without-header: 独自ヘッダーの無い POST は 403 で、記録しない', async () => {
  const s = await serve();
  const res = await fetch(`${s.base}/api/review`, { method: 'POST', body: JSON.stringify({ items: [s.item('report-21')] }) });
  assert.equal(res.status, 403);
  assert.deepEqual(files(s.dir), []);
  assert.ok(states(s.dir, 'report-21').includes('unreviewed'));
});

test('記録の要求の形が不正なら 400', async () => {
  const s = await serve();
  for (const items of [[], [{ uid: 'x', key: 'y' }], [{ uid: s.item('report-21').uid }]]) assert.equal((await s.review(items)).status, 400);
  assert.deepEqual(files(s.dir), []);
});
