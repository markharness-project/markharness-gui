import { LABELS } from './labels.js';
import { REVIEWABLE } from './marks.js';
import { esc } from './html.js';
import { recording } from './recording.js';

const KINDS = ['requirement', 'feature', 'scenario', 'binding'];
const NODE_W = { requirement: 140, feature: 190, scenario: 280, binding: 190 };
const GAP = 14, ROW_H = 22, CHAR_W = 280 / 38;
// 文字の幅。日本語の字は、英字の2倍に数える。
const cells = (s) => [...s].reduce((n, c) => n + (c < '\u0100' ? 1 : 2), 0);
const COL_X = KINDS.map((_, i) => 6 + KINDS.slice(0, i).reduce((x, k) => x + NODE_W[k] + GAP, 0));

function featuresAround(snap, focus) {
  const feats = snap.features;
  if (!focus) return feats.map((f) => f.uid);
  if (feats.some((f) => f.uid === focus)) return [focus];
  const s = snap.scenarios.find((x) => x.uid === focus);
  if (s) return [s.feature];
  return feats.filter((f) => f.satisfies.includes(focus)).map((f) => f.uid);
}

const todoOf = (snap, uid) =>
  recording.has(uid) ? LABELS.recording
  : (snap.marks[uid] ?? []).filter((m) => REVIEWABLE.has(m.name)).map((m) => LABELS.marks[m.name]).join(LABELS.todoSeparator);

export function buildGraph(snap, focus) {
  const feats = snap.features, scns = snap.scenarios;
  const featureUids = featuresAround(snap, focus);
  const fs = feats.filter((f) => featureUids.includes(f.uid));
  const ss = scns.filter((s) => featureUids.includes(s.feature));
  const bs = ss.filter((s) => s.binding).map((s) => s.binding);
  const reqUids = new Set(fs.flatMap((f) => f.satisfies));
  if (focus) reqUids.add(focus);
  const rs = snap.requirements.filter((r) => reqUids.has(r.uid));
  const nodes = [
    ...rs.map((r) => ({ kind: 'requirement', id: r.uid, label: r.id, href: r.uid, title: r.title })),
    ...fs.map((f) => ({ kind: 'feature', id: f.uid, label: f.id, href: f.uid, todo: todoOf(snap, f.uid) })),
    ...ss.map((s) => ({ kind: 'scenario', id: s.uid, label: s.id, href: s.uid, todo: todoOf(snap, s.uid) })),
    ...bs.map((b) => ({ kind: 'binding', id: `b:${b.case_uid}`, label: `${b.mode}: ${b.targets?.[0].path ?? LABELS.manual}`, href: b.case_uid })),
  ];
  const edges = [
    ...fs.flatMap((f) => f.satisfies.filter((u) => reqUids.has(u)).map((u) => [f.uid, u])),
    ...ss.map((s) => [s.uid, s.feature]),
    ...bs.map((b) => [`b:${b.case_uid}`, b.case_uid]),
  ];
  return { nodes, edges };
}

function lineage(edges, start) {
  const walk = (from, to) => {
    const seen = new Set([start]);
    for (const stack = [start]; stack.length;) {
      const x = stack.pop();
      for (const e of edges) if (e[from] === x && !seen.has(e[to])) { seen.add(e[to]); stack.push(e[to]); }
    }
    return seen;
  };
  return new Set([...walk(0, 1), ...walk(1, 0)]);
}

export function graphSvg(snap, focus, sel) {
  const { nodes, edges } = buildGraph(snap, focus);
  const related = sel && nodes.some((n) => n.id === sel) ? lineage(edges, sel) : null;
  const pos = new Map();
  const cols = KINDS.map((k) => nodes.filter((n) => n.kind === k));
  const parentOf = new Map(edges.map(([a, b]) => [a, b]));
  const rank = (n) => pos.get(parentOf.get(n.id))?.y ?? 0;
  cols.forEach((col, ci) => {
    if (ci >= 2) col.sort((a, b) => rank(a) - rank(b));
    col.forEach((n, ri) => pos.set(n.id, { x: COL_X[ci], y: 34 + ri * ROW_H, w: NODE_W[n.kind] }));
  });
  const rows = Math.max(1, ...cols.map((c) => c.length));
  const W = COL_X.at(-1) + NODE_W.binding + 6, H = 44 + rows * ROW_H;
  const hot = (a, b) => focus && (a === focus || b === focus);
  const line = ([a, b]) => {
    const p = pos.get(a), q = pos.get(b);
    if (!p || !q) return '';
    const [l, r] = p.x < q.x ? [p, q] : [q, p];
    const cls = [hot(a, b) && 'hot', related && (related.has(a) && related.has(b) ? 'rel' : 'dim')].filter(Boolean).join(' ');
    return `<line class="${cls}" x1="${l.x + l.w}" y1="${l.y + 8}" x2="${r.x}" y2="${r.y + 8}"/>`;
  };
  const box = (n) => {
    const p = pos.get(n.id);
    const note = n.todo || n.title;
    const fits = Math.floor(p.w / CHAR_W);
    const room = n.todo ? fits - cells(n.todo) - 1 : fits;
    const text = n.label.length > room ? `${n.label.slice(0, room - 1)}…` : n.label;
    const selected = sel && n.href === sel && n.kind !== 'binding';
    const relation = related && !selected && (related.has(n.id) ? 'rel' : 'dim');
    const cls = [n.id === focus && 'focus', n.todo && 'todo', selected && 'sel', relation].filter(Boolean).join(' ');
    const mark = n.todo ? `<text class="mark" x="${p.x + p.w - 6}" y="${p.y + 7}" text-anchor="end">${esc(n.todo)}</text>` : '';
    return `<a href="#/el/${n.href}" class="${cls}" data-kind="${n.kind}" data-uid="${esc(n.id)}"${selected ? ' aria-current="true"' : ''}${n.todo ? ` data-todo="${esc(n.todo)}"` : ''}><rect x="${p.x}" y="${p.y - 6}" width="${p.w}" height="18" rx="3"/><text x="${p.x + 6}" y="${p.y + 7}">${esc(text)}</text>${mark}<title>${esc(note ? LABELS.nodeTitle(n.label, note) : n.label)}</title></a>`;
  };
  const todoCount = (col) => col.filter((n) => n.todo).length;
  const heads = KINDS.map((k, i) => `<text class="colh" x="${COL_X[i]}" y="16">${LABELS.columnHead(LABELS.kinds[k], cols[i].length, todoCount(cols[i]))}</text>`).join('');
  return `<svg class="graph" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${edges.map(line).join('')}${heads}${nodes.map(box).join('')}</svg>`;
}
