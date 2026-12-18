// The base test for the emulator suites: page objects, seeded fixtures, and a
// console watch, wired in once so specs open with intent rather than setup.
import { test as base, expect } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { CheckinPage } from '../pages/CheckinPage.js';
import { ICFCheckinPage } from '../pages/ICFCheckinPage.js';
import { DisplayPage } from '../pages/DisplayPage.js';
import { LoginPage } from '../pages/LoginPage.js';
import { Dashboard } from '../pages/Dashboard.js';

const FIXTURES_PATH = 'e2e/.emulator-fixtures.json';

/** The seeded fixture manifest. Null when the suite is run outside the runner. */
export const fx = existsSync(FIXTURES_PATH)
  ? JSON.parse(readFileSync(FIXTURES_PATH, 'utf8'))
  : null;

// Console noise that is environmental rather than a defect: the dev server's
// own chatter, the Firestore emulator's connection logging, and the camera
// errors a headless runner without a real device produces.
const IGNORED_CONSOLE = [
  /favicon/i,
  /Download the React DevTools/i,
  /\[vite\]/i,
  /WebChannelConnection/i,
  /@firebase\/firestore.*Connection/i,
  /getUserMedia|NotFoundError|NotAllowedError|camera/i,
];

export const test = base.extend({
  checkinPage: async ({ page }, use) => { await use(new CheckinPage(page)); },
  icfCheckinPage: async ({ page }, use) => { await use(new ICFCheckinPage(page)); },
  displayPage: async ({ page }, use) => { await use(new DisplayPage(page)); },
  loginPage: async ({ page }, use) => { await use(new LoginPage(page)); },
  dashboard: async ({ page }, use) => { await use(new Dashboard(page)); },

  /**
   * Collected console errors and uncaught exceptions. A spec that cares asserts
   * `consoleErrors` is empty; one that provokes an error on purpose filters it.
   */
  consoleErrors: async ({ page }, use) => {
    const errors = [];
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const text = m.text();
      if (IGNORED_CONSOLE.some((re) => re.test(text))) return;
      errors.push(text);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    await use(errors);
  },

  /** Signs in as a seeded role and waits for the dashboard. */
  signInAs: async ({ loginPage, dashboard }, use) => {
    await use(async (email) => {
      await loginPage.signIn(email, fx.password);
      await dashboard.waitForLoad();
      return dashboard;
    });
  },
});

/**
 * A check-in page in its own browser context — a different phone, in other
 * words. Needed wherever two people check in on one QR: the page remembers the
 * last identity per browser and auto-submits it on the next visit, so reusing
 * one context makes the second person check in as the first.
 */
export async function newCheckinContext(browser) {
  const context = await browser.newContext({ permissions: ['camera'] });
  const page = await context.newPage();
  return { context, page, checkinPage: new CheckinPage(page) };
}

export { expect };
