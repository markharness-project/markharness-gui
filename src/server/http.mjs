import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSnapshot } from './snapshot.mjs';
import { revisionOf } from './project.mjs';
import { run } from './status.mjs';

const PUBLIC = join(fileURLToPath(import.meta.url), '..', '..', '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

export function createApp({ project, bin }) {
  let snapshot = null;
  let queue = Promise.resolve();
  const oneAtATime = (fn) => (queue = queue.then(fn, fn));
  // 表示した内容から、この GUI 自身の review だけでたどり着いた revision の集合。外での編集が入ると作り直す。
  // 集合の中の revision はどれも StrictDoc のファイルが同じなので、組み直しで StrictDoc の結果を使い回せる。
  let ownLineage = new Set();
  const rebuild = async (strictdoc) => {
    snapshot = await buildSnapshot({ project, bin, strictdoc });
    if (!ownLineage.has(snapshot.revision)) ownLineage = new Set([snapshot.revision]);
    return snapshot;
  };
  const reload = () => oneAtATime(() => rebuild());

  const waiting = [];
  const recordWaiting = () => oneAtATime(async () => {
    const batch = waiting.splice(0);
    if (!batch.length) return;
    const unchanged = ownLineage.has(revisionOf(project));
    const accepted = batch.filter((w) => unchanged && ownLineage.has(w.revision));
    for (const w of batch) if (!accepted.includes(w)) w.reply([409, { error: '表示後にファイルが変わりました。再読み込みしてください。' }]);
    if (!accepted.length) return;
    const uids = [...new Set(accepted.map((w) => w.uid))];
    const r = await run(bin, ['review', ...uids], project);
    ownLineage.add(revisionOf(project));
    await rebuild(snapshot.strictdoc);
    for (const w of accepted) w.reply([200, { ...r, uids, snapshot }]);
  });
  const review = (uid, revision) => new Promise((reply) => { waiting.push({ uid, revision, reply }); recordWaiting(); });
  const server = createServer();

  const send = (res, code, body, type = 'application/json; charset=utf-8') => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const readBody = async (req) => { let s = ''; for await (const c of req) s += c; return s; };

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
          if (!/^[0-9A-Z]{26}$/.test(body.uid ?? '')) return send(res, 400, { error: 'bad uid' });
          return send(res, ...(await review(body.uid, body.revision)));
        }
        return send(res, 404, { error: 'not found' });
      }
      if (pathname === '/api/snapshot') return send(res, 200, snapshot ?? (await reload()));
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
    close: () => new Promise((ok) => { server.close(ok); server.closeAllConnections(); }),
  };
}
