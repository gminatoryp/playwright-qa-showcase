// Page object for the signed-in dashboard (src/attendance/AdminDashboard.jsx).
//
// Tabs are addressed by their TABS_BY_ROLE key ('qr', 'reports', …) rather than
// their on-screen label, because the key is the thing the role config actually
// names — the label is presentation and has already been reworded once.
import { expect } from '@playwright/test';

export class Dashboard {
  constructor(page) {
    this.page = page;
    this.nav = page.getByTestId('dashboard-tabs');
    this.roleBadge = page.getByTestId('role-badge');
    this.signOut = page.getByTestId('sign-out');
  }

  tab(key) {
    return this.page.getByTestId(`tab-${key}`);
  }

  subtab(key) {
    return this.page.getByTestId(`subtab-${key}`);
  }

  membersSubtab(key) {
    return this.page.getByTestId(`subtab-members-${key}`);
  }

  automationSubtab(key) {
    return this.page.getByTestId(`subtab-automation-${key}`);
  }

  /** Wait for the dashboard to have replaced the login screen. */
  async waitForLoad() {
    await expect(this.roleBadge).toBeVisible({ timeout: 30_000 });
  }

  async openTab(key) {
    await this.tab(key).click();
  }

  /** The tab labels this role can actually see, in nav order. */
  async visibleTabLabels() {
    if (!(await this.nav.count())) return [];
    return (await this.nav.locator('button').allInnerTexts()).map((t) => t.trim());
  }
}
