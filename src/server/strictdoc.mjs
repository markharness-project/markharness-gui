// strictdoc export の JSON を OS の一時ディレクトリに書いて読み、消す。対象プロジェクトには書かない。
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from './status.mjs';

const node = (n) => {
  if (n._NODE_TYPE === 'SECTION') return { type: 'section', title: n.TITLE, nodes: (n.NODES ?? []).map(node) };
  if (n._NODE_TYPE === 'REQUIREMENT') return { type: 'requirement', title: n.TITLE ?? '', uid: n.UID ?? null, mid: n.MID, status: n.STATUS ?? null, statement: n.STATEMENT ?? '' };
  return { type: 'text', statement: n.STATEMENT ?? '' };
};

export async function readStrictdoc(root) {
  const dir = await mkdtemp(join(tmpdir(), 'mhgui-sd-'));
  try {
    const r = await run('strictdoc', ['export', '--formats', 'json', '--output-dir', dir, '.'], root);
    if (r.exitCode !== 0) return { error: r.stderr || r.stdout };
    const j = JSON.parse(await readFile(join(dir, 'json', 'index.json'), 'utf8'));
    return { documents: j.DOCUMENTS.map((d) => ({ title: d.TITLE, nodes: (d.NODES ?? []).map(node) })) };
  } catch (e) {
    return { error: String(e.message) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function statementsByMid(sd) {
  const map = new Map();
  const walk = (n) => { if (n.type === 'requirement') map.set(n.mid, n.statement); else n.nodes?.forEach(walk); };
  sd.documents?.forEach((d) => d.nodes.forEach(walk));
  return map;
}
