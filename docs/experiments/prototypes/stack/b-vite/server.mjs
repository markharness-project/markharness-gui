import http from 'node:http'; import { execFile } from 'node:child_process'; import { readFileSync } from 'node:fs'; import YAML from 'yaml';
const [root, mh] = [process.env.MH_ROOT, process.env.MH_BIN];
http.createServer((q, s) => {
  if (q.url === '/api/status') return execFile(mh, ['status'], { cwd: root }, (e, out) => { s.setHeader('content-type','application/json'); s.end(JSON.stringify({ lines: out.split('\n').length, yaml: typeof YAML.parse })); });
  const f = q.url === '/' ? '/index.html' : q.url;
  try { const b = readFileSync('dist' + f); s.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : 'text/html'); s.end(b); } catch { s.statusCode = 404; s.end(); }
}).listen(Number(process.env.PORT || 4102), '127.0.0.1', () => console.log('ready'));
