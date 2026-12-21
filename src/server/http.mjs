import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSnapshot } from './snapshot.mjs';
import { createHistory } from './history.mjs';
import { run, readStatus, viewKeysOf } from './status.mjs';
import { isWaiting } from '../../public/causes.js';

const PUBLIC = join(fileURLToPath(import.meta.url), '..', '..', '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const UID = /^[0-9A-Z]{26}$/;
const KEY = /^[0-9a-f]{64}$/;

export function createApp({ project, bin }) {
  let snapshot = null;
  let chain = Promise.resolve();
  const serial = (fn) => (chain = chain.then(fn, fn));
  const history = createHistory({ project, bin });
  const rebuild = async () => (snapshot = await buildSnapshot({ project, bin }));
  const reload = () => serial(rebuild);

  // 記録を待っている要求。流している間に届いた分は、次の1回にまとめる。
  const waiting = [];
  let recording = 0;
  async function record(items) {
    const { json, failure } = await readStatus(bin, project);
    if (!json || json.errors) {
      const message = failure?.message ?? '構造エラーがあるため、記録しませんでした。';
      return items.map(({ uid }) => ({ uid, outcome: 'failed', message }));
    }
    const all = new Map([...json.features, ...json.scenarios].map((e) => [e.uid, e]));
    const keys = viewKeysOf(json);
    // 照合は要素ごと。印を付けたあとで内容が変わった要素だけを外し、残りは記録する。
    const results = items.map(({ uid, key }) => ({ uid, outcome: !all.has(uid) || !isWaiting(all.get(uid)) ? 'gone' : keys[uid] !== key ? 'changed' : 'ready' }));
    const ready = results.filter((r) => r.outcome === 'ready');
    if (!ready.length) return results;
    const once = await run(bin, ['review', ...ready.map((r) => r.uid)], project);
    if (once.exitCode === 0) for (const r of ready) r.outcome = 'recorded';
    else {
      // 1回で呼ぶと1件の失敗で何も記録されないので、1件ずつ呼び直して、失敗した要素だけを残す。
      for (const r of ready) {
        const one = await run(bin, ['review', r.uid], project);
        Object.assign(r, one.exitCode === 0 ? { outcome: 'recorded' } : { outcome: 'failed', message: (one.stderr || one.stdout).trim() });
      }
    }
    return results;
  }
  const drain = () => serial(async () => {
    const batch = waiting.splice(0);
    if (!batch.length) return;
    try {
      const items = [...new Map(batch.flatMap((w) => w.items).map((i) => [i.uid, i])).values()];
      const results = await record(items);
      await rebuild();
      for (const w of batch) w.reply([200, { results: results.filter((r) => w.items.some((i) => i.uid === r.uid)), snapshot }]);
    } catch (e) {
      for (const w of batch) w.reply([500, { error: String(e.stack ?? e) }]);
    } finally {
      recording -= batch.reduce((n, w) => n + w.items.length, 0);
    }
  });
  const review = (items) => new Promise((reply) => { recording += items.length; waiting.push({ items, reply }); drain(); });

  const server = createServer();
  const send = (res, code, body, type = 'application/json; charset=utf-8') => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const readBody = async (req) => { let s = ''; for await (const c of req) s += c; return s; };
  const current = async () => snapshot ?? (await reload());

  server.on('request', async (req, res) => {
    try {
      const port = server.address().port;
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return send(res, 403, { error: 'bad host' });
      const { pathname } = new URL(req.url, 'http://x');
      if (req.method === 'POST') {
        if (req.headers['x-markharness-gui'] !== '1') return send(res, 403, { error: 'missing X-Markharness-Gui header' });
        if (pathname === '/api/reload') return send(res, 200, await reload());
        if (pathname === '/api/review') {
          let body;
          try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'bad json' }); }
          const items = body?.items;
          if (!Array.isArray(items) || !items.length || items.length > 1000 || !items.every((i) => UID.test(i?.uid ?? '') && KEY.test(i?.key ?? ''))) return send(res, 400, { error: 'bad items' });
          return send(res, ...(await review(items.map(({ uid, key }) => ({ uid, key })))));
        }
        return send(res, 404, { error: 'not found' });
      }
      if (pathname === '/api/snapshot') return send(res, 200, { ...(await current()), recording });
      const d = /^\/api\/diff\/([0-9A-Z]{26})$/.exec(pathname);
      if (d) {
        const snap = await current();
        const el = [...snap.features, ...snap.scenarios].find((e) => e.uid === d[1]);
        if (!el) return send(res, 404, { error: 'not found' });
        const key = snap.viewKeys[el.uid];
        return send(res, 200, { key, ...(await history.diffOf(snap, el, key)) });
      }
      const rel = normalize(pathname === '/' ? '/index.html' : pathname);
      if (rel.includes('..')) return send(res, 404, 'not found', 'text/plain');
      try { send(res, 200, await readFile(join(PUBLIC, rel)), TYPES[extname(rel)] ?? 'application/octet-stream'); }
      catch { send(res, 404, 'not found', 'text/plain'); }
    } catch (e) {
      send(res, 500, { error: String(e.stack ?? e) });
    }
  });

  return {
    server,
    async listen(port = 0) {
      await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
      await reload();
      return server.address().port;
    },
    close: async () => {
      await new Promise((ok) => { server.close(ok); server.closeAllConnections(); });
      await history.close();
    },
  };
}
