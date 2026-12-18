// Accessibility of the three pages a visitor can reach without signing in.
//
// Scoped to `critical` violations. axe reports four impact levels, and the
// lower ones are largely advisory — failing the build on "minor" trains people
// to ignore the whole check. Critical means a real user is actually blocked.
//
// Read-only: these specs open pages and inspect the DOM. They never sign in and
// never submit, so the project is safe to run on its own.
import AxeBuilder from '@axe-core/playwright';
import { test, expect, fx } from '../support/test.js';

/** The critical violations on the current page, as `rule: description` lines. */
async function criticalViolations(page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  return violations
    .filter((v) => v.impact === 'critical')
    .map((v) => `${v.id}: ${v.help} (${v.nodes.length} node(s))`);
}

test.describe('accessibility', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  test('the check-in page has no critical violations', async ({ page }) => {
    await page.goto(fx.urls.valid);
    await expect(page.getByTestId('checkin-first-name')).toBeVisible();

    expect(await criticalViolations(page)).toEqual([]);
  });

  test('the sign-in page has no critical violations', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('login-email')).toBeVisible();

    expect(await criticalViolations(page)).toEqual([]);
  });

  test('the display page has no critical violations', async ({ page }) => {
    await page.goto('/#/display');
    await expect(page.getByTestId('display-qr')).toBeVisible();

    expect(await criticalViolations(page)).toEqual([]);
  });
});
