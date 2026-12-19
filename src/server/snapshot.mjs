import { revisionOf } from './project.mjs';
import { readStatus, marksOf } from './status.mjs';

const EMPTY = { requirements: [], features: [], scenarios: [] };

export async function buildSnapshot({ project, bin }) {
  const revision = revisionOf(project);
  const { json, failure } = await readStatus(bin, project);
  const { errors = [], ...elements } = json ?? {};
  const body = errors.length || failure ? EMPTY : elements;
  return { project, loadedAt: new Date().toISOString(), revision, ...body, marks: marksOf(body), errors, failure: failure ?? null };
}
