import { test, expect, expectNoSideScroll } from './pages.js';

test.describe('Defects', () => {
  test('lists open defects only, and every one is unresolved', async ({ page, defects }) => {
    await defects.open();
    const count = await defects.openCount();
    await expect(defects.total).toHaveText(new RegExp(`of ${count}$`));
    await expect(defects.rows.filter({ hasText: /Resolved|Closed/ })).toHaveCount(0);
    await expectNoSideScroll(page);
  });

  test('filters by severity', async ({ defects }) => {
    await defects.open('/all');
    const all = await defects.total.innerText();
    await defects.severity.selectOption('Critical');

    await expect(defects.total).not.toHaveText(all);
    const shown = await defects.rows.count();
    expect(shown).toBeGreaterThan(0);
    await expect(defects.rows.filter({ hasText: 'Critical' })).toHaveCount(shown);
  });

  test('finds a defect by its ID and opens it', async ({ page, defects }) => {
    await defects.open('/all');
    const id = await defects.rows.nth(3).getByRole('link').first().innerText();
    await defects.search.fill(id);
    await expect(defects.rows).toHaveCount(1);

    await defects.rows.getByRole('link', { name: id }).click();
    await expect(page).toHaveURL(new RegExp(`/defects/${id}$`));
  });

  test('says so when nothing matches, and Clear brings the list back', async ({ page, defects }) => {
    await defects.open();
    await defects.search.fill('no defect has this title');
    await expect(page.getByText('No defects match your filters.')).toBeVisible();
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(defects.rows.first()).toBeVisible();
  });

  test('analysis sits under Defects, and the old addresses still work', async ({ page }) => {
    await page.goto('/analytics');
    await expect(page).toHaveURL(/\/defects\/analysis$/);
    for (const chart of ['Defects by type', 'Defects by test area', 'Defects reported each month', 'Team workload']) {
      await expect(page.getByRole('heading', { name: chart })).toBeVisible();
    }
    await expectNoSideScroll(page);

    await page.goto('/team');
    await expect(page).toHaveURL(/\/test-strategy$/);
  });
});
