import { test, expect, expectNoSideScroll } from './pages.js';

test.describe('QA plan', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/test-strategy');
    await expect(page.locator('.requirements li').first()).toBeVisible();
  });

  test('covers team, scope, requirements and test areas', async ({ page }) => {
    for (const section of ['Team', 'What to test', 'What not to test', 'Requirements', 'Test areas']) {
      await expect(page.getByText(section, { exact: true }).first()).toBeVisible();
    }
    await expectNoSideScroll(page);
  });

  test('every requirement in the plan is in the matrix', async ({ page }) => {
    const planned = await page.locator('.requirements b').allInnerTexts();
    expect(planned.length).toBeGreaterThan(0);

    await page.getByRole('link', { name: 'requirements matrix' }).click();

    await expect(page.locator('.req-row').first()).toBeVisible();
    const tracked = await page.locator('.req-row td:first-child').allInnerTexts();
    expect(tracked).toEqual(planned);
  });

  test('a requirement opens its own row in the matrix', async ({ page }) => {
    await page.locator('.requirements a', { hasText: 'REQ-009' }).click();

    const row = page.locator('#REQ-009');
    await expect(row).toBeInViewport();
    await expect(row).toBeFocused();
  });
});
