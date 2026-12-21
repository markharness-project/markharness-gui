// 実験 (f)：Viewed の印の保存先。node storage.mjs <一時フォルダー>
// 同じポートでサーバーを起動し直し、ブラウザ（同じプロファイル）も起動し直して、localStorage とサーバーのメモリに何が残るかを見る。
import { createServer } from 'node:http';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const profile = join(process.argv[2], 'profile');
const PORT = 4199;
const page = `<!doctype html><script>
  window.save = async (v) => { localStorage.setItem('marks', v); await fetch('/mem', { method: 'POST', body: v }); };
  window.load = async () => ({ local: localStorage.getItem('marks'), memory: await (await fetch('/mem')).text() });
</script>`;
const start = () => {
  let mem = '';
  const s = createServer(async (req, res) => {
    if (req.url === '/mem' && req.method === 'POST') { mem = ''; for await (const c of req) mem += c; return res.end('ok'); }
    if (req.url === '/mem') return res.end(mem);
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
  });
  return new Promise((ok) => s.listen(PORT, '127.0.0.1', () => ok(s)));
};
const open = async (host = '127.0.0.1') => {
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chrome' });
  const p = ctx.pages()[0] ?? (await ctx.newPage());
  await p.goto(`http://${host}:${PORT}/`);
  return { ctx, p };
};
const log = (what, v) => console.log(what.padEnd(36), JSON.stringify(v));

let server = await start();
let { ctx, p } = await open();
await p.evaluate(() => window.save('A,B'));
log('付けた直後', await p.evaluate(() => window.load()));
await p.reload();
log('ページを再読み込み', await p.evaluate(() => window.load()));
await ctx.close();
({ ctx, p } = await open());
log('ブラウザを起動し直す', await p.evaluate(() => window.load()));
await ctx.close();
await new Promise((ok) => { server.close(ok); server.closeAllConnections(); });
server = await start();
({ ctx, p } = await open());
log('サーバーを起動し直す', await p.evaluate(() => window.load()));
await p.goto(`http://localhost:${PORT}/`);
log('localhost で開く（127.0.0.1 と別の origin）', await p.evaluate(() => window.load()));
await ctx.close();
await new Promise((ok) => { server.close(ok); server.closeAllConnections(); });
