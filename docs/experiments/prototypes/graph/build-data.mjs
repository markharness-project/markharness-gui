import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import YAML from 'yaml';
const base = join(process.argv[2], '.markharness'); const y = (p) => YAML.parse(readFileSync(p, 'utf8'));
const nodes = [], edges = [];
for (const f of readdirSync(join(base,'requirements')).filter(f=>f.endsWith('.yml'))) { const r = y(join(base,'requirements',f)); nodes.push({ id:r.uid, kind:'requirement', label:r.id }); }
for (const d of readdirSync(join(base,'features'))) { const fp=join(base,'features',d,'feature.yml'); if(!existsSync(fp)) continue; const f=y(fp);
  nodes.push({ id:f.uid, kind:'feature', label:f.id }); f.satisfies.forEach(u=>edges.push({ s:f.uid, t:u }));
  for (const n of readdirSync(join(base,'features',d)).filter(n=>n.endsWith('.yml')&&n!=='feature.yml')) { const s=y(join(base,'features',d,n)); nodes.push({ id:s.uid, kind:'scenario', label:s.id }); edges.push({ s:s.uid, t:f.uid }); } }
for (const f of readdirSync(join(base,'bindings')).filter(f=>f.endsWith('.yml'))) { const b=y(join(base,'bindings',f)); const id='B'+b.case_uid; nodes.push({ id, kind:'binding', label:b.mode + (b.targets? ' '+b.targets.map(t=>t.path).join(','):'') }); edges.push({ s:id, t:b.case_uid }); }
writeFileSync('data.js', 'window.DATA=' + JSON.stringify({ nodes, edges }));
console.log(nodes.length, 'nodes', edges.length, 'edges');
