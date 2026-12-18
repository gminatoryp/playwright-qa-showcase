// Head Count tab, against the live site. Runs in the weekly automation
// (.github/workflows/weekly-test-report.yml) and publishes under the
// Automation tab's "Head Count" category.
//
// READ-ONLY: it signs in as a counter and taps the tally, but never presses
// Save Count, so production head counts are never written. If a count is
// already saved for this Sunday it opens Edit and leaves via Cancel, which
// discards the change without a write.
//
// Requires a counter-role login — the suite is skipped (and left out of the
// published totals) if these are absent:
//   PW_COUNTER_EMAIL=counter@example.com PW_COUNTER_PASSWORD=secret \
//     npx playwright test e2e/counter-tab.spec.js
import { test, expect } from '@playwright/test';

const EMAIL = process.env.PW_COUNTER_EMAIL;
const PASSWORD = process.env.PW_COUNTER_PASSWORD;

// The upcoming Sunday (today if it is Sunday), formatted as the tab shows it.
// The runner sets TZ=America/New_York so this is the church's calendar day.
function thisSundayLabel() {
  const d = new Date();
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

test.describe('Head Count', () => {
  test.skip(!EMAIL || !PASSWORD, 'Set PW_COUNTER_EMAIL and PW_COUNTER_PASSWORD to run the Head Count checks.');

  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('login-email')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('login-email').fill(EMAIL);
    await page.getByTestId('login-password').fill(PASSWORD);
    await page.getByTestId('login-submit').click();
    await page.getByRole('button', { name: 'Head Count', exact: true }).click({ timeout: 30_000 });
    await expect(page.getByTestId('headcount-date')).toBeVisible({ timeout: 20_000 });
    // A count already saved this week shows a summary; Edit opens the tally
    // without writing anything. headcount-date renders while the saved count
    // is still loading, so wait for the tally OR the Edit button before
    // deciding — an instant isVisible() check raced the load and failed
    // every test once a real count had been saved for the week.
    const edit = page.getByTestId('headcount-edit');
    const plus = page.getByTestId('headcount-plus');
    await expect(plus.or(edit)).toBeVisible({ timeout: 20_000 });
    if (await edit.isVisible()) await edit.click();
    await expect(page.getByTestId('headcount-plus')).toBeVisible();
  });

  test("head count tab shows this Sunday's date with no date dropdown", async ({ page }) => {
    await expect(page.getByTestId('headcount-date')).toHaveText(thisSundayLabel());
    await expect(page.locator('#headcount-week')).toHaveCount(0);
  });

  test('head count tab plus and minus change the tally by one', async ({ page }) => {
    const tally = page.getByTestId('headcount-tally');
    const start = Number(await tally.innerText());
    await page.getByTestId('headcount-plus').click();
    await page.getByTestId('headcount-plus').click();
    await expect(tally).toHaveText(String(start + 2));
    await expect(page.getByTestId('headcount-input')).toHaveValue(String(start + 2));
    await page.getByTestId('headcount-minus').click();
    await expect(tally).toHaveText(String(start + 1));
  });

  test('head count tab clear asks first, then resets the tally to 0', async ({ page }) => {
    await page.getByTestId('headcount-plus').click();
    await page.getByTestId('headcount-clear').click();
    await page.getByRole('button', { name: 'Go back' }).click();
    await expect(page.getByTestId('headcount-tally')).not.toHaveText('0');
    await page.getByTestId('headcount-clear').click();
    await page.getByTestId('headcount-clear-confirm').click();
    await expect(page.getByTestId('headcount-tally')).toHaveText('0');
    await expect(page.getByTestId('headcount-minus')).toBeDisabled();
    await expect(page.getByTestId('headcount-clear')).toBeDisabled();
  });
});
