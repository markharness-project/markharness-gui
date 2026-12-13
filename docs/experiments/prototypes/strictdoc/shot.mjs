import { chromium } from '../exp-graph/node_modules/playwright/index.mjs'; import http from 'node:http'; import { readFileSync } from 'node:fs';
const SD = process.argv[2];
const types = { html: 'text/html', json: 'application/json', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png' };
const srv = http.createServer((q, s) => { let f = decodeURIComponent(new URL(q.url, 'http://x').pathname); f = f.startsWith('/sdhtml/') ? SD + f.slice(7) : '.' + (f === '/' ? '/index.html' : f);
  try { s.setHeader('content-type', types[f.split('.').pop()] || 'application/octet-stream'); s.end(readFileSync(f)); } catch { s.statusCode = 404; s.end(); } }).listen(4111);
const b = await chromium.launch({ channel: 'chrome' }); const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
for (const v of ['json', 'html']) { await p.goto(`http://127.0.0.1:4111/?v=${v}`); await p.waitForFunction(() => window.RENDERED); await p.waitForTimeout(800); await p.screenshot({ path: `sd-${v}.png` }); console.log(v, await p.textContent('#info')); }
await b.close(); srv.close();
