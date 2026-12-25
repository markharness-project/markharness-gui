import { makeProject, cleanup, cli, git } from './helpers.mjs';
import { startGui, stopGuis } from './gui.mjs';

// テスト用のプロジェクトを開いた GUI。closeAll で全部止める。
export async function serve(prepare, env) {
  const dir = makeProject(prepare);
  const { base } = await startGui(dir, { env });
  const call = (path, { method = 'GET', headers = {}, body } = {}) =>
    fetch(base + path, { method, headers: { ...(method === 'POST' ? { 'X-Markharness-Gui': '1' } : {}), ...headers }, body: body && JSON.stringify(body) });
  const snap = await (await call('/api/snapshot')).json();
  const review = async (items) => { const r = await call('/api/review', { method: 'POST', body: { items } }); return { status: r.status, ...(await r.json()) }; };
  const item = (id) => { const e = [...snap.features, ...snap.scenarios].find((x) => x.id === id); return { uid: e.uid, key: snap.viewKeys[e.uid] }; };
  return { dir, base, call, snap, review, item, port: new URL(base).port };
}
export const closeAll = async () => { await stopGuis(); await cleanup(); };

export const files = (dir) => git(dir, 'status', '--porcelain').split('\n').filter(Boolean).map((l) => l.slice(3)).sort();
export const states = (dir, id) => {
  const j = JSON.parse(cli(dir, 'status', '--json').stdout);
  return [...j.features, ...j.scenarios].find((e) => e.id === id).states.map((s) => s.state);
};
export const outcomes = (r) => Object.fromEntries(r.results.map((x) => [x.uid, x.outcome]));
