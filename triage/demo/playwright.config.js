import { defineConfig } from '@playwright/test';

// Same retry policy as the real suite in CI: two retries, so a test that fails
// all three attempts is a consistent failure.
export default defineConfig({
  testDir: '.',
  outputDir: '../../test-results/demo',
  retries: 2,
  fullyParallel: true,
  timeout: 10_000,
  expect: { timeout: 1_500 },
  reporter: [['list'], ['json', { outputFile: '../../test-reports/demo-results.json' }]],
  use: { actionTimeout: 2_000, launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {} },
});
