import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 300_000,
  workers: 1,
  expect: { timeout: 60_000 },
  reporter: 'list',
  projects: [
    { name: 'chrome', use: { channel: 'chrome' } },
    { name: 'edge', use: { channel: 'msedge' } },
  ],
  // 画面の文言を日本語で確かめるテストのために、ブラウザの言語を固定する。
  use: { locale: 'ja-JP', viewport: { width: 1400, height: 900 }, actionTimeout: 60_000 },
});
