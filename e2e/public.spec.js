// Public (unauthenticated) routes — safe to run anytime, no login, no writes.
import { test, expect } from '@playwright/test';

test('login screen renders', async ({ page }) => {
  await page.goto('/');
  // Email + password fields and the Sign In button should be present.
  await expect(page.getByPlaceholder('admin@example.com')).toBeVisible();
  await expect(page.getByPlaceholder('Enter password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();
  await page.screenshot({ path: 'e2e-screens/01-login.png', fullPage: true });
});

test('check-in page renders', async ({ page }) => {
  await page.goto('/#/checkin');
  // The check-in form asks for the member's name/email, or shows an
  // expired/invalid-code message — either way the page must not be blank.
  await expect(page.locator('body')).not.toBeEmpty();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'e2e-screens/02-checkin.png', fullPage: true });
});

test('display page renders', async ({ page }) => {
  await page.goto('/#/display');
  await expect(page.getByText('IBC Member Sign-In')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'e2e-screens/03-display.png', fullPage: true });
});
