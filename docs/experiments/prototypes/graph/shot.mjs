import { chromium } from 'playwright'; import http from 'node:http'; import { readFileSync } from 'node:fs';
const srv = http.createServer((q, s) => { const f = new URL(q.url, 'http://x').pathname.slice(1) || 'index.html'; try { s.setHeader('content-type', f.endsWith('html') ? 'text/html' : 'text/javascript'); s.end(readFileSync(f)); } catch { s.statusCode = 404; s.end(); } }).listen(4110);
const b = await chromium.launch({ channel: 'chrome' }); const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
const FOCUS = '01M9ASS3P9TVBR7PDTNNBE27R3'; // dev-flow-operation
for (const v of ['cy', 'svg']) for (const focus of ['', FOCUS]) {
  await p.goto(`http://127.0.0.1:4110/?v=${v}&focus=${focus}`); await p.waitForFunction(() => window.RENDERED); await p.waitForTimeout(300);
  const name = `graph-${v}-${focus ? 'focus' : 'all'}.png`; await p.screenshot({ path: name }); console.log(name, await p.textContent('#info'));
}
await b.close(); srv.close();
