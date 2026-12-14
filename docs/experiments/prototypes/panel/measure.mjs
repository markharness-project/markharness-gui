// 使い捨て。本物のデータ（cloneRepo）と本物のサーバーで、2ペインの案を比べる。
// node docs/experiments/prototypes/panel/measure.mjs
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { cloneRepo, cleanup, BIN } from '../../../../test/helpers.mjs';
import { createApp } from '../../../../src/server/http.mjs';

const HERE = import.meta.dirname;
const IMG = join(HERE, '..', '..', 'img');
mkdirSync(IMG, { recursive: true });
const out = {};
const app = createApp({ project: cloneRepo(), bin: BIN });
const base = `http://127.0.0.1:${await app.listen(0)}`;
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const narrow = { COL_W: 216, NODE_W: 200 };
let graphRewrite = null;
await page.route('**/*', (route) => {
  const p = new URL(route.request().url()).pathname;
  if (/^\/proto\.(html|js|css)$/.test(p)) {
    const type = { html: 'text/html', js: 'text/javascript', css: 'text/css' }[p.split('.').pop()];
    return route.fulfill({ body: readFileSync(join(HERE, p.slice(1))), contentType: `${type}; charset=utf-8` });
  }
  if (p === '/graph.js' && graphRewrite) {
    return route.fetch().then(async (r) => route.fulfill({ response: r, body: graphRewrite(await r.text()) }));
  }
  return route.continue();
});

try {
  // 事実: 今の #/graph でノードを押すと何が起きるか
  const ix = await (await fetch(`${base}/api/snapshot`)).json();
  const { buildGraph } = await import('../../../../public/graph.js');
  const all = [...ix.requirements, ...ix.features, ...ix.scenarios];
  const sizes = all.map((e) => ({ uid: e.uid, id: e.id, n: buildGraph(ix, e.uid).nodes.length })).sort((a, b) => b.n - a.n);
  const big = sizes[0];
  out.biggestFocus = big;
  await page.goto(`${base}/#/graph?focus=${big.uid}`);
  await page.locator('main[data-ready=true] svg.graph').waitFor();
  out.fact = await page.evaluate(() => {
    const s = document.querySelector('.scroll');
    const svg = document.querySelector('svg.graph');
    return { svgWidth: svg.getAttribute('width'), viewBox: svg.getAttribute('viewBox'), scrollW: s.scrollWidth, clientW: s.clientWidth, scrollH: s.scrollHeight, clientH: s.clientHeight, wheelOrZoom: typeof window.onwheel === 'object' && !!document.querySelector('[data-zoom]') };
  });
  await page.evaluate(() => { document.querySelector('.scroll').scrollTop = 300; scrollTo(0, 120); });
  const target = page.locator('svg.graph a[data-kind=scenario]').nth(20);
  const clicked = await target.getAttribute('data-uid');
  const before = await page.evaluate(() => ({ st: document.querySelector('.scroll').scrollTop, wy: scrollY, hash: location.hash }));
  await target.click();
  await page.waitForFunction(() => location.hash.startsWith('#/el/') && document.querySelector('main h1')?.textContent !== '関係グラフ');
  out.fact.afterClick = await page.evaluate((uid) => {
    const s = [...document.querySelectorAll('.scroll')].pop();
    return { hash: location.hash, graphScrollTop: s.scrollTop, windowScrollY: scrollY, graphFocus: document.querySelector('svg.graph a.focus')?.dataset.uid === uid, graphTop: s.getBoundingClientRect().top, innerHeight };
  }, clicked);
  out.fact.before = before;
  await page.screenshot({ path: join(IMG, 'panel-before.png') });

  // 詳細がいちばん長いノードを、パネル幅で描いて測る
  const proto = (query) => page.goto(`${base}/proto.html?${query}`).then(() => page.waitForFunction(() => window.RENDERED));
  await proto(`fit=scale&state=partial&layout=fixed&focus=${big.uid}`);
  const lengths = await page.evaluate((uids) => uids.map((uid) => { window.proto.select(uid); const b = document.querySelector('.pbody'); return { uid, h: b.scrollHeight, client: b.clientHeight }; }), all.map((e) => e.uid));
  lengths.sort((a, b) => b.h - a.h);
  const A = lengths[0];
  out.longest = { ...A, id: all.find((e) => e.uid === A.uid).id, top5: lengths.slice(0, 5).map((l) => [all.find((e) => e.uid === l.uid).id, l.h]), overflowing: lengths.filter((l) => l.h > l.client).length, total: lengths.length };

  // 1. 幅の収め方
  out.fit = {};
  for (const fit of ['scale', 'scroll', 'narrow']) {
    graphRewrite = fit === 'narrow' ? (s) => s.replace('COL_W = 320, NODE_W = 280', `COL_W = ${narrow.COL_W}, NODE_W = ${narrow.NODE_W}`).replaceAll(' 38', ` ${Math.floor(narrow.NODE_W / 7.37)}`) : null;
    await proto(`fit=${fit}&state=partial&layout=fixed&focus=${big.uid}&sel=${big.uid}`);
    out.fit[fit] = await page.evaluate(() => {
      const pane = document.querySelector('.gpane').getBoundingClientRect();
      const svg = document.querySelector('svg.graph');
      const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
      const nodes = [...svg.querySelectorAll('a')];
      const inside = (r) => r.left >= pane.left && r.right <= pane.right && r.top >= pane.top && r.bottom <= Math.min(pane.bottom, innerHeight);
      return {
        paneWidth: Math.round(pane.width), scale: +scale.toFixed(3), fontPx: +(11 * scale).toFixed(1),
        nodes: nodes.length, visibleNow: nodes.filter((a) => inside(a.querySelector('rect').getBoundingClientRect())).length,
        truncated: nodes.filter((a) => a.querySelector('text').textContent.endsWith('…')).length,
        hScroll: document.querySelector('.gpane').scrollWidth > document.querySelector('.gpane').clientWidth,
      };
    });
    await page.screenshot({ path: join(IMG, `panel-fit-${fit}.png`) });
  }
  graphRewrite = null;

  // A と同じ近傍の B（確認待ちの Scenario を優先）
  const aGraph = buildGraph(ix, A.uid).nodes.filter((n) => n.kind !== 'binding' && n.href !== A.uid);
  const reviewable = (u) => (ix.status.elements?.[u]?.marks ?? []).some((m) => ['unreviewed', 'suspect'].includes(m.name));
  const B = aGraph.find((n) => n.kind === 'scenario' && reviewable(n.href)) ?? aGraph[0];
  out.AB = { A: out.longest.id, B: B.label, aUid: A.uid, bUid: B.href };

  // 2 × 3: 状態の保ち方とページの組み方。A を選ぶ → グラフを少し動かす → 本文を末尾へ → B を選ぶ → 確認後の描き直し
  out.state = {};
  for (const layout of ['fixed', 'sticky']) for (const state of ['partial', 'full']) {
    await proto(`fit=scroll&state=${state}&layout=${layout}&focus=${big.uid}`);
    const r = await page.evaluate(async ({ a, b }) => {
      const $ = (s) => document.querySelector(s);
      const frames = [];
      const sample = (ms) => new Promise((ok) => { const t0 = performance.now(); const tick = () => { const g = $('.gpane'); frames.push([g.scrollLeft, g.scrollTop, $('.pbody')?.scrollTop ?? -1, scrollY]); performance.now() - t0 < ms ? requestAnimationFrame(tick) : ok(); }; tick(); });
      const rectOf = (uid) => $(`svg.graph a[data-uid="${uid}"] rect`).getBoundingClientRect();
      const inView = (r) => r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
      window.proto.select(a);
      $('.gpane').scrollTop = 40; $('.gpane').scrollLeft = 30;
      const body = $('.pbody');
      const scroller = getComputedStyle(body).overflowY === 'auto' ? body : document.scrollingElement;
      scroller.scrollTop = scroller.scrollHeight;
      await new Promise(requestAnimationFrame);
      const clickedEl = $(`svg.graph a[data-uid="${b}"]`);
      clickedEl.focus({ preventScroll: true });
      const pre = { gl: $('.gpane').scrollLeft, gt: $('.gpane').scrollTop, wy: scrollY, bodyEnd: scroller.scrollTop };
      const t0 = performance.now();
      window.proto.select(b);
      const ms = +(performance.now() - t0).toFixed(1);
      frames.length = 0; await sample(300);
      const sw = { gl: $('.gpane').scrollLeft, gt: $('.gpane').scrollTop, wy: scrollY, bodyTop: $('.pbody').scrollTop, headingVisible: $('.ph').getBoundingClientRect().top >= 0, bInView: inView(rectOf(b)), graphInView: inView($('.gpane').getBoundingClientRect()), focusKept: document.activeElement === clickedEl, renderMs: ms, framesOff: frames.filter((f) => f[0] !== pre.gl || f[1] !== pre.gt).length };
      $('.pbody').scrollTop = 200;
      const mid = { gl: $('.gpane').scrollLeft, gt: $('.gpane').scrollTop, pt: $('.pbody').scrollTop, wy: scrollY };
      frames.length = 0;
      window.proto.afterReview();
      await sample(300);
      const rv = { gl: $('.gpane').scrollLeft, gt: $('.gpane').scrollTop, pt: $('.pbody').scrollTop, wy: scrollY, framesOff: frames.filter((f) => f[0] !== mid.gl || f[1] !== mid.gt || f[2] !== mid.pt).length };
      return { pre, switch: sw, review: { mid, after: rv } };
    }, { a: A.uid, b: B.href });
    out.state[`${layout}/${state}`] = r;
    if (state === 'partial') await page.screenshot({ path: join(IMG, `panel-layout-${layout}.png`) });
  }
  writeFileSync(join(HERE, 'result.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
} finally {
  await browser.close();
  await app.close();
  cleanup();
}
