import { LABELS } from './labels.js';
import { topbar, attention, detail, graph } from './views.js';
import { recording } from './recording.js';
import { buildGraph } from './graph.js';

const $ = (id) => document.getElementById(id);
let snap = null;
let flash = '';
let lastRecorded = '';
let shown = { focus: null, sel: null };
let loading = false;

const ROUTES = [['#/attention', LABELS.attention], ['#/graph', '関係グラフ']];

async function call(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'X-Markharness-Gui': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}

const route = () => {
  const [hash, query = ''] = (location.hash || '#/').split('?');
  const q = new URLSearchParams(query);
  return { path: hash === '#/' ? '#/attention' : hash, focus: q.get('focus') ?? '', sel: q.get('sel') ?? '' };
};
const graphHash = (focus, sel) => `#/graph${focus || sel ? `?${new URLSearchParams(Object.entries({ focus, sel }).filter(([, v]) => v))}` : ''}`;
const nodeIn = (root, uid) => root.querySelector(`svg.graph a[data-uid="${uid}"]`);

function fitPanes() {
  const two = document.querySelector('.two');
  if (two) two.style.height = `${innerHeight - two.getBoundingClientRect().top - scrollY - 16}px`;
}

function render() {
  const { path, focus, sel } = route();
  const progress = recording.size ? `${LABELS.recording} ${recording.size} 件` : lastRecorded;
  $('nav').innerHTML = ROUTES.map(([h, t]) => `<a href="${h}" class="${h === path ? 'on' : ''}">${t}</a>`).join('') + `<span class="note" data-testid="recording">${progress}</span>`;
  if (!snap) return;
  $('top').innerHTML = topbar(snap);
  $('top').querySelector('[data-reload]').disabled = loading;
  const el = /^#\/el\/(.+)$/.exec(path);
  const onGraph = path === '#/graph';
  const view = el ? detail(snap, el[1]) : onGraph ? graph(snap, focus, sel) : attention(snap);
  const open = [...$('main').querySelectorAll('details[open]')].map((d) => d.dataset.uid);
  const pane = $('main').querySelector('.gpane'), body = $('main').querySelector('.pbody');
  const was = { left: pane?.scrollLeft ?? 0, top: pane?.scrollTop ?? 0, body: body?.scrollTop ?? 0, inPanel: !!document.activeElement?.closest('.panel') };
  $('main').innerHTML = `${flash}${view}`;
  for (const d of $('main').querySelectorAll('details')) if (open.includes(d.dataset.uid)) d.open = true;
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
  $('main').dataset.ready = 'true';
}

const box = (cls) => (t) => `<div class="${cls}" data-testid="flash">${t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</div>`;
const errBox = box('err');

async function load(reload) {
  if (loading) return;
  loading = true;
  const button = $('top').querySelector('[data-reload]');
  if (button) button.disabled = true;
  $('main').dataset.ready = 'false';
  if (snap) $('main').insertAdjacentHTML('afterbegin', '<p class="loading">読み込み中です。</p>');
  try {
    const r = reload ? await call('/api/reload', {}) : await call('/api/snapshot');
    snap = r.json;
    if (r.status !== 200) throw new Error(snap.error);
  } catch (e) {
    $('main').innerHTML = errBox(`読み込みに失敗しました\n${e.message}`);
    return;
  } finally {
    loading = false;
    $('top').querySelector('[data-reload]')?.removeAttribute('disabled');
  }
  render();
}

// パンくずから押したノードを、グラフの真ん中までスクロールして光らせる。選択は変えない。
function showNode(uid) {
  const pane = $('main').querySelector('.gpane'), node = pane?.querySelector(`svg.graph a[data-uid="${uid}"]`);
  if (!node) return;
  const r = node.getBoundingClientRect(), p = pane.getBoundingClientRect();
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  pane.scrollBy({ top: r.top + r.height / 2 - (p.top + p.height / 2), left: Math.min(0, r.left - p.left) + Math.max(0, r.right - p.right), behavior: smooth ? 'smooth' : 'auto' });
  node.classList.remove('flash');
  node.getBoundingClientRect();
  node.classList.add('flash');
}

document.addEventListener('click', async (ev) => {
  if (ev.target.closest('[data-reload]')) { flash = ''; return load(true); }
  const { focus, sel } = route();
  if (ev.target.closest('[data-close]')) { location.hash = graphHash(focus, ''); return; }
  if (ev.target.closest('[data-focus-sel]')) { location.hash = graphHash(sel, sel); return; }
  if (ev.target.closest('[data-unfocus]')) { location.hash = graphHash('', sel); return; }
  const goto = ev.target.closest('[data-goto]');
  if (goto) { goto.closest('[popover]')?.hidePopover(); showNode(goto.dataset.goto); return; }
  const a = ev.target.closest('.two a[href^="#/el/"]');
  if (a) {
    ev.preventDefault();
    const uid = a.getAttribute('href').slice('#/el/'.length);
    const drawn = buildGraph(snap, focus || null).nodes.some((n) => n.href === uid);
    if (uid !== sel) location.hash = graphHash(drawn ? focus : uid, uid);
    return;
  }
  const b = ev.target.closest('[data-review]');
  if (!b) return;
  const uid = b.dataset.review;
  recording.add(uid);
  render();
  let failure = '';
  try {
    const r = await call('/api/review', { uid, revision: snap.revision });
    if (r.status !== 200) failure = `${LABELS.review}を記録しませんでした (${r.status})\n${r.json.error}`;
    else {
      if (r.json.snapshot.loadedAt > snap.loadedAt) snap = r.json.snapshot;
      if (r.json.exitCode !== 0) failure = `${LABELS.review}: 終了コード ${r.json.exitCode}\n${r.json.stdout}${r.json.stderr}`;
      else lastRecorded = `直近 ${r.json.uids.length} 件を記録しました`;
    }
  } catch (e) {
    failure = `${LABELS.review}の結果を受け取れませんでした。サーバーが止まっていないか確かめ、再読み込みしてください。\n${e.message}`;
  }
  recording.delete(uid);
  if (failure) flash = errBox(failure);
  render();
  if (failure) window.scrollTo(0, 0);
});

document.addEventListener('change', (ev) => {
  if (ev.target.id === 'focus') location.hash = graphHash(ev.target.value, '');
});

document.addEventListener('keydown', (ev) => {
  const { path, focus, sel } = route();
  // 開いている要求の一覧があれば、Esc はその一覧だけを閉じる（閉じるのはブラウザ）。
  if (ev.key === 'Escape' && path === '#/graph' && sel && !document.querySelector(':popover-open')) location.hash = graphHash(focus, '');
});

window.addEventListener('resize', fitPanes);

window.addEventListener('hashchange', () => { flash = ''; render(); });
render();
load(false);
