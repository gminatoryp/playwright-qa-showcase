import { test, expect, expectNoSideScroll } from './pages.js';

const BUG = {
  title: 'Gift card balance is ignored at checkout',
  description: 'The full price is charged even when the card covers it.',
  severity: 'Critical',
  environment: 'Production',
};

test.describe('QA Metrics', () => {
  test.beforeEach(({ metrics }) => metrics.open());

  test('names the project and links to its QA plan', async ({ page, metrics }) => {
    await expect(metrics.project).toHaveText('E-Commerce Platform Redesign');
    await expectNoSideScroll(page);

    await metrics.planLink.click();

    await expect(page).toHaveURL(/\/test-strategy$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('E-Commerce Platform Redesign');
  });

  test('has exactly one sprint in progress, and its totals add up', async ({ metrics }) => {
    await expect(metrics.sprints).toHaveCount(6);
    const current = metrics.sprints.filter({ hasText: 'In Progress' });
    await expect(current).toHaveCount(1);

    const text = await current.innerText();
    const [, run, total] = text.match(/(\d+) of (\d+) tests run/).map(Number);
    const areas = [...text.matchAll(/(\d+)\/(\d+)/g)].map(([, a, b]) => [Number(a), Number(b)]);
    expect(areas.reduce((sum, [a]) => sum + a, 0)).toBe(run);
    expect(areas.reduce((sum, [, b]) => sum + b, 0)).toBe(total);
  });

  test('shows the same open count as the Defects page', async ({ metrics, defects }) => {
    const count = await metrics.openCount();
    await metrics.openDefects.click();
    await expect(defects.openTab).toHaveText(`Open defects (${count})`);
  });

  test('a reported defect is counted, and resolving it takes it off', async ({ page, metrics, defects, panel }) => {
    const before = await metrics.openCount();

    await metrics.report.click();
    await panel.fill(BUG);
    const id = await panel.submit();
    await metrics.expectOpenCount(before + 1);

    await page.goto(`/defects/${id}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(BUG.title);
    await defects.setStatus('Resolved');

    await metrics.open();
    await metrics.expectOpenCount(before);
  });

  test('a report needs a description before it can continue', async ({ metrics, panel }) => {
    await metrics.report.click();
    await panel.title.fill(BUG.title);
    await panel.next.click();
    await panel.expectStep(1);
  });

  test('a report is private to the visitor who wrote it', async ({ browser, metrics, panel, baseURL }) => {
    const before = await metrics.openCount();
    await metrics.report.click();
    await panel.fill(BUG);
    await panel.submit();

    const other = await browser.newContext({ baseURL });
    const theirs = new metrics.constructor(await other.newPage());
    await theirs.open();
    await theirs.expectOpenCount(before);
    await other.close();
  });

  test('switching project changes every page', async ({ page, metrics, defects }) => {
    await metrics.chooseProject('Mobile Banking App');
    const count = await metrics.openCount();

    await defects.open();
    await expect(defects.openTab).toHaveText(`Open defects (${count})`);
    await expect(defects.project).toHaveValue('beta');

    await page.goto('/test-strategy');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Mobile Banking App');
  });
});
