// 使い捨て。列幅の案ごとに、近傍がいちばん大きい焦点で「…」で切れるラベルの数を数える（graph.js と同じ切り方）。
// node docs/experiments/prototypes/panel/truncation.mjs [焦点の UID]（省略すると全機能を焦点にして合計する）
import { buildGraph } from '../../../../public/graph.js';
import { cloneRepo, cleanup, BIN } from '../../../../test/helpers.mjs';
import { createApp } from '../../../../src/server/http.mjs';
const app = createApp({ project: cloneRepo(), bin: BIN });
const port = await app.listen(0);
const snap = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();
await app.close();
cleanup();
const focuses = process.argv[2] ? [process.argv[2]] : snap.features.map((f) => f.uid);
const KINDS = ['requirement', 'feature', 'scenario', 'binding'];
const CHAR = 280 / 38;
const plans = { now: [280, 280, 280, 280], uniform200: [200, 200, 200, 200], perColumn: [100, 190, 320, 190], perColumn2: [140, 200, 300, 160], perColumn3: [140, 190, 280, 190], perColumn4: [140, 200, 260, 200] };
const nodes = [...new Map(focuses.flatMap((f) => buildGraph(snap, f).nodes).map((n) => [n.id, n])).values()];
for (const [name, w] of Object.entries(plans)) {
  const cut = nodes.filter((n) => { const room = Math.floor(w[KINDS.indexOf(n.kind)] / CHAR) - (n.todo ? n.todo.length * 2 + 1 : 0); return n.label.length > room; });
  const by = Object.fromEntries(KINDS.map((k) => [k, cut.filter((n) => n.kind === k).length]));
  console.log(name, 'total width', w.reduce((a, b) => a + b, 0) + 3 * 16 + 20, 'cut', cut.length, '/', nodes.length, JSON.stringify(by));
}
