import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';

const posix = (p) => p.split(sep).join('/');

function* revisionInputs(dir, root) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (['.git', 'node_modules', 'target'].includes(e.name)) continue;
      if (p === join(root, '.markharness', 'generated')) continue;
      yield* revisionInputs(p, root);
    } else if (p.startsWith(join(root, '.markharness')) || e.name.endsWith('.sdoc')) yield p;
  }
}

export function revisionOf(root) {
  const files = [...revisionInputs(root, root)].map((p) => posix(relative(root, p))).sort();
  const h = createHash('sha256');
  for (const f of files) h.update(f).update('\0').update(readFileSync(join(root, f))).update('\0');
  return h.digest('hex');
}
