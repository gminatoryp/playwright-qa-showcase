// Browser tests for the QA Metrics Dashboard, run by .github/workflows/dashboard.yml.
//
// The site is a public demo with sample data. It has no sign-in, and anything a visitor
// enters stays in their own browser, so these tests can report and close defects on the
// live site without changing it for anyone else.
//
// To test another copy:  BASE_URL=http://localhost:8050 npm run test:dashboard
import { defineConfig, devices } from '@playwright/test';

const functional = ['metrics.spec.js', 'defects.spec.js', 'strategy.spec.js'];

export default defineConfig({
  testDir: '.',
  outputDir: '../test-results/dashboard',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // One retry absorbs a network blip. The report still marks the test as flaky.
  retries: process.env.CI ? 1 : 0,
  workers: 4,
  timeout: 45_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI
    ? [['list'], ['github'], ['blob', { outputDir: '../blob-report' }]]
    : [['list'], ['html', { open: 'never', outputFolder: '../playwright-report' }]],
  use: {
    baseURL: process.env.BASE_URL || 'https://qa-dash.up.railway.app',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  projects: [
    { name: 'desktop', testMatch: functional, use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', testMatch: functional, use: { ...devices['Pixel 7'] } },
    { name: 'accessibility', testMatch: 'accessibility.spec.js', use: { ...devices['Desktop Chrome'] } },
  ],
});
