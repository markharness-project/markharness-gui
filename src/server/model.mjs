// .markharness/ の YAML を要素にする。形は markharness/src/model.rs に合わせる。判定はしない。
import { parse } from 'yaml';

export function parseRequirement(text) {
  const y = parse(text);
  const body = y.source ? { mid: y.source.mid, statement: null } : { statement: y.statement };
  return { uid: y.uid, id: y.id, status: y.status, origin: y.origin, body, unknowns: y.unknowns ?? [] };
}

export function parseFeature(text, path) {
  const y = parse(text);
  return {
    uid: y.uid, id: y.id, title: y.title, authored_by: y.authored_by, description: y.description,
    satisfies: y.satisfies ?? [], procedures: y.procedures ?? {}, reviewed: y.reviewed ?? null, path,
  };
}

export function parseScenario(text, path, featureUidById, featureId) {
  const y = parse(text);
  return {
    uid: y.uid, id: y.id, title: y.title, feature: featureUidById.get(featureId) ?? null, authored_by: y.authored_by,
    steps: y.steps ?? [], results: y.results ?? [], reviewed: y.reviewed ?? null, path,
  };
}

export function parseBinding(text) {
  const y = parse(text);
  return {
    case_uid: y.case_uid, mode: y.mode,
    targets: (y.targets ?? []).map((t) => ({ path: t.path, keyword: t.keyword })),
  };
}
