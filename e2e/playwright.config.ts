import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list']],
  use: {
    actionTimeout: 12_000,
    baseURL: process.env.WIMS_URL ?? 'http://localhost:7441',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    channel: process.env.WIMS_BROWSER,
  },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 900 } } }],
});
