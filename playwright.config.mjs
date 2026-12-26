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
  use: { viewport: { width: 1400, height: 900 }, actionTimeout: 60_000 },
});
