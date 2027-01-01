// WCAG 2.1 A and AA rules that axe can check, on every page. Fails on critical and
// serious violations: lower levels are advisory, and failing on those teaches people
// to ignore the check.
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './pages.js';

const PAGES = [
  { name: 'QA Metrics', path: '/', ready: '.sprint' },
  { name: 'QA plan', path: '/test-strategy', ready: '.requirements li' },
  { name: 'Requirements matrix', path: '/test-strategy', ready: '.requirements li', tab: 'Requirements Matrix' },
  { name: 'Test coverage', path: '/test-strategy', ready: '.requirements li', tab: 'Test Coverage' },
  { name: 'Open defects', path: '/defects', ready: 'tbody tr' },
  { name: 'Defect analysis', path: '/defects/analysis', ready: '.recharts-surface' },
  { name: 'Defect details', path: '/defects/DEF-019', ready: 'h1' },
  { name: 'Settings', path: '/settings', ready: 'h1' },
  { name: 'Report a defect', path: '/defects?report=1', ready: 'dialog' },
];

for (const { name, path, ready, tab } of PAGES) {
  test(`${name} has no serious accessibility faults`, async ({ page }) => {
    // Otherwise axe can measure text contrast halfway through a fade
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    await expect(page.locator(ready).first()).toBeVisible();
    if (tab) await page.getByText(tab, { exact: true }).click();
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      // A hidden input inside Dash's own dropdown, which the app cannot change
      .exclude('.dash-dropdown-focus-target')
      .analyze();

    const found = violations
      .filter((v) => ['critical', 'serious'].includes(v.impact))
      .map((v) => `${v.impact}: ${v.help} (${v.nodes.length}x, first at ${v.nodes[0].target})`);
    expect(found).toEqual([]);
  });
}
