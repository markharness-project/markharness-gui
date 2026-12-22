// 確認待ちの画面。左に一覧、右に要素ごとの差分を縦に並べる（docs/experiments.md の 6.3）。
import { LABELS } from './labels.js';
import { causesOf, rankOf, isWaiting, blockedReason } from './causes.js';
import { inlineRuns } from './inline.js';
import { esc } from './html.js';
import { errors } from './views.js';

const kindOf = (el) => (el.feature === undefined ? 'feature' : 'scenario');

// 確認待ちの要素を、原因の種類順、次に ID の順に並べる。
export function waitingItems(snap) {
  const ids = new Map([...snap.requirements, ...snap.features, ...snap.scenarios].map((e) => [e.uid, e]));
  return [...snap.features, ...snap.scenarios].filter(isWaiting)
    .map((el) => {
      const causes = causesOf(el);
      const fileOf = (k) => (k.startsWith('statement:') ? ids.get(k.slice(10))?.path : k.startsWith('file:') ? k.slice(5) : k === 'feature_description' ? ids.get(el.feature)?.path : null);
      const files = [el.path, ...causes.flatMap((c) => c.keys).map(fileOf)].filter(Boolean);
      return { el, causes, files: [...new Set(files)], blocked: blockedReason(el, (u) => ids.has(u)), key: snap.viewKeys[el.uid] };
    })
    .sort((a, b) => rankOf(a.el) - rankOf(b.el) || a.el.id.localeCompare(b.el.id));
}

function fieldLabel(key, snap) {
  if (key.startsWith('statement:')) {
    const r = snap.requirements.find((x) => x.uid === key.slice(10));
    return `${LABELS.kinds.requirement} ${r?.id ?? key.slice(10)} の本文`;
  }
  if (key.startsWith('file:')) return `検証先 ${key.slice(5)}`;
  return LABELS.fields[key] ?? key;
}

const runsHtml = (runs, tag) => runs.map((r) => (r.t === '=' ? esc(r.s) : `<${tag}>${esc(r.s)}</${tag}>`)).join('');

// hunk の中で、続けて消えた行と、その次に続けて足された行を、順に組にして、行の中の差分を付ける。
function hunkRows(h) {
  const rows = [`<tr class="hunk"><td colspan="3">${esc(h.header)}</td></tr>`];
  const ls = h.lines;
  for (let i = 0; i < ls.length;) {
    if (ls[i].t === ' ') { rows.push(row(ls[i], esc(ls[i].text))); i++; continue; }
    const del = [], ins = [];
    while (i < ls.length && ls[i].t === '-') del.push(ls[i++]);
    while (i < ls.length && ls[i].t === '+') ins.push(ls[i++]);
    const pairs = del.map((d, k) => (k < ins.length ? inlineRuns(d.text, ins[k].text) : null));
    del.forEach((d, k) => rows.push(row(d, pairs[k] ? runsHtml(pairs[k].before, 'del') : esc(d.text))));
    ins.forEach((p, k) => rows.push(row(p, pairs[k] ? runsHtml(pairs[k].after, 'ins') : esc(p.text))));
  }
  return rows.join('');
}
const row = (l, html) => `<tr class="${{ ' ': 'ctx', '-': 'del', '+': 'ins' }[l.t]}"><td class="ln">${l.a ?? ''}</td><td class="ln">${l.b ?? ''}</td><td class="code"><span class="mk">${l.t}</span>${html}</td></tr>`;

export function diffHtml(diff, snap) {
  const why = (u) => `<li>${esc(u.at ?? '')}: ${u.errors ? `構造エラー ${u.errors} 件（${esc(u.path)}: ${esc(u.message)}）` : esc(u.message)}</li>`;
  const warn = LABELS.noBase[diff.base] && `${esc(LABELS.noBase[diff.base])}${diff.base === 'unreadable' ? `<ul>${diff.unreadable.map(why).join('')}</ul>` : ''}`;
  const fields = diff.fields.map((f) => {
    const head = `<div class="fhead">${esc(fieldLabel(f.key, snap))} <span class="note">${diff.base === 'new' ? LABELS.newBase : f.at ? `${LABELS.baseAt} ${esc(f.at)}` : ''}</span></div>`;
    if (f.hunks) return `<div class="field" data-field="${esc(f.key)}">${head}<table class="diff">${f.hunks.map(hunkRows).join('')}</table></div>`;
    return `<div class="field" data-field="${esc(f.key)}">${head}<pre class="text">${esc(f.text)}</pre></div>`;
  }).join('');
  return `${warn && diff.fields.some((f) => !f.hunks) ? `<div class="warn" data-testid="no-base" data-base="${diff.base}">${warn}</div>` : ''}${fields || `<p class="note">${LABELS.noChange}</p>`}`;
}

export function reviewView(snap, { viewed, diffs, failures, notices, busy }) {
  const items = waitingItems(snap);
  const markable = items.filter((x) => !x.blocked);
  const n = markable.filter((x) => viewed.has(x.el.uid)).length;
  const list = items.map((x) => {
    const uid = x.el.uid, seen = viewed.has(uid);
    return `<li><a href="#/" data-jump="${uid}" class="${seen ? 'seen' : ''}" data-filter-text="${esc([x.el.id, ...x.files].join(' ').toLowerCase())}">
      <span class="lid">${seen ? '✓ ' : ''}${esc(x.el.id)}</span>${viewed.changed(uid) ? `<span class="tag" data-mark="changed">${LABELS.changedAfterView}</span>` : ''}
      <span class="lcause">${x.causes.map((c) => esc(c.label)).join('・')}</span><span class="lfiles">${x.files.map(esc).join('<br>')}</span></a></li>`;
  }).join('');
  const cards = items.map((x) => {
    const uid = x.el.uid, seen = viewed.has(uid), d = diffs.get(`${uid}:${x.key}`);
    const box = x.blocked ? `<span class="note">${esc(x.blocked)}</span>`
      : `<label class="viewed"><input type="checkbox" data-viewed="${uid}"${seen ? ' checked' : ''}${busy ? ' disabled' : ''}> Viewed</label>`;
    return `<details class="card" data-card="${uid}" data-filter-text="${esc([x.el.id, ...x.files].join(' ').toLowerCase())}"${seen ? '' : ' open'}>
      <summary><span class="kind">${LABELS.kinds[kindOf(x.el)]}</span> <a href="#/el/${uid}">${esc(x.el.id)}</a>
        ${x.causes.map((c) => `<span class="tag" data-cause="${c.id}">${esc(c.label)}</span>`).join('')}
        ${viewed.changed(uid) ? `<span class="tag" data-mark="changed" data-testid="changed">${LABELS.changedAfterView}</span>` : ''}${box}</summary>
      ${failures.has(uid) ? `<div class="err" data-testid="review-failed">${esc(failures.get(uid))}</div>` : ''}
      <div class="dbody" data-diff="${uid}">${d ? diffHtml(d, snap) : `<p class="loading">${LABELS.loadingDiff}</p>`}</div></details>`;
  }).join('');
  const bar = `<div class="rbar"><span data-testid="viewed-count">Viewed ${n} / ${markable.length} 件</span>
    <button data-run${!n || busy ? ' disabled' : ''}>${busy ? LABELS.recordingNow : `Viewed の ${n} 件を${LABELS.review}`}</button>
    <input type="search" data-filter placeholder="${LABELS.filter}" aria-label="${LABELS.filter}"></div>`;
  return `<h1>${LABELS.attention}</h1>${errors(snap)}${notices.map((t) => `<div class="info" data-testid="notice">${esc(t)}</div>`).join('')}${bar}
    <p class="note">${LABELS.viewedNote}</p>
    ${items.length ? `<div class="rv"><ul class="rlist" data-testid="review-list">${list}</ul><div class="rcards">${cards}</div></div>` : `<p class="note">${LABELS.nothingWaiting}</p>`}`;
}
