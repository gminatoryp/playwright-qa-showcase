// Page objects for the dashboard, and a `test` that provides them.
import { test as base, expect } from '@playwright/test';

export { expect };

const numberIn = async (locator) => Number((await locator.innerText()).match(/\d+/)[0]);

export class MetricsPage {
  constructor(page) {
    this.page = page;
    this.project = page.getByRole('heading', { level: 1 });
    this.openDefects = page.getByRole('link', { name: /^See all \d+ open defects$/ });
    this.planLink = page.getByRole('link', { name: 'View the QA plan' });
    this.sprints = page.locator('.sprint');
    this.report = page.getByRole('button', { name: 'Report defect' });
  }

  async open() {
    await this.page.goto('/');
    await expect(this.openDefects).toBeVisible();
  }

  openCount() {
    return numberIn(this.openDefects);
  }

  async expectOpenCount(count) {
    await expect(this.openDefects).toHaveText(`See all ${count} open defects`);
  }

  async chooseProject(name) {
    await this.page.locator('#project-selector').click();
    await this.page.getByRole('option', { name }).click();
    await expect(this.project).toHaveText(name);
  }
}

export class DefectsPage {
  constructor(page) {
    this.page = page;
    this.openTab = page.getByRole('link', { name: /^Open defects \(\d+\)$/ });
    this.rows = page.locator('tbody tr');
    this.search = page.getByRole('searchbox', { name: 'Search by title, ID or test area' });
    this.severity = page.getByLabel('Filter by severity');
    this.project = page.getByLabel('Active project');
    this.total = page.getByText(/^Showing \d+ of \d+$/);
  }

  async open(view = '') {
    await this.page.goto(`/defects${view}`);
    await expect(this.openTab).toBeVisible();
  }

  openCount() {
    return numberIn(this.openTab);
  }

  async setStatus(status) {
    await this.page.getByRole('button', { name: status, exact: true }).click();
  }
}

/** The four-step form. The dashboard shows it in a frame, the defect pages do not. */
export class ReportPanel {
  constructor(scope) {
    this.scope = scope;
    this.title = scope.getByLabel('Title');
    this.next = scope.getByRole('button', { name: 'Next' });
    this.saved = scope.getByRole('heading', { name: /^DEF-\d+ reported$/ });
  }

  async expectStep(number) {
    await expect(this.scope.getByText(`Step ${number} of 4`)).toBeVisible();
  }

  /** Fills every step and stops at the review. */
  async fill({ title, description, severity, environment }) {
    await this.title.fill(title);
    await this.scope.getByLabel('Description').fill(description);
    await this.next.click();
    await this.scope.getByLabel(severity).check();
    await this.scope.getByLabel(environment, { exact: true }).check();
    await this.next.click();
    await this.expectStep(3);
    await this.next.click();
    await this.expectStep(4);
  }

  /** Sends the report and returns the new defect's ID. */
  async submit() {
    await this.scope.getByRole('dialog').getByRole('button', { name: 'Report defect' }).click();
    await expect(this.saved).toBeVisible();
    return (await this.saved.innerText()).split(' ')[0];
  }
}

export const test = base.extend({
  metrics: async ({ page }, use) => use(new MetricsPage(page)),
  defects: async ({ page }, use) => use(new DefectsPage(page)),
  panel: async ({ page }, use) => use(new ReportPanel(page.frameLocator('iframe[title="Report a defect"]'))),
});

/** Fails if the page is wider than the screen. */
export async function expectNoSideScroll(page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(extra, 'pixels wider than the screen').toBeLessThanOrEqual(0);
}
