// markharness status の出力のパース（純粋関数）と実行。行の形は markharness/src/cli.rs の print_report。
import { spawn } from 'node:child_process';

const MARKS = ['unreviewed', 'suspect', 'dangling', 'unguaranteed', 'binding_stale'];
const SPLIT = new RegExp(`, (?=(?:${MARKS.join('|')})(?: \\(|$))`);
const UID = '[0-9A-Z]{26}';

export function parseMarks(text) {
  return text.split(SPLIT).map((m) => {
    const x = /^(\w+)(?: \((.*)\))?$/s.exec(m);
    return { name: x[1], detail: x[2] ?? null };
  });
}

function addMarks(entry, marks) {
  for (const m of marks) if (!entry.marks.some((e) => e.name === m.name && e.detail === m.detail)) entry.marks.push(m);
}

// featureUidById: UID が行に無い機能を、表示IDから引く
export function parseStatus(raw, featureUidById = new Map()) {
  const report = { requirements: {}, elements: {}, missingRequirements: [], summary: null, raw };
  const touch = (uid, kind, marks) => {
    const e = (report.elements[uid] ??= { kind, marks: [] });
    addMarks(e, marks);
  };
  for (const line of raw.split(/\r?\n/)) {
    let m;
    if ((m = /^\(missing requirement (\S+)\)$/.exec(line))) report.missingRequirements.push(m[1]);
    else if ((m = /^Listed (\d+) of (\d+) requirements\.$/.exec(line))) report.summary = { ...report.summary, listed: +m[1], requirements: +m[2] };
    else if ((m = /^Manual verification: (\d+) of (\d+) scenarios\.$/.exec(line))) report.summary = { ...report.summary, manual: +m[1], scenarios: +m[2] };
    else if ((m = new RegExp(`^  feature (\\S+?)(?: \\[(${UID})\\])?(?:: (.*))?$`).exec(line))) {
      const uid = m[2] ?? featureUidById.get(m[1]);
      if (uid) touch(uid, 'feature', m[3] ? parseMarks(m[3]) : []);
    } else if ((m = new RegExp(`^    scenario (\\S+) \\((\\w+)\\) \\[(${UID})\\](?:: (.*))?$`).exec(line))) touch(m[3], 'scenario', m[4] ? parseMarks(m[4]) : []);
    else if ((m = /^(\S+)(?: \[(.*)\])?$/.exec(line))) report.requirements[m[1]] = m[2] ? m[2].split(', ') : [];
  }
  return report;
}

export function run(cmd, args, cwd) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, windowsHide: true });
    let stdout = '', stderr = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('error', (e) => resolve({ exitCode: -1, stdout, stderr: String(e.message) }));
    p.on('close', (code) => resolve({ exitCode: code, stdout, stderr }));
  });
}

export async function readStatus(bin, root, featureUidById) {
  const r = await run(bin, ['status'], root);
  if (r.exitCode !== 0 && r.exitCode !== 1) return { error: r.stderr || r.stdout, exitCode: r.exitCode };
  return parseStatus(r.stdout, featureUidById);
}
