// Playwright config for end-to-end smoke/walkthrough tests.
//
// Runs against the live site by default (read-only). Override with:
//   BASE_URL=http://localhost:5173 npx playwright test
//
// Admin walkthrough needs credentials, passed via env (never commit them):
//   PW_EMAIL=you@example.com PW_PASSWORD=secret npx playwright test
//
// Uses the Chromium that ships with this environment.
import { defineConfig, devices } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Load credentials from .env.local / .env (git-ignored) so you don't have to
// type PW_EMAIL / PW_PASSWORD on every run. Existing env vars win, so you can
// still override on the command line. Minimal parser — no extra dependency.
for (const file of ['.env.local', '.env']) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    const key = m[1];
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

// Use the Chromium bundled in this dev environment when present; otherwise fall
// back to Playwright's own download (CI / a normal machine after
// `npx playwright install chromium`).
const BUNDLED_CHROME = '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';

// A CI runner has no camera, so html5-qrcode's start() rejects and it leaves
// #att-qr-reader empty — a zero-height box, which Playwright correctly reports
// as not visible. That failed the scanner test for an environmental reason
// rather than a real one. These flags hand Chromium a synthetic camera and
// auto-accept the permission prompt, so the scanner actually starts and the
// test measures the app instead of the runner.
// The QR video the emulator-camera project plays into getUserMedia. Absolute,
// because Chromium resolves this flag against its own working directory.
const QR_VIDEO = resolve('e2e/.qr-video/icf-valid.y4m');
const SUNDAY_QR_VIDEO = resolve('e2e/.qr-video/sunday-valid.y4m');

const launchOptions = {
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  ...(existsSync(BUNDLED_CHROME) ? { executablePath: BUNDLED_CHROME } : {}),
};

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  // One worker, always. Every emulator project shares a single Firestore, and
  // specs seed and clear data around themselves — so two spec FILES running in
  // parallel workers wipe each other's fixtures mid-test. fullyParallel: false
  // only serialises tests within a file; it does not stop Playwright putting
  // different files on different workers. This is the same reason the rules
  // suite pins maxWorkers to 1.
  workers: 1,
  // No retries locally: a test that only passes on the second run is a bug
  // report, not a pass. CI retries twice to absorb runner flake.
  retries: process.env.CI ? 2 : 0,
  // The json report is what scripts/publish-test-report.mjs reads to build the
  // dashboard's Automation tab — structured results rather than grepping the
  // console log, so a test that moves or gets renamed still counts correctly.
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['json', { outputFile: 'test-reports/results.json' }],
  ],
  use: {
    baseURL: process.env.BASE_URL || 'https://app.example.com',
    permissions: ['camera'],
    screenshot: 'on',
    trace: 'retain-on-failure',
    video: 'off',
    // Route browser traffic through the agent proxy when one is configured
    // (required for outbound HTTPS in this environment). Harmless locally.
    ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY }, ignoreHTTPSErrors: true } : {}),
  },
  projects: [
    // Live production, read-only. Nothing here may write.
    {
      name: 'smoke',
      testMatch: ['public.spec.js', 'comprehensive-qr-test.spec.js', 'admin.spec.js', 'counter-tab.spec.js'],
      use: { ...devices['Desktop Chrome'], launchOptions },
    },
    // Emulator-backed write flows. Run by scripts/run-e2e-emulator.sh, which
    // points BASE_URL at its own guarded port — never at production.
    {
      name: 'emulator',
      testMatch: ['emulator/**/*.spec.js', 'emulator.spec.js', 'walkthrough.spec.js'],
      testIgnore: ['emulator/**/*.camera.spec.js', 'emulator/**/*.sunday-camera.spec.js'],
      use: { ...devices['Desktop Chrome'], launchOptions },
    },
    // The ICF check-in page can only be reached by scanning its QR, so these
    // specs need a camera that is actually showing one. The Y4M is built from
    // the app's own display page by scripts/make-qr-video.mjs.
    {
      name: 'emulator-camera',
      testMatch: ['emulator/**/*.camera.spec.js'],
      testIgnore: ['emulator/**/*.sunday-camera.spec.js'],
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          ...launchOptions,
          args: [
            ...launchOptions.args,
            `--use-file-for-fake-video-capture=${QR_VIDEO}`,
          ],
        },
      },
    },
    // The same idea for the Sunday page, whose scanner only appears when the URL
    // carries no usable token. Its own project because the fake camera file is
    // fixed at browser launch, so one video per project.
    {
      name: 'emulator-camera-sunday',
      testMatch: ['emulator/**/*.sunday-camera.spec.js'],
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          ...launchOptions,
          args: [
            ...launchOptions.args,
            `--use-file-for-fake-video-capture=${SUNDAY_QR_VIDEO}`,
          ],
        },
      },
    },
    // Accessibility, run against the emulator's guarded dev server like the
    // other local projects. Its own project so `--project=a11y` is a safe set
    // on its own: it only reads pages, and never signs in or writes.
    {
      name: 'a11y',
      testMatch: ['a11y/**/*.spec.js'],
      use: { ...devices['Desktop Chrome'], launchOptions },
    },
    // Kept so `npx playwright test --project=chromium` still means what it did.
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], launchOptions },
    },
  ],
});
