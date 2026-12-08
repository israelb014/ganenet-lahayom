import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e', testMatch: '*.spec.js', timeout: 60000, workers: 1, retries: process.env.CI ? 1 : 0, reporter: 'list',
  use: { baseURL: 'http://localhost:8787', locale: 'he-IL', timezoneId: 'Asia/Jerusalem', trace: 'off' },
  projects: [
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: { command: 'npx wrangler dev --port 8787 --var RATE_OFF:1', url: 'http://localhost:8787/api/boot', reuseExistingServer: true, timeout: 120000 },
});
