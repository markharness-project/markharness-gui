import { topbar, detail } from '/views.js';
import { graphSvg } from '/graph.js';

const q = new URLSearchParams(location.search);
const v = { fit: q.get('fit') ?? 'scale', state: q.get('state') ?? 'full', layout: q.get('layout') ?? 'fixed' };
Object.assign(document.documentElement.dataset, v);
const $ = (s) => document.querySelector(s);
const snap = await (await fetch('/api/snapshot')).json();
let focus = q.get('focus') || null;
let sel = q.get('sel') || null;

const panelHtml = () => {
  if (!sel) return '';
  const [, head, body] = /^(<h1>[\s\S]*?<\/h1><div class="uid">[\s\S]*?<\/div>)([\s\S]*)$/.exec(detail(snap, sel).split('<h2>近傍のグラフ</h2>')[0]);
  return `<header class="ph"><div>${head}</div><button data-close>閉じる</button></header><div class="pbody">${body}</div>`;
};
const markSel = () => {
  for (const a of document.querySelectorAll('svg.graph a')) a.classList.toggle('sel', a.dataset.uid === sel);
};
const fill = () => {
  const two = $('.two');
  document.documentElement.style.setProperty('--nav', `${$('#nav').offsetHeight}px`);
  document.documentElement.style.setProperty('--fill', `${innerHeight - two.getBoundingClientRect().top - 16}px`);
};
const where = () => ({ gl: $('.gpane')?.scrollLeft ?? 0, gt: $('.gpane')?.scrollTop ?? 0, pt: $('.pbody')?.scrollTop ?? 0, wy: scrollY });

function renderAll(keepPanel) {
  const w = where();
  $('#top').innerHTML = topbar(snap);
  $('#main').innerHTML = `<div class="two${sel ? ' open' : ''}"><div class="gpane">${graphSvg(snap, focus)}</div><aside class="panel">${panelHtml()}</aside></div>`;
  markSel(); fill();
  $('.gpane').scrollLeft = w.gl; $('.gpane').scrollTop = w.gt; scrollTo(0, w.wy);
  if (keepPanel && $('.pbody')) $('.pbody').scrollTop = w.pt;
}
function renderPanel() {
  $('.two').classList.toggle('open', !!sel);
  $('.panel').innerHTML = panelHtml();
  markSel();
}
const select = (uid) => { sel = uid; v.state === 'partial' ? renderPanel() : renderAll(false); };
window.proto = {
  select,
  afterReview() {
    if (v.state === 'full') return renderAll(true);
    const w = where();
    $('.gpane').innerHTML = graphSvg(snap, focus);
    markSel();
    $('.gpane').scrollLeft = w.gl; $('.gpane').scrollTop = w.gt;
    $('.panel').innerHTML = panelHtml();
    $('.pbody').scrollTop = w.pt;
  },
  close() { sel = null; v.state === 'partial' ? renderPanel() : renderAll(false); },
};
document.addEventListener('click', (ev) => {
  const a = ev.target.closest('svg.graph a');
  if (a) { ev.preventDefault(); select(a.dataset.href ?? a.getAttribute('href').slice(5)); }
  if (ev.target.closest('[data-close]')) window.proto.close();
});
renderAll(false);
window.RENDERED = true;
