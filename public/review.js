// 確認待ちの画面。左に一覧、右に要素ごとの差分を縦に並べる。
import { LABELS, problemText } from './labels.js';
import { inlineRuns } from './inline.js';
import { esc } from './html.js';
import { errors, unreadable } from './views.js';

const kindOf = (el) => (el.feature === undefined ? 'feature' : 'scenario');

// サーバーがまとめた確認待ち（snap.waiting）に、表示に使う要素、ファイル、印の鍵を付ける。
// 機能そのものが確認待ちでなければ、item は null（見出しだけ）。
function waitingTree(snap) {
  const ids = new Map([...snap.requirements, ...snap.features, ...snap.scenarios].map((e) => [e.uid, e]));
  const fileOf = (k) => (k.startsWith('statement:') ? ids.get(k.slice(10))?.path : k.startsWith('file:') ? k.slice(5) : null);
  const itemOf = ({ uid, causes, blocked }) => {
    const el = ids.get(uid);
    const files = [el.path, ...causes.flatMap((c) => c.keys).map(fileOf)].filter(Boolean);
    return { el, causes, blocked, files: [...new Set(files)], key: snap.viewKeys[uid] };
  };
  return snap.waiting.map((g) => ({ feature: ids.get(g.feature), item: g.item && itemOf(g.item), children: g.children.map(itemOf) }));
}

// ツリーと同じ順の、確認待ちの要素の並び。
export const waitingItems = (snap) => waitingTree(snap).flatMap((g) => [g.item, ...g.children].filter(Boolean));

// titled は、要求のタイトルも添えるか。短く示す札には添えない。
function fieldLabel(key, snap, titled = false) {
  if (key.startsWith('statement:')) {
    const r = snap.requirements.find((x) => x.uid === key.slice(10));
    return LABELS.statementOf(r?.id ?? key.slice(10), titled && r?.title);
  }
  if (key.startsWith('file:')) return LABELS.contentOf(key.slice(5));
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
  const why = (u) => `<li>${esc(u.at ?? '')}: ${esc(problemText(u))}</li>`;
  const warn = LABELS.noBase[diff.base] && `${esc(LABELS.noBase[diff.base])}${diff.base === 'unreadable' ? `<ul>${diff.unreadable.map(why).join('')}</ul>` : ''}`;
  const fields = diff.fields.map((f) => {
    const head = `<div class="fhead">${esc(fieldLabel(f.key, snap, true))} <span class="note">${diff.base === 'new' ? LABELS.newBase : f.at ? esc(LABELS.baseAt(f.at)) : ''}</span></div>`;
    if (f.hunks) return `<div class="field" data-field="${esc(f.key)}">${head}<table class="diff">${f.hunks.map(hunkRows).join('')}</table></div>`;
    return `<div class="field" data-field="${esc(f.key)}">${head}<pre class="text">${esc(f.text)}</pre></div>`;
  }).join('');
  return `${warn && diff.fields.some((f) => !f.hunks) ? `<div class="warn" data-testid="no-base" data-base="${diff.base}">${warn}</div>` : ''}${fields || `<p class="note">${LABELS.noChange}</p>`}`;
}

const filterText = (x) => esc([x.el.id, ...x.files].join(' ').toLowerCase());
// 原因の札。status は、機能の内容（説明・満たす要求・書き手）や Scenario の手順と期待結果のどれが変わったかを返さない。
// 差分を読み込んで、確認したときの版と比べられたら、札を実際に違った項目の名前に替える。新規は全体が追加なので替えない。
export const causeTags = (x, diffs, snap) => {
  const d = diffs.get(`${x.el.uid}:${x.key}`);
  const changed = (k) => d?.fields.some((f) => f.key === k && f.hunks);
  return x.causes.flatMap((c) => {
    const hit = c.id === 'new' || c.keys.length < 2 ? [] : c.keys.filter(changed);
    return hit.length ? hit.map((k) => ({ id: c.id, label: fieldLabel(k, snap) })) : [{ id: c.id, label: LABELS.causes[c.id] }];
  }).map((c) => `<span class="tag" data-cause="${c.id}">${esc(c.label)}</span>`).join('');
};
const changedTag = (uid, viewed) => (viewed.changed(uid) ? `<span class="tag" data-mark="changed">${LABELS.changedAfterView}</span>` : '');

// Scenario の行は1行にする。ファイルは右の差分と、行の title で読む。
const leaf = (x, viewed, diffs, snap) => {
  const uid = x.el.uid, seen = viewed.has(uid);
  return `<a href="#/" data-jump="${uid}" class="leaf${seen ? ' seen' : ''}" title="${esc([x.el.id, ...x.files].join('\n'))}" data-filter-text="${filterText(x)}">
    <span class="lid">${seen ? '✓ ' : ''}${esc(x.el.id)}</span><span class="causes" data-causes="${x.el.uid}">${causeTags(x, diffs, snap)}</span>${changedTag(uid, viewed)}</a>`;
};

// 機能の行。機能そのものが確認待ちなら押せる行にし、原因のファイルを下に小さく出す。
const featureHead = (g, viewed, diffs, snap) => {
  if (!g.item) return `<span class="thead" data-filter-text="${esc([g.feature.id, g.feature.path].join(' ').toLowerCase())}">${LABELS.kinds.feature} ${esc(g.feature.id)}</span>`;
  const x = g.item, uid = x.el.uid, seen = viewed.has(uid);
  return `<a href="#/" data-jump="${uid}" class="${seen ? 'seen' : ''}" data-filter-text="${filterText(x)}">
    <span class="lid">${seen ? '✓ ' : ''}${LABELS.kinds.feature} ${esc(x.el.id)}</span><span class="causes" data-causes="${x.el.uid}">${causeTags(x, diffs, snap)}</span>${changedTag(uid, viewed)}
    <span class="lfiles">${x.files.map(esc).join('<br>')}</span></a>`;
};

export function reviewView(snap, { viewed, diffs, failures, notices, busy, collapsed }) {
  const tree = waitingTree(snap);
  const items = tree.flatMap((g) => [g.item, ...g.children].filter(Boolean));
  const markable = items.filter((x) => !x.blocked);
  const n = markable.filter((x) => viewed.has(x.el.uid)).length;
  const list = tree.map((g) => {
    const mine = [g.item, ...g.children].filter((x) => x && !x.blocked);
    const done = mine.filter((x) => viewed.has(x.el.uid)).length;
    const fuid = g.feature.uid, shut = collapsed.has(fuid);
    const head = featureHead(g, viewed, diffs, snap);
    return `<li class="tf" data-group="${fuid}"><div class="trow"><button class="twist" data-toggle="${fuid}" aria-expanded="${!shut}" aria-label="${esc((shut ? LABELS.expand : LABELS.collapse)(g.feature.id))}">${shut ? '▸' : '▾'}</button>
      ${head}<span class="tcount" data-testid="group-count">${mine.length && done === mine.length ? '✓ ' : ''}${done} / ${mine.length}</span></div>
      <ul class="tchildren" data-collapsed="${shut}">${g.children.map((x) => `<li>${leaf(x, viewed, diffs, snap)}</li>`).join('')}</ul></li>`;
  }).join('');
  const cards = items.map((x) => {
    const uid = x.el.uid, seen = viewed.has(uid), d = diffs.get(`${uid}:${x.key}`);
    const box = x.blocked ? `<span class="note">${LABELS.blocked[x.blocked]}</span>`
      : `<label class="viewed"><input type="checkbox" data-viewed="${uid}"${seen ? ' checked' : ''}${busy ? ' disabled' : ''}> Viewed</label>`;
    return `<details class="card" data-card="${uid}" data-filter-text="${filterText(x)}"${seen ? '' : ' open'}>
      <summary><span class="fold" data-fold aria-hidden="true"></span><span class="kind">${LABELS.kinds[kindOf(x.el)]}</span> <button type="button" class="id" data-top="${uid}" title="${LABELS.toCardTop}">${esc(x.el.id)}</button> <a class="small" href="#/graph?focus=${uid}&amp;sel=${uid}" data-graph="${uid}" data-testid="to-graph" title="${LABELS.graphLink}">${LABELS.graph}</a>
        <span class="causes" data-causes="${x.el.uid}">${causeTags(x, diffs, snap)}</span>
        ${viewed.changed(uid) ? `<span class="tag" data-mark="changed" data-testid="changed">${LABELS.changedAfterView}</span>` : ''}${box}</summary>
      ${failures.has(uid) ? `<div class="err" data-testid="review-failed">${esc(failures.get(uid)())}</div>` : ''}
      <div class="dbody" data-diff="${uid}">${d ? diffHtml(d, snap) : `<p class="loading">${LABELS.loadingDiff}</p>`}</div></details>`;
  }).join('');
  const bar = `<div class="rbar"><span data-testid="viewed-count">${LABELS.viewedCount(n, markable.length)}</span>
    <button data-run${!n || busy ? ' disabled' : ''} aria-busy="${busy}">${busy ? LABELS.recordingNow : LABELS.reviewViewed(n)}</button>
    <input type="search" data-filter placeholder="${LABELS.filter}" aria-label="${LABELS.filter}"></div>`;
  return `<h1>${LABELS.attention}</h1>${errors(snap)}${notices.map((t) => `<div class="info" data-testid="notice">${esc(t())}</div>`).join('')}${bar}
    <p class="note">${LABELS.viewedNote}</p>
    ${items.length ? `<div class="rv"><ul class="rlist" data-testid="review-list">${list}</ul><div class="rcards">${cards}</div></div>` : unreadable(snap) ? '' : `<p class="note">${LABELS.nothingWaiting}</p>`}`;
}
