// 実験 (c) の計測。node layout-measure.mjs <png の出力先フォルダー>
// 両方の配置で、全件を見て Viewed を付けるまでの操作（クリック、キー、スクロール）を数え、スクリーンショットを撮る。
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2];
const server = createServer(async (req, res) => {
  const f = join(here, new URL(req.url, 'http://x').pathname);
  let body;
  try { body = await readFile(f); } catch { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/json' });
  res.end(body);
}).listen(0);
const port = server.address().port;
const browser = await chromium.launch({ channel: 'chrome' });
const result = {};
for (const mode of ['all', 'one']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`http://localhost:${port}/layout.html?mode=${mode}`);
  await page.waitForSelector('.file');
  await page.screenshot({ path: join(out, `review-layout-${mode}.png`) });
  const n = await page.locator('nav a').count();
  const view = await page.evaluate(() => document.getElementById('main').clientHeight);
  let clicks = 0, keys = 0, scrolls = 0;
  for (let i = 0; i < n; i++) {
    // 見るために要るスクロール：本文の高さが画面に収まらない分。
    const h = await page.evaluate((i) => {
      const el = document.querySelector(mode === 'one' ? '.file' : `.file[data-i="${i}"]`);
      return el.getBoundingClientRect().height;
    }, i).catch(() => 0);
    scrolls += Math.max(0, Math.ceil(h / view) - 1);
    if (mode === 'all') {
      // 前の要素を畳んだので、次の要素の見出しは先頭に来る。チェックを押す。
      await page.locator(`[data-v="${i}"]`).click(); clicks++;
    } else {
      await page.keyboard.press('v'); keys++;
      if (i < n - 1) { await page.keyboard.press('j'); keys++; }
    }
  }
  result[mode] = { items: n, clicks, keys, scrolls, viewed: await page.locator('#count').textContent() };
}
await browser.close();
server.close();
console.log(JSON.stringify(result, null, 1));
