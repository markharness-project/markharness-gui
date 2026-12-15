import { LABELS, MARKS, REQUIREMENT_TAGS } from './labels.js';
import { esc } from './html.js';
import { graphSvg } from './graph.js';
import { recording } from './recording.js';
import { expandSteps } from './expand.js';

export function index(snap) {
  const byUid = new Map();
  for (const r of snap.requirements) byUid.set(r.uid, { kind: 'requirement', ...r });
  for (const f of snap.features) byUid.set(f.uid, { kind: 'feature', ...f });
  for (const s of snap.scenarios) byUid.set(s.uid, { kind: 'scenario', ...s });
  const binding = new Map(snap.bindings.map((b) => [b.case_uid, b]));
  const marks = (uid) => snap.status.elements?.[uid]?.marks ?? [];
  return { byUid, binding, marks };
}

const tag = (m) => `<span class="tag" data-mark="${m.name}" title="${esc(m.detail ?? m.name)}">${esc(MARKS[m.name]?.label ?? m.name)}</span>`;
const tags = (marks) => marks.map(tag).join('');
const link = (uid, text) => `<a href="#/el/${uid}">${esc(text)}</a>`;
const reviewable = (marks) => marks.some((m) => MARKS[m.name]?.reviewable);
const button = (uid, marks) =>
  recording.has(uid) ? `<span class="tag" data-recording="${uid}">${LABELS.recording}</span>`
  : reviewable(marks) ? `<button data-review="${uid}">${LABELS.review}</button>` : '';
const nameOf = (e) => e.id;

export function topbar(snap, ctx) {
  const st = snap.status, sd = snap.strictdoc;
  const statusNote = st.error ? `status: 失敗 (終了コード ${st.exitCode})` : `status: 取得済み (${st.summary?.listed ?? 0}/${st.summary?.requirements ?? 0} 件の要求を一覧)`;
  const sdNote = sd === null ? 'StrictDoc: 使用なし' : sd.error ? 'StrictDoc: 失敗' : `StrictDoc: ${sd.documents.length} 文書`;
  return `<strong>${LABELS.title}</strong><span class="path" data-testid="project">${esc(snap.project)}</span>
    <span>読み込み ${esc(new Date(snap.loadedAt).toLocaleString('ja-JP'))}</span>
    <button data-reload>再読み込み</button>
    <span class="notes">${statusNote} / .markharness: 要求 ${snap.requirements.length}・機能 ${snap.features.length}・Scenario ${snap.scenarios.length}・Binding ${snap.bindings.length}${snap.loadErrors.length ? `（読めない ${snap.loadErrors.length} 件）` : ''} / ${sdNote}</span>`;
}

function errors(snap) {
  const out = [];
  if (snap.status.error) out.push(`<div class="err" data-testid="status-error">markharness status が失敗しました（終了コード ${snap.status.exitCode}）\n${esc(snap.status.error)}</div>`);
  if (snap.strictdoc?.error) out.push(`<div class="err">StrictDoc の export が失敗しました\n${esc(snap.strictdoc.error)}</div>`);
  for (const e of snap.loadErrors) out.push(`<div class="err">読めない YAML: ${esc(e)}</div>`);
  return out.join('');
}

const statusRaw = (snap) => (snap.status.raw ? `<details><summary>status の出力（原文）</summary><pre class="raw">${esc(snap.status.raw)}</pre></details>` : '');

function scenarioRow(s, ix) {
  const b = ix.binding.get(s.uid);
  const bt = b ? `<div class="indent note bnd" data-uid="${s.uid}">Binding ${esc(b.mode)}${b.targets.map((t) => ` ${esc(t.path)}#${esc(t.keyword)}`).join(',')}</div>` : '<div class="indent note">Binding なし</div>';
  return `<div class="row scn" data-uid="${s.uid}">${link(s.uid, s.id)} <span class="note">${esc(s.title)}</span>${tags(ix.marks(s.uid))}${bt}</div>`;
}

function featureBlock(f, snap, ix) {
  const scns = snap.scenarios.filter((s) => s.feature === f.uid);
  return `<details class="ftr" data-uid="${f.uid}"><summary>${LABELS.kinds.feature} ${link(f.uid, f.id)} <span class="note">${esc(f.title)}</span>${tags(ix.marks(f.uid))}</summary>${scns.map((s) => scenarioRow(s, ix)).join('')}</details>`;
}

export function knowledge(snap) {
  const ix = index(snap);
  const reqUids = new Set(snap.requirements.map((r) => r.uid));
  const loose = snap.features.filter((f) => !f.satisfies.some((u) => reqUids.has(u)));
  const reqs = snap.requirements.map((r) => {
    const feats = snap.features.filter((f) => f.satisfies.includes(r.uid));
    const rt = (snap.status.requirements?.[r.id] ?? []).map((t) => `<span class="tag">${esc(REQUIREMENT_TAGS[t] ?? t)}</span>`).join('');
    return `<details class="req" data-uid="${r.uid}"><summary>${LABELS.kinds.requirement} ${link(r.uid, r.id)}${rt} <span class="note">${esc((r.body.statement ?? '').split('\n').find((l) => l.trim()) ?? '')}</span></summary>${feats.map((f) => featureBlock(f, snap, ix)).join('') || '<div class="note indent">機能なし</div>'}</details>`;
  });
  const counts = [['requirement', snap.requirements.length], ['feature', snap.features.length], ['scenario', snap.scenarios.length], ['binding', snap.bindings.length]]
    .map(([k, n]) => `<span>${LABELS.kinds[k]} <b data-count="${k}">${n}</b></span>`).join('');
  return `<h1>知識</h1>${errors(snap)}<div class="counts">${counts}</div>
    <p class="note">要求の下に機能、機能の下に Scenario と Binding を並べます。同じ機能と Scenario は、満たす要求ごとに繰り返し出ます。</p>
    <div class="tree">${reqs.join('')}${loose.length ? `<h2>要求に紐づかない機能</h2>${loose.map((f) => featureBlock(f, snap, ix)).join('')}` : ''}</div>`;
}

export function attention(snap) {
  const ix = index(snap);
  const groups = ['suspect', 'unreviewed'].map((name) => {
    const items = Object.entries(snap.status.elements ?? {}).filter(([, e]) => e.marks.some((m) => m.name === name))
      .map(([uid, e]) => ({ uid, ...e, el: ix.byUid.get(uid) })).filter((x) => x.el)
      .sort((a, b) => a.kind.localeCompare(b.kind) || a.el.id.localeCompare(b.el.id));
    const rows = items.map((x) => `<li data-uid="${x.uid}">${LABELS.kinds[x.kind]} ${link(x.uid, nameOf(x.el))} <span class="note">${esc(x.el.title)}</span>${tags(x.marks)} ${button(x.uid, x.marks)}</li>`).join('');
    return `<h2>${MARKS[name].label} <span data-testid="count-${name}">${items.length}</span> 件</h2><ul class="attn" data-list="${name}">${rows || '<li class="note">なし</li>'}</ul>`;
  });
  return `<h1>${LABELS.attention}</h1>${errors(snap)}<p class="note">${LABELS.reviewNote}</p>${groups.join('')}${statusRaw(snap)}`;
}

const stepHtml = (s) =>
  s.error ? `<span class="tag" data-step-error>展開できない</span> ${s.error.unknown ? `共通手順「${esc(s.error.unknown)}」が機能にありません` : 'use の名前が空です'}`
  : `${esc(s.text)}${s.from ? ` <span class="note" data-procedure="${esc(s.from)}">（共通手順 ${esc(s.from)}）</span>` : ''}`;
const list = (xs, f = esc) => (xs.length ? `<ol>${xs.map((x) => `<li><pre class="text">${f(x)}</pre></li>`).join('')}</ol>` : '<p class="note">なし</p>');

function describe(snap, uid) {
  const ix = index(snap);
  const el = ix.byUid.get(uid);
  if (!el) return { title: '見つかりません', uid: esc(uid), body: '' };
  const marks = ix.marks(uid);
  const markList = marks.length ? `<ul>${marks.map((m) => `<li>${tag(m)} ${esc(m.detail ?? '')}</li>`).join('')}</ul>` : '';
  const act = reviewable(marks) ? `<p>${button(uid, marks)} <span class="note">${LABELS.reviewNote}</span></p>` : '';
  let body = '';
  if (el.kind === 'requirement') {
    const feats = snap.features.filter((f) => f.satisfies.includes(uid));
    body = `<p>状態 ${esc(el.status)} / 由来 ${esc(el.origin)}</p><h2>本文</h2><pre class="text stmt">${esc(el.body.statement ?? `（StrictDoc の ${el.body.mid} から取得できません）`)}</pre>
      ${el.unknowns.length ? `<h2>未解決の疑問</h2>${list(el.unknowns)}` : ''}<h2>この要求を満たす機能</h2>${feats.map((f) => `<div>${link(f.uid, f.id)}${tags(ix.marks(f.uid))}</div>`).join('') || '<p class="note">なし</p>'}${(snap.status.requirements?.[el.id] ?? []).map((t) => `<span class="tag">${esc(REQUIREMENT_TAGS[t] ?? t)}</span>`).join('')}`;
  } else if (el.kind === 'feature') {
    const scns = snap.scenarios.filter((s) => s.feature === uid);
    body = `<p>${esc(el.title)} / 作成 ${esc(el.authored_by)} / <span class="uid">${esc(el.path)}</span></p><h2>説明</h2><pre class="text">${esc(el.description)}</pre>
      <h2>満たす要求</h2>${el.satisfies.map((u) => `<div>${ix.byUid.has(u) ? link(u, ix.byUid.get(u).id) : `<span class="uid">${u}（存在しない）</span>`}</div>`).join('')}
      <h2>Scenario</h2>${scns.map((s) => `<div>${link(s.uid, s.id)}${tags(ix.marks(s.uid))}</div>`).join('') || '<p class="note">なし</p>'}
      ${el.reviewed ? `<h2>記録された${LABELS.review.replace('する', '')}</h2><p class="note">${esc(el.reviewed.by)}</p>` : ''}`;
  } else {
    const b = ix.binding.get(uid), f = ix.byUid.get(el.feature);
    body = `<p>${esc(el.title)} / 作成 ${esc(el.authored_by)} / <span class="uid">${esc(el.path)}</span></p><p>機能 ${f ? link(f.uid, f.id) : '（なし）'}</p>
      <h2>手順</h2>${list(expandSteps(el.steps, f?.procedures), stepHtml)}<h2>期待結果</h2>${list(el.results)}
      <h2>Binding</h2>${b ? `<p>${esc(b.mode)}</p>${b.targets.map((t) => `<div class="uid">${esc(t.path)} # ${esc(t.keyword)}</div>`).join('')}` : '<p class="note">なし</p>'}
      ${el.reviewed ? `<h2>記録された${LABELS.review.replace('する', '')}</h2><p class="note">${esc(el.reviewed.by)}</p>` : ''}`;
  }
  return { title: `${LABELS.kinds[el.kind]} ${esc(el.id)}`, uid, body: `${errors(snap)}<h2>状態</h2>${markList || '<p class="note">札なし</p>'}${act}${body}` };
}

export function detail(snap, uid) {
  const d = describe(snap, uid);
  return `<h1>${d.title}</h1><div class="uid">${d.uid}</div>${d.body}${d.body && `<h2>近傍のグラフ</h2><div class="scroll">${graphSvg(snap, uid)}</div>`}`;
}

const panel = (snap, sel, focus) => {
  const d = describe(snap, sel);
  return `<aside class="panel" aria-labelledby="panel-title"><header class="ph"><div><h2 id="panel-title" tabindex="-1" data-testid="panel-title">${d.title}</h2><div class="uid">${d.uid}</div></div>${focus === sel ? '' : '<button data-focus-sel>この要素の近傍を表示</button>'}<button data-close aria-label="詳細を閉じる">閉じる</button></header><div class="pbody" data-testid="panel-body">${d.body}</div></aside>`;
};

export function graph(snap, focus, sel) {
  const ix = index(snap);
  const todoIn = (feature) => [feature.uid, ...snap.scenarios.filter((s) => s.feature === feature.uid).map((s) => s.uid)].filter((u) => reviewable(ix.marks(u))).length;
  const suffix = (e) => (e.kind === 'feature' && todoIn(e) ? `（${LABELS.attention} ${todoIn(e)}）` : '');
  const group = (kind) => `<optgroup label="${LABELS.kinds[kind]}">${[...ix.byUid.values()].filter((e) => e.kind === kind).map((e) => `<option value="${e.uid}"${e.uid === focus ? ' selected' : ''}>${esc(e.id)}${suffix(e)}</option>`).join('')}</optgroup>`;
  return `<h1>関係グラフ</h1><p>焦点 <select id="focus"><option value="">（全体）</option>${['requirement', 'feature', 'scenario'].map(group).join('')}</select>${focus ? ' <button data-unfocus>近傍を解除</button>' : ''}
    <span class="note">要素を選ぶと、その近傍だけを描きます。点線の枠と右端の札が${LABELS.attention}の要素です。押すと右に詳細を開き、そこで${LABELS.review}ことができます。開いている間は、その要素から上流（要求）と下流（Binding）へつながる要素を青で示し、つながらない要素を薄くします。</span></p>
    <div class="two${sel ? ' open' : ''}"><div class="gpane" data-testid="graph-pane">${graphSvg(snap, focus || null, sel)}</div>${sel ? panel(snap, sel, focus) : ''}</div>`;
}

const sdNode = (n, ix, midToReq) => {
  if (n.type === 'section') return `<h3>${esc(n.title)}</h3>${n.nodes.map((c) => sdNode(c, ix, midToReq)).join('')}`;
  if (n.type === 'text') return `<pre class="text stmt">${esc(n.statement)}</pre>`;
  const r = midToReq.get(n.mid);
  const t = r ? `<span class="tag">markharness: ${link(r.uid, r.id)}</span>${tags(ix.marks(r.uid))}` : '';
  return `<div class="card${r ? ' linked' : ''}"><b>${esc(n.title)}</b> <span class="uid">${esc(n.uid ?? '')}</span>${t}<pre class="text stmt">${esc(n.statement)}</pre></div>`;
};

export function strictdoc(snap) {
  const sd = snap.strictdoc;
  if (sd === null) return '<h1>StrictDoc</h1><p>このプロジェクトは StrictDoc を使っていません。</p>';
  if (sd.error) return `<h1>StrictDoc</h1><div class="err">${esc(sd.error)}</div>`;
  const ix = index(snap);
  const midToReq = new Map(snap.requirements.filter((r) => r.body.mid).map((r) => [r.body.mid, r]));
  return `<h1>StrictDoc</h1><p class="note">export の JSON をそのまま描いています。RST の書式は整形しません。</p>${sd.documents.map((d, i) => `<details class="doc" data-doc="${i}"><summary><b>${esc(d.title)}</b></summary>${d.nodes.map((n) => sdNode(n, ix, midToReq)).join('')}</details>`).join('')}`;
}
