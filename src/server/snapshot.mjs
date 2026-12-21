import { readStatus, marksOf, viewKeysOf } from './status.mjs';

const EMPTY = { requirements: [], features: [], scenarios: [] };

export async function buildSnapshot({ project, bin }) {
  const { json, failure } = await readStatus(bin, project);
  const { errors = [], ...elements } = json ?? {};
  const body = errors.length || failure ? EMPTY : elements;
  return { project, loadedAt: new Date().toISOString(), ...body, marks: marksOf(body), viewKeys: viewKeysOf(body), errors, failure: failure ?? null };
}
