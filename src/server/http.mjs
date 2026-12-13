// 経路、Host 検査、静的ファイル。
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
  let queue = Promise.resolve(); // 組み直しと review は1つずつ
  const serial = (fn) => (queue = queue.then(fn, fn));
  const reload = () => serial(async () => (snapshot = await buildSnapshot({ project, bin })));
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
          return send(res, ...(await serial(async () => {
            if (revisionOf(project) !== body.revision) return [409, { error: '表示後にファイルが変わりました。再読み込みしてください。' }];
            const r = await run(bin, ['review', body.uid], project);
            snapshot = await buildSnapshot({ project, bin });
            return [200, { ...r, snapshot }];
          })));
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
