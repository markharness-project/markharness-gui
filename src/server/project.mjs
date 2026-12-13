// .markharness/ を読む（fs の殻）と revision の計算。
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';
import { parseRequirement, parseFeature, parseScenario, parseBinding } from './model.mjs';

const ymls = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.yml')).sort() : []);
const posix = (p) => p.split(sep).join('/');

export function readProject(root) {
  const base = join(root, '.markharness');
  const loadErrors = [];
  const out = { requirements: [], features: [], scenarios: [], bindings: [], loadErrors };
  const load = (file, fn) => {
    try { return fn(readFileSync(file, 'utf8'), posix(relative(root, file))); }
    catch (e) { loadErrors.push(`${posix(relative(root, file))}: ${e.message}`); return null; }
  };
  for (const f of ymls(join(base, 'requirements'))) {
    const r = load(join(base, 'requirements', f), (t) => parseRequirement(t));
    if (r) out.requirements.push(r);
  }
  const featureDirs = existsSync(join(base, 'features')) ? readdirSync(join(base, 'features'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort() : [];
  const uidById = new Map();
  for (const d of featureDirs) {
    const f = load(join(base, 'features', d, 'feature.yml'), parseFeature);
    if (f) { out.features.push(f); uidById.set(f.id, f.uid); }
  }
  for (const d of featureDirs) {
    for (const f of ymls(join(base, 'features', d)).filter((n) => n !== 'feature.yml')) {
      const s = load(join(base, 'features', d, f), (t, p) => parseScenario(t, p, uidById, d));
      if (s) out.scenarios.push(s);
    }
  }
  for (const f of ymls(join(base, 'bindings'))) {
    const b = load(join(base, 'bindings', f), parseBinding);
    if (b) out.bindings.push(b);
  }
  return out;
}

function* walk(dir, root) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (['.git', 'node_modules', 'target'].includes(e.name)) continue;
      if (p === join(root, '.markharness', 'generated')) continue;
      yield* walk(p, root);
    } else if (p.startsWith(join(root, '.markharness')) || e.name.endsWith('.sdoc')) yield p;
  }
}

// .markharness/**（generated を除く）と *.sdoc の内容の sha256
export function revisionOf(root) {
  const files = [...walk(root, root)].map((p) => posix(relative(root, p))).sort();
  const h = createHash('sha256');
  for (const f of files) h.update(f).update('\0').update(readFileSync(join(root, f))).update('\0');
  return h.digest('hex');
}
