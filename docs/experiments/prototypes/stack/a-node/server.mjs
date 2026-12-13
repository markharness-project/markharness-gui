import http from 'node:http'; import { execFile } from 'node:child_process'; import YAML from 'yaml';
const [root, mh] = [process.env.MH_ROOT, process.env.MH_BIN];
const page = `<!doctype html><meta charset=utf-8><div id=o>loading</div><script type=module>const r=await fetch('/api/status');document.getElementById('o').textContent=JSON.stringify(await r.json())</script>`;
http.createServer((q, s) => {
  if (q.url === '/api/status') return execFile(mh, ['status'], { cwd: root }, (e, out) => { s.setHeader('content-type','application/json'); s.end(JSON.stringify({ lines: out.split('\n').length, yaml: typeof YAML.parse })); });
  s.setHeader('content-type','text/html'); s.end(page);
}).listen(Number(process.env.PORT || 4101), '127.0.0.1', () => console.log('ready'));
