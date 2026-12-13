import { LABELS } from './labels.js';
import { topbar, knowledge, attention, detail, graph, strictdoc } from './views.js';

const $ = (id) => document.getElementById(id);
let snap = null;
let flash = '';

const ROUTES = [['#/', '知識'], ['#/attention', LABELS.attention], ['#/graph', '関係グラフ'], ['#/strictdoc', 'StrictDoc']];

async function call(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'X-Markharness-Gui': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}

function render() {
  const [path, query = ''] = (location.hash || '#/').split('?');
  $('nav').innerHTML = ROUTES.map(([h, t]) => `<a href="${h}" class="${h === path ? 'on' : ''}">${t}</a>`).join('');
  if (!snap) return;
  $('top').innerHTML = topbar(snap);
  const focus = new URLSearchParams(query).get('focus') ?? '';
  const el = /^#\/el\/(.+)$/.exec(path);
  const view = el ? detail(snap, el[1]) : path === '#/attention' ? attention(snap) : path === '#/graph' ? graph(snap, focus) : path === '#/strictdoc' ? strictdoc(snap) : knowledge(snap);
  $('main').innerHTML = `${flash}${view}`;
  $('main').dataset.ready = 'true';
}

const box = (cls) => (t) => `<div class="${cls}" data-testid="flash">${t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</div>`;
const okBox = box('msg');
const errBox = box('err');

async function load(reload) {
  $('main').dataset.ready = 'false';
  if (snap) $('main').insertAdjacentHTML('afterbegin', '<p class="loading">読み込み中です。</p>');
  try {
    const r = reload ? await call('/api/reload', {}) : await call('/api/snapshot');
    snap = r.json;
    if (r.status !== 200) throw new Error(snap.error);
  } catch (e) {
    $('main').innerHTML = errBox(`読み込みに失敗しました\n${e.message}`);
    return;
  }
  render();
}

document.addEventListener('click', async (ev) => {
  if (ev.target.closest('[data-reload]')) { flash = ''; return load(true); }
  const b = ev.target.closest('[data-review]');
  if (!b) return;
  b.disabled = true;
  b.textContent = '記録しています…';
  $('main').insertAdjacentHTML('afterbegin', `<p class="loading">${LABELS.review}を記録し、状態を読み直しています（数秒かかります）。</p>`);
  try {
    const r = await call('/api/review', { uid: b.dataset.review, revision: snap.revision });
    if (r.status === 200) {
      snap = r.json.snapshot;
      flash = (r.json.exitCode === 0 ? okBox : errBox)(`${LABELS.review}: 終了コード ${r.json.exitCode}\n${r.json.stdout}${r.json.stderr}`);
    } else flash = errBox(`${LABELS.review}を記録しませんでした (${r.status})\n${r.json.error}`);
  } catch (e) {
    flash = errBox(`${LABELS.review}の結果を受け取れませんでした。サーバーが止まっていないか確かめ、再読み込みしてください。\n${e.message}`);
  }
  render();
  window.scrollTo(0, 0);
});

document.addEventListener('change', (ev) => {
  if (ev.target.id === 'focus') location.hash = `#/graph${ev.target.value ? `?focus=${ev.target.value}` : ''}`;
});

window.addEventListener('hashchange', () => { flash = ''; render(); });
render();
load(false);
