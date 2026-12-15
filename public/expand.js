// 規則は markharness/src/expand.rs に合わせる。同じ機能の共通手順だけを引き、入れ子は無い。
export function expandSteps(steps, procedures) {
  return steps.flatMap((step) => {
    if (typeof step === 'string') return [{ text: step }];
    const name = (step.use ?? '').trim();
    if (!name) return [{ error: { empty: true } }];
    const texts = procedures?.[name];
    return texts ? texts.map((text) => ({ text, from: name })) : [{ error: { unknown: name } }];
  });
}
