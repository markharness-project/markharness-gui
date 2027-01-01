import { LABELS, language, chooseLanguage, problemText } from './labels.js';
import { topbar, versions, graph, graphModal, unreadable } from './views.js';
import { recording } from './recording.js';
import { buildGraph } from './graph.js';
import { reviewView, waitingItems, diffHtml, causeTags } from './review.js';
import { viewedStore } from './viewed.js';

const $ = (id) => document.getElementById(id);
let snap = null;
// 通知とエラーは、文ではなく、文を作る関数で持つ。言語を選び直すと、出ているものも替わる。
let flash = null;
let loadError = null;
let anyRecorded = false;
let shown = { focus: null, sel: null };
let loading = false;
// 確認待ちの画面の状態。印は localStorage、差分は鍵ごとにこのページで覚える。
let viewed = null;
const diffs = new Map();
const failures = new Map();
let notices = [];
let filter = '';
let running = false;
const busy = () => running || (snap?.recording ?? 0) > 0;

const ROUTES = [['#/attention', 'attention'], ['#/graph', 'graph']];

async function call(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'X-Markharness-Gui': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}

// 確認待ちのカードの開閉と一覧のスクロール。関係グラフへ移って戻ったときにも復元する。
let kept = { closed: [], lists: [] };

// 確認待ちの上に開いたグラフの焦点と選択。URL には載せない。閉じていれば null。
let modal = null;

function renderModal() {
  const d = $('graph-modal');
  if (!modal || !snap) return;
  const pane = d.querySelector('.gpane'), was = { left: pane?.scrollLeft ?? 0, top: pane?.scrollTop ?? 0 };
  d.innerHTML = graphModal(snap, modal.focus, modal.sel);
  const p = d.querySelector('.gpane');
  p.scrollLeft = was.left; p.scrollTop = was.top;
}

const route = () => {
  const [hash, query = ''] = (location.hash || '#/').split('?');
  const q = new URLSearchParams(query);
  return { path: hash === '#/' ? '#/attention' : hash, focus: q.get('focus') ?? '', sel: q.get('sel') ?? '' };
};
const graphHash = (focus, sel) => `#/graph${focus || sel ? `?${new URLSearchParams(Object.entries({ focus, sel }).filter(([, v]) => v))}` : ''}`;
const nodeIn = (root, uid) => root.querySelector(`svg.graph a[data-uid="${uid}"]`);

function fitPanes() {
  for (const two of $('main').querySelectorAll('.two, .rv')) two.style.height = `${innerHeight - two.getBoundingClientRect().top - scrollY - 16 - $('versions').offsetHeight}px`;
}

// 絞り込みに当たった要素と、その機能の行を出す。絞り込んでいる間は、畳んだ機能も開いて見せる。
function applyFilter() {
  const input = $('main').querySelector('[data-filter]');
  if (!input) return;
  input.value = filter;
  const q = filter.trim().toLowerCase();
  const miss = (el) => !!q && !el.dataset.filterText.includes(q);
  for (const card of $('main').querySelectorAll('.rcards [data-filter-text]')) card.hidden = miss(card);
  for (const li of $('main').querySelectorAll('.tchildren > li')) li.hidden = miss(li.firstElementChild);
  for (const g of $('main').querySelectorAll('li.tf')) {
    const kids = g.querySelector('.tchildren');
    kids.hidden = kids.dataset.collapsed === 'true' && !q;
    g.hidden = miss(g.querySelector('.trow [data-filter-text]')) && ![...kids.children].some((li) => !li.hidden);
  }
}

// 畳んだ機能。再読み込みのあとも保つ。
const collapsedKey = () => `markharness-gui:collapsed:${snap.project}`;
const collapsed = () => new Set(JSON.parse(localStorage.getItem(collapsedKey()) ?? '[]'));

// 差分を、一覧の順に1件ずつ取る。サーバーは取り出した版を使い回すので、2件目からは速い。
let fetching = false;
async function fetchDiffs() {
  if (fetching || !snap) return;
  fetching = true;
  try {
    for (;;) {
      const next = route().path === '#/attention' && waitingItems(snap).find((x) => !diffs.has(`${x.el.uid}:${x.key}`));
      if (!next) return;
      const r = await call(`/api/diff/${next.el.uid}`);
      if (r.status !== 200) { diffs.set(`${next.el.uid}:${next.key}`, { base: 'error', fields: [] }); continue; }
      diffs.set(`${next.el.uid}:${r.json.key}`, r.json);
      if (r.json.key !== next.key) continue;
      const body = $('main').querySelector(`[data-diff="${next.el.uid}"]`);
      if (body) body.innerHTML = diffHtml(r.json, snap);
      for (const tags of $('main').querySelectorAll(`[data-causes="${next.el.uid}"]`)) tags.innerHTML = causeTags(next, diffs, snap);
    }
  } finally { fetching = false; }
}

// 読み込んだ内容に、Viewed の印を合わせる。
function reconcile() {
  viewed ??= viewedStore(snap.project);
  if (unreadable(snap)) return;
  const gone = viewed.reconcile(new Map(waitingItems(snap).filter((x) => !x.blocked).map((x) => [x.el.uid, x.key])));
  if (gone) notices.push(() => LABELS.marksRemoved(gone));
}

function render() {
  const { path, focus, sel } = route();
  const progress = recording.size ? LABELS.recordingCount(recording.size) : anyRecorded ? LABELS.lastRecorded : '';
  $('nav').innerHTML = ROUTES.map(([h, t]) => `<a href="${h}" class="${h === path ? 'on' : ''}">${LABELS[t]}</a>`).join('') + `<span class="note" data-testid="recording">${progress}</span>`;
  if (!snap) {
    $('main').innerHTML = loadError ? errBox(loadError()) : `<p class="loading">${LABELS.firstLoading}</p>`;
    return;
  }
  $('top').innerHTML = topbar(snap);
  $('versions').innerHTML = versions(snap);
  const reload = $('top').querySelector('[data-reload]');
  reload.disabled = loading;
  reload.setAttribute('aria-busy', String(loading));
  if (loadError) { $('main').innerHTML = errBox(loadError()); return; }
  const onGraph = path === '#/graph';
  const view = onGraph ? graph(snap, focus, sel) : reviewView(snap, { viewed, diffs, failures, notices, busy: busy(), collapsed: collapsed() });
  if ($('main').querySelector('.rv')) kept = { closed: [...$('main').querySelectorAll('details.card:not([open])')].map((d) => d.dataset.card), lists: [...$('main').querySelectorAll('.rlist, .rcards')].map((x) => x.scrollTop) };
  const pane = $('main').querySelector('.gpane'), body = $('main').querySelector('.pbody');
  const was = { left: pane?.scrollLeft ?? 0, top: pane?.scrollTop ?? 0, body: body?.scrollTop ?? 0, inPanel: !!document.activeElement?.closest('.panel') };
  $('main').innerHTML = `${loading ? loadingLine() : ''}${flash ? errBox(flash()) : ''}${view}`;
  if (!onGraph) {
    for (const d of $('main').querySelectorAll('details.card')) if (kept.closed.includes(d.dataset.card)) d.open = false;
    fitPanes();
    // 絞り込みで隠れるカードがあると高さが変わるので、スクロールは絞り込みのあとで戻す。
    applyFilter();
    [...$('main').querySelectorAll('.rlist, .rcards')].forEach((x, i) => { x.scrollTop = kept.lists[i] ?? 0; });
    fetchDiffs();
  }
  const prev = shown;
  shown = onGraph ? { focus, sel: sel || null } : { focus: null, sel: null };
  if (onGraph) {
    fitPanes();
    const p = $('main').querySelector('.gpane'), b = $('main').querySelector('.pbody');
    if (pane && prev.focus === focus) { p.scrollLeft = was.left; p.scrollTop = was.top; }
    if (b && shown.sel === prev.sel) b.scrollTop = was.body;
    const target = !shown.sel ? prev.sel && nodeIn(p, prev.sel)
      : !prev.sel || (shown.sel === prev.sel && was.inPanel) ? $('panel-title')
      : nodeIn(p, shown.sel);
    target?.focus({ preventScroll: true });
  }
  renderModal();
  $('main').dataset.ready = String(!loading);
}

const box = (cls) => (t) => `<div class="${cls}" data-testid="flash">${t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</div>`;
const errBox = box('err');
const loadingLine = () => `<p class="loading">${LABELS.loading}</p>`;

async function load(reload) {
  if (loading) return;
  loading = true;
  loadError = null;
  const button = $('top').querySelector('[data-reload]');
  if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
  $('main').dataset.ready = 'false';
  if (snap) $('main').insertAdjacentHTML('afterbegin', loadingLine());
  try {
    const r = reload ? await call('/api/reload', {}) : await call('/api/snapshot');
    if (r.status !== 200) throw new Error(r.json.error);
    snap = r.json;
    reconcile();
  } catch (e) {
    loadError = () => LABELS.loadFailed(e.message);
  } finally {
    loading = false;
    const done = $('top').querySelector('[data-reload]');
    done?.removeAttribute('disabled');
    done?.setAttribute('aria-busy', 'false');
  }
  render();
  if (loadError) return;
  // 別のページ（または再読み込みの前のこのページ）が流した記録が終わるまで、読み直す。
  if (snap.recording > 0) setTimeout(() => load(false), 1000);
}

// パンくずから押したノードを、グラフの真ん中までスクロールして光らせる。選択は変えない。
function showNode(root, uid) {
  const pane = root.querySelector('.gpane'), node = pane?.querySelector(`svg.graph a[data-uid="${uid}"]`);
  if (!node) return;
  const r = node.getBoundingClientRect(), p = pane.getBoundingClientRect();
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  pane.scrollBy({ top: r.top + r.height / 2 - (p.top + p.height / 2), left: Math.min(0, r.left - p.left) + Math.max(0, r.right - p.right), behavior: smooth ? 'smooth' : 'auto' });
  node.classList.remove('flash');
  node.getBoundingClientRect();
  node.classList.add('flash');
}

document.addEventListener('click', async (ev) => {
  if (ev.target.closest('[data-reload]')) { flash = null; notices = []; return load(true); }
  // カードの見出しは、矢印のほかを押しても開閉しない。中の ID、リンク、Viewed はそれぞれの動きをする。
  if (ev.target.closest('.card > summary') && !ev.target.closest('[data-fold], button, a, label, input')) ev.preventDefault();
  const dialog = $('graph-modal');
  if (ev.target === dialog || ev.target.closest('[data-modal-close]')) { dialog.close(); return; }
  // 「関係グラフで開く」はリンクのまま画面を移る。モーダルは閉じておく。
  if (ev.target.closest('[data-modal-open]')) { dialog.close(); return; }
  const top = ev.target.closest('[data-top]');
  if (top) { $('main').querySelector(`[data-card="${top.dataset.top}"]`).scrollIntoView({ block: 'start' }); return; }
  // 「関係グラフ」はリンク。ふつうに押せばモーダルで重ねて開き、修飾キー付きならリンクのまま画面を移る。
  const open = ev.target.closest('[data-graph]');
  if (open && !(ev.ctrlKey || ev.metaKey || ev.shiftKey)) {
    ev.preventDefault();
    modal = { focus: open.dataset.graph, sel: open.dataset.graph };
    renderModal();
    dialog.showModal();
    // 選んだノードが見えるよう、縦にだけスクロールする。横は左端のまま、要求と機能の列を見せる。
    const pane = dialog.querySelector('.gpane'), node = nodeIn(pane, modal.sel);
    if (node) { const r = node.getBoundingClientRect(), p = pane.getBoundingClientRect(); pane.scrollTop += r.top + r.height / 2 - (p.top + p.height / 2); }
    return;
  }
  // グラフの操作は、モーダルの中ならモーダルの状態を、関係グラフの画面なら URL を変える。
  const inModal = dialog.contains(ev.target);
  const { focus, sel } = inModal ? modal : route();
  const go = (f, s) => {
    if (!inModal) { location.hash = graphHash(f, s); return; }
    modal = { focus: f, sel: s };
    renderModal();
    dialog.querySelector('#panel-title')?.focus({ preventScroll: true });
  };
  if (ev.target.closest('[data-close]')) return go(focus, '');
  if (ev.target.closest('[data-focus-sel]')) return go(sel, sel);
  if (ev.target.closest('[data-unfocus]')) return go('', sel);
  const goto = ev.target.closest('[data-goto]');
  if (goto) { goto.closest('[popover]')?.hidePopover(); showNode(inModal ? dialog : $('main'), goto.dataset.goto); return; }
  const a = ev.target.closest('.two a[href^="#/el/"]');
  if (a) {
    ev.preventDefault();
    const uid = a.getAttribute('href').slice('#/el/'.length);
    const drawn = buildGraph(snap, focus || null).nodes.some((n) => n.href === uid);
    if (uid !== sel) go(drawn ? focus : uid, uid);
    return;
  }
  const jump = ev.target.closest('[data-jump]');
  if (jump) {
    ev.preventDefault();
    const card = $('main').querySelector(`[data-card="${jump.dataset.jump}"]`);
    card.open = true;
    card.scrollIntoView({ block: 'start' });
    return;
  }
  if (ev.target.closest('[data-run]')) return runViewed();
  const toggle = ev.target.closest('[data-toggle]');
  if (toggle) {
    const set = collapsed(), uid = toggle.dataset.toggle;
    set.has(uid) ? set.delete(uid) : set.add(uid);
    localStorage.setItem(collapsedKey(), JSON.stringify([...set]));
    render();
    return;
  }
  const b = ev.target.closest('[data-review]');
  if (!b) return;
  const uid = b.dataset.review;
  recording.add(uid);
  render();
  const { results, failure } = await send([{ uid, key: snap.viewKeys[uid] }]);
  recording.delete(uid);
  const r = results?.[0];
  if (failure || r.outcome !== 'recorded') flash = failure ?? (() => `${LABELS.notRecorded}: ${LABELS.outcomes[r.outcome]}\n${reasonOf(r)}`);
  else anyRecorded = true;
  render();
  if (flash) window.scrollTo(0, 0);
});

// 要素を記録できなかった理由。構造エラーの中身は、同じ画面に出ている。
const reasonOf = (r) => (r.problem?.kind === 'structure_errors' ? LABELS.blockedByStructureErrors : r.problem ? problemText(r.problem) : r.message ?? '');

// 記録を頼み、結果と新しい内容を受け取る。
async function send(items) {
  try {
    const r = await call('/api/review', { items });
    if (r.status !== 200) return { failure: () => `${LABELS.notRecorded} (${r.status})\n${problemText(r.json.error)}` };
    if (r.json.snapshot.loadedAt > snap.loadedAt) snap = { ...r.json.snapshot, recording: 0 };
    return { results: r.json.results };
  } catch (e) {
    return { failure: () => LABELS.noResult(e.message) };
  }
}

// Viewed の印が付いた要素だけを記録する。印の鍵は印を付けたときのもので、サーバーが今の鍵と照合する。
async function runViewed() {
  const items = waitingItems(snap).filter((x) => !x.blocked && viewed.has(x.el.uid)).map((x) => ({ uid: x.el.uid, key: viewed.keyOf(x.el.uid) }));
  if (!items.length || busy()) return;
  running = true;
  notices = [];
  render();
  const { results, failure } = await send(items);
  running = false;
  if (failure) { notices = [failure]; render(); return; }
  failures.clear();
  for (const r of results) {
    if (r.outcome === 'recorded' || r.outcome === 'gone') viewed.unmark(r.uid);
    if (r.outcome === 'changed') viewed.markChanged(r.uid);
    if (r.outcome === 'failed') failures.set(r.uid, () => `${LABELS.outcomes.failed}: ${reasonOf(r)}`);
  }
  const count = (o) => results.filter((r) => r.outcome === o).length;
  const skipped = ['changed', 'gone', 'failed'].filter(count).map((o) => [o, count(o)]);
  notices = [() => LABELS.recorded(count('recorded')) + (skipped.length ? LABELS.notRecordedItems(skipped) : '')];
  reconcile();
  render();
}

document.addEventListener('input', (ev) => {
  if (ev.target.matches('[data-filter]')) { filter = ev.target.value; applyFilter(); }
});

document.addEventListener('change', (ev) => {
  if (ev.target.id === 'language') { chooseLanguage(ev.target.value); render(); ev.target.focus(); return; }
  if (ev.target.id === 'focus') location.hash = graphHash(ev.target.value, '');
  const uid = ev.target.dataset.viewed;
  if (!uid) return;
  if (ev.target.checked) { viewed.mark(uid, snap.viewKeys[uid]); ev.target.closest('details').open = false; }
  else viewed.unmark(uid);
  render();
});

document.addEventListener('keydown', (ev) => {
  const { path, focus, sel } = route();
  // 開いている要求の一覧があれば、Esc はその一覧だけを閉じる（閉じるのはブラウザ）。
  if (ev.key === 'Escape' && path === '#/graph' && sel && !document.querySelector(':popover-open')) location.hash = graphHash(focus, '');
});

window.addEventListener('resize', fitPanes);
$('graph-modal').addEventListener('close', () => { modal = null; $('graph-modal').innerHTML = ''; });

// 要素へのリンクは #/el/<UID>。ふつうはクリックを横取りするが、新しいタブで開かれたときは、その要素を選んだグラフに置き換える。
const redirect = () => {
  const el = /^#\/el\/(.+)$/.exec(route().path);
  if (el) location.replace(graphHash(el[1], el[1]));
  return !!el;
};
window.addEventListener('hashchange', () => { if (redirect()) return; flash = null; if (snap) loadError = null; render(); });
redirect();
$('language').value = language;
render();
load(false);
