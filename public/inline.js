// 行の中の差分。1文字ずつの LCS で、消えた字と足された字の並びを返す。git の word-diff は日本語の行をまとめて置き換えるか、1バイトずつ切って文字化けするので使わない。
// 長さの積の表を作るので、長すぎる行の組には使わない（行全体を変わったものとして出す）。
const LIMIT = 4_000_000;

export function inlineRuns(a, b) {
  const A = [...a], B = [...b];
  if (A.length * B.length > LIMIT) return null;
  const w = B.length + 1, dp = new Uint32Array((A.length + 1) * w);
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) dp[i * w + j] = A[i] === B[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
  const before = [], after = [];
  const push = (runs, t, s) => (runs.at(-1)?.t === t ? (runs.at(-1).s += s) : runs.push({ t, s }));
  let i = 0, j = 0;
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && A[i] === B[j]) { push(before, '=', A[i++]); push(after, '=', B[j++]); }
    else if (j >= B.length || (i < A.length && dp[(i + 1) * w + j] >= dp[i * w + j + 1])) push(before, '-', A[i++]);
    else push(after, '+', B[j++]);
  }
  return { before, after };
}
