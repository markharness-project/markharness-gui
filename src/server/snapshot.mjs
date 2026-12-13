// project / status / strictdoc を並列に呼んで Snapshot を組む。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readProject, revisionOf } from './project.mjs';
import { readStatus } from './status.mjs';
import { readStrictdoc, statementsByMid } from './strictdoc.mjs';

export async function buildSnapshot({ project, bin }) {
  const revision = revisionOf(project);
  const p = readProject(project);
  const featureUidById = new Map(p.features.map((f) => [f.id, f.uid]));
  const usesStrictdoc = p.requirements.some((r) => r.body.mid) || existsSync(join(project, 'strictdoc_config.py'));
  const [status, strictdoc] = await Promise.all([
    readStatus(bin, project, featureUidById),
    usesStrictdoc ? readStrictdoc(project) : null,
  ]);
  if (strictdoc?.documents) {
    const byMid = statementsByMid(strictdoc);
    for (const r of p.requirements) if (r.body.mid) r.body.statement = byMid.get(r.body.mid) ?? null;
  }
  const { loadErrors, ...rest } = p;
  return { project, loadedAt: new Date().toISOString(), revision, ...rest, status, strictdoc, loadErrors };
}
