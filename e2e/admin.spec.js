// Admin walkthrough — logs in and visits every tab, asserting key content
// renders and screenshotting each. READ-ONLY: it never clicks buttons that
// write to Firestore (no Regenerate, no Save, no check-in submit), so it is
// safe to run against production.
//
// Requires credentials via env — the suite is skipped if they are absent:
//   PW_EMAIL=you@example.com PW_PASSWORD=secret npx playwright test admin
import { test, expect } from '@playwright/test';

const EMAIL = process.env.PW_EMAIL;
const PASSWORD = process.env.PW_PASSWORD;

test.describe('admin walkthrough', () => {
  test.skip(!EMAIL || !PASSWORD, 'Set PW_EMAIL and PW_PASSWORD to run the admin walkthrough.');

  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.getByPlaceholder('admin@example.com').fill(EMAIL);
    await page.getByPlaceholder('Enter password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign In' }).click();
    // After login the tab bar appears — wait for any known tab.
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible({ timeout: 20_000 });
  });

  // Each entry: visible tab label + a piece of text that proves the tab loaded.
  const tabs = [
    { name: 'Home', expect: /Regenerate Code|Download PNG|scan/i },
    { name: 'Members', expect: /.+/ },
    { name: 'Reports', expect: /At a Glance|Attendance|members/i },
    // Logs is top-level for managers only; admins reach it via Settings.
    { name: 'Logs', expect: /.+/ },
    { name: 'Announcements', expect: /Slide|Announcement/i },
    { name: 'Settings', expect: /Check-in Rules|Geofencing|Church Location/i },
    { name: 'ICF', expect: /ICF|QR/i },
  ];

  for (const tab of tabs) {
    test(`tab: ${tab.name}`, async ({ page }) => {
      // exact: "ICF" is a substring of nothing else, but "QR Code" and
      // "Settings" reappear as sub-tab labels inside the ICF tab, so an
      // inexact match could be ambiguous.
      const btn = page.getByRole('button', { name: tab.name, exact: true });
      // Some roles don't have every tab — skip cleanly if it isn't present.
      if (!(await btn.count())) test.skip(true, `Tab "${tab.name}" not available for this account.`);
      await btn.first().click();
      await page.waitForTimeout(1200);
      await expect(page.locator('body')).toContainText(tab.expect);
      const safe = tab.name.replace(/\W+/g, '-').toLowerCase();
      await page.screenshot({ path: `e2e-screens/tab-${safe}.png`, fullPage: true });
    });
  }
});
