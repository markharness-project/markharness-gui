// usage: node measure.mjs <dir> <port> <installCmd|-> <startCmd>
import { spawn, execSync } from 'node:child_process';
const [dir, port, install, start] = process.argv.slice(2);
const t0 = Date.now();
if (install !== '-') execSync(install, { cwd: dir, stdio: 'ignore', shell: true });
const tInstall = Date.now() - t0;
const t1 = Date.now();
const p = spawn(start, { cwd: dir, shell: true, env: { ...process.env, PORT: port } });
let ready;
p.stdout.on('data', (d) => { if (!ready && /ready/.test(d)) ready = Date.now() - t1; });
while (!ready) await new Promise((r) => setTimeout(r, 20));
const page = await (await fetch(`http://127.0.0.1:${port}/`)).text();
const t2 = Date.now();
const api = await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
const tApi = Date.now() - t2;
console.log(JSON.stringify({ dir: dir.split(/[\\/]/).pop(), installMs: tInstall, serverReadyMs: ready, statusApiMs: tApi, pageBytes: page.length, api }));
execSync(process.platform === 'win32' ? `taskkill /pid ${p.pid} /T /F` : `kill ${p.pid}`, { stdio: 'ignore' });
process.exit(0);
