import { LABELS, MARKS } from './labels.js';
import { esc } from './html.js';
import { graphSvg } from './graph.js';
import { recording } from './recording.js';

export function index(snap) {
  const byUid = new Map();
  for (const r of snap.requirements) byUid.set(r.uid, { kind: 'requirement', ...r });
  for (const f of snap.features) byUid.set(f.uid, { kind: 'feature', ...f });
  for (const s of snap.scenarios) byUid.set(s.uid, { kind: 'scenario', ...s });
  const marks = (uid) => snap.marks[uid] ?? [];
  return { byUid, marks };
}

const tag = (m) => `<span class="tag" data-mark="${m.name}" title="${esc(m.detail ?? m.name)}">${esc(MARKS[m.name]?.label ?? m.name)}</span>`;
const tags = (marks) => marks.map(tag).join('');
const link = (uid, text) => `<a href="#/el/${uid}">${esc(text)}</a>`;
const reviewable = (marks) => marks.some((m) => MARKS[m.name]?.reviewable);
const button = (uid, marks) =>
  recording.has(uid) ? `<span class="tag" data-recording="${uid}">${LABELS.recording}</span>`
  : reviewable(marks) ? `<button data-review="${uid}">${LABELS.review}</button>` : '';

export function topbar(snap, ctx) {
  const statusNote = snap.failure ? `status --json: ${esc(snap.failure.label)}` : snap.errors.length ? `status --json: 構造エラー ${snap.errors.length} 件` : 'status --json: 取得済み';
  return `<strong>${LABELS.title}</strong><span class="path" data-testid="project">${esc(snap.project)}</span>
    <span>読み込み ${esc(new Date(snap.loadedAt).toLocaleString('ja-JP'))}</span>
    <button data-reload>再読み込み</button>
    <span class="notes">${statusNote} / 要求 ${snap.requirements.length}・機能 ${snap.features.length}・Scenario ${snap.scenarios.length}・Binding ${snap.scenarios.filter((s) => s.binding).length}</span>`;
}

// 対象プロジェクトを読めなかったか。このとき要素は0件になるが、確認待ちが無いという意味ではない。
export const unreadable = (snap) => !!snap.failure || snap.errors.length > 0;

export function errors(snap) {
  const out = [];
  if (snap.failure) out.push(`<div class="err" data-testid="status-error">${esc(snap.failure.message)}</div>`);
  for (const e of snap.errors) out.push(`<div class="err" data-testid="status-error">構造エラー: ${esc(e.path)}\n${esc(e.message)}</div>`);
  return out.join('');
}

const stepHtml = (s) => `${esc(s.text)}${s.procedure ? ` <span class="note" data-procedure="${esc(s.procedure)}">（共通手順 ${esc(s.procedure)}）</span>` : ''}`;
const list = (xs, f = esc) => (xs.length ? `<ol>${xs.map((x) => `<li><pre class="text">${f(x)}</pre></li>`).join('')}</ol>` : '<p class="note">なし</p>');

function describe(snap, uid, inModal) {
  const ix = index(snap);
  const el = ix.byUid.get(uid);
  if (!el) return { title: '見つかりません', uid: esc(uid), body: '' };
  const marks = ix.marks(uid);
  const markList = marks.length ? `<ul>${marks.map((m) => `<li>${tag(m)} ${esc(m.detail ?? '')}</li>`).join('')}</ul>` : '';
  const act = !inModal && reviewable(marks) ? `<p>${button(uid, marks)} <span class="note">${LABELS.reviewNote}</span></p>` : '';
  let body = '';
  if (el.kind === 'requirement') {
    const feats = snap.features.filter((f) => f.satisfies.includes(uid));
    body = `<p>状態 ${esc(el.status)} / 由来 ${esc(el.origin)}${el.source ? ` / StrictDoc ${esc(el.source.mid)}` : ''}</p><h2>本文</h2><pre class="text stmt">${esc(el.statement)}</pre>
      ${el.unknowns.length ? `<h2>未解決の疑問</h2>${list(el.unknowns)}` : ''}<h2>この要求を満たす機能</h2>${feats.map((f) => `<div>${link(f.uid, f.id)}${tags(ix.marks(f.uid))}</div>`).join('') || '<p class="note">なし</p>'}`;
  } else if (el.kind === 'feature') {
    const scns = snap.scenarios.filter((s) => s.feature === uid);
    body = `<p>${esc(el.title)} / 作成 ${esc(el.authored_by)} / <span class="uid">${esc(el.path)}</span></p><h2>説明</h2><pre class="text">${esc(el.description)}</pre>
      <h2>満たす要求</h2>${el.satisfies.map((u) => `<div>${ix.byUid.has(u) ? link(u, ix.byUid.get(u).id) : `<span class="uid">${u}（存在しない）</span>`}</div>`).join('')}
      <h2>Scenario</h2>${scns.map((s) => `<div>${link(s.uid, s.id)}${tags(ix.marks(s.uid))}</div>`).join('') || '<p class="note">なし</p>'}
      ${el.reviewed ? `<h2>記録された${LABELS.review.replace('する', '')}</h2><p class="note">${esc(el.reviewed.by)}</p>` : ''}`;
  } else {
    const b = el.binding, f = ix.byUid.get(el.feature);
    body = `<p>${esc(el.title)} / 作成 ${esc(el.authored_by)} / <span class="uid">${esc(el.path)}</span></p><p>機能 ${f ? link(f.uid, f.id) : '（なし）'}</p>
      <h2>手順</h2>${list(el.expanded_steps, stepHtml)}<h2>期待結果</h2>${list(el.results)}
      <h2>Binding</h2>${b ? `<p>${esc(b.mode)}</p>${(b.targets ?? []).map((t) => `<div class="uid">${esc(t.path)} # ${esc(t.keyword)}</div>`).join('')}` : '<p class="note">なし</p>'}
      ${el.reviewed ? `<h2>記録された${LABELS.review.replace('する', '')}</h2><p class="note">${esc(el.reviewed.by)}</p>` : ''}`;
  }
  return { title: `${LABELS.kinds[el.kind]} ${esc(el.id)}`, uid, body: `${errors(snap)}<h2>状態</h2>${markList || '<p class="note">札なし</p>'}${act}${body}` };
}

const panel = (snap, sel, focus, inModal) => {
  const d = describe(snap, sel, inModal);
  const actions = inModal ? '' : `${focus === sel ? '' : '<button data-focus-sel>この要素の近傍を表示</button>'}<button data-close aria-label="詳細を閉じる">閉じる</button>`;
  return `<aside class="panel" aria-labelledby="panel-title"><header class="ph"><div><h2 id="panel-title" tabindex="-1" data-testid="panel-title">${d.title}</h2><div class="uid">${d.uid}</div></div>${actions}</header><div class="pbody" data-testid="panel-body">${d.body}</div></aside>`;
};

// 選んだ要素から上流へたどった、要求・機能・Scenario の並び。選んでいなければ空。
function crumbs(snap, sel) {
  const scenario = snap.scenarios.find((s) => s.uid === sel);
  const feature = snap.features.find((f) => f.uid === (scenario?.feature ?? sel));
  const reqs = feature ? snap.requirements.filter((r) => feature.satisfies.includes(r.uid)) : snap.requirements.filter((r) => r.uid === sel);
  const go = (e) => `<button data-goto="${e.uid}" title="${esc(e.id)}">${esc(e.id)}</button>`;
  // 要求が2件以上なら件数に畳み、押したときだけ一覧を重ねて開く。行を1行に保ち、グラフを押し下げない。
  const folded = `<button class="fold" popovertarget="crumb-reqs">${LABELS.kinds.requirement} ${reqs.length}件 ▾</button><div id="crumb-reqs" class="crumb-list" popover>${reqs.map(go).join('')}</div>`;
  return [
    reqs.length && (reqs.length === 1 ? `${LABELS.kinds.requirement} ${go(reqs[0])}` : folded),
    feature && `${LABELS.kinds.feature} ${go(feature)}`,
    scenario && `${LABELS.kinds.scenario} ${go(scenario)}`,
  ].filter(Boolean).join(' › ');
}

export function graph(snap, focus, sel) {
  const ix = index(snap);
  const todoIn = (feature) => [feature.uid, ...snap.scenarios.filter((s) => s.feature === feature.uid).map((s) => s.uid)].filter((u) => reviewable(ix.marks(u))).length;
  const suffix = (e) => (e.kind === 'feature' && todoIn(e) ? `（${LABELS.attention} ${todoIn(e)}）` : '');
  const group = (kind) => `<optgroup label="${LABELS.kinds[kind]}">${[...ix.byUid.values()].filter((e) => e.kind === kind).map((e) => `<option value="${e.uid}"${e.uid === focus ? ' selected' : ''}>${esc(e.id)}${suffix(e)}</option>`).join('')}</optgroup>`;
  return `<h1>関係グラフ</h1><p>焦点 <select id="focus"><option value="">（全体）</option>${['requirement', 'feature', 'scenario'].map(group).join('')}</select>${focus ? ' <button data-unfocus>近傍を解除</button>' : ''}
    <span class="note">要素を選ぶと、その近傍だけを描きます。点線の枠と右端の札が${LABELS.attention}の要素です。押すと右に詳細を開き、そこで${LABELS.review}ことができます。開いている間は、その要素から上流（要求）と下流（Binding）へつながる要素を青で示し、つながらない要素を薄くします。</span></p>
    ${canvas(snap, focus, sel, false)}`;
}

// パンくず、グラフ、パネル。モーダルの中では、パネルに「確認する」「この要素の近傍を表示」「閉じる」を出さない。
const canvas = (snap, focus, sel, inModal) => `<nav class="crumbs" aria-label="選んだ要素の上流" data-testid="crumbs">${sel ? crumbs(snap, sel) : ''}</nav>
    <div class="two${sel ? ' open' : ''}"><div class="gpane" data-testid="graph-pane">${graphSvg(snap, focus || null, sel)}</div>${sel ? panel(snap, sel, focus, inModal) : ''}</div>`;

// 確認待ちの上に重ねるグラフ。記録は確認待ちの Viewed から行うので、「確認する」は出さない。パネルは閉じない。
export function graphModal(snap, focus, sel) {
  const el = index(snap).byUid.get(focus);
  return `<div class="mbody"><header class="mhead"><h2 id="modal-title" data-testid="modal-title">${el ? `${LABELS.kinds[el.kind]} ${esc(el.id)} の近傍` : '近傍'}</h2><a class="small" href="#/graph?focus=${focus}&amp;sel=${sel}" data-modal-open>関係グラフで開く ↗</a><button data-modal-close>グラフを閉じる</button></header>${canvas(snap, focus, sel, true)}</div>`;
}
