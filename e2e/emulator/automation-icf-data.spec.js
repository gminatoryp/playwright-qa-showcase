// The Automation dashboard, and the ICF school list.
//
// The Automation tab is what this whole suite reports into, so the thing worth
// asserting is that the numbers on it agree with each other: a matrix that
// accounts for fewer tests than the run claims is exactly the failure it exists
// to make visible.
import { test, expect, fx } from '../support/test.js';
import { readFileSync } from 'node:fs';
import * as db from '../support/db.js';
import { SEED_PASSWORD, ICF_SCHOOLS, AUTOMATION_REPORT } from '../support/fixture-data.js';

async function openAutomation(loginPage, dashboard, who = 'admin@test.local') {
  await loginPage.signIn(who, SEED_PASSWORD);
  await dashboard.waitForLoad();
  await dashboard.openTab('automation');
}

test.describe('automation dashboard', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  // Several of these replace the report collection; put it back afterwards.
  async function withReports(docs, fn) {
    const original = await db.all('automation_reports');
    await db.clearCollection('automation_reports');
    for (const [id, data] of Object.entries(docs)) await db.setDoc(`automation_reports/${id}`, data);
    try {
      await fn();
    } finally {
      await db.clearCollection('automation_reports');
      for (const { id, ...data } of original) await db.setDoc(`automation_reports/${id}`, data);
    }
  }

  test('the category matrix accounts for every test in the run', async ({ page, loginPage, dashboard }) => {
    await openAutomation(loginPage, dashboard);
    await expect(page.getByTestId('automation-banner')).toBeVisible();

    let counted = 0;
    for (const key of Object.keys(AUTOMATION_REPORT.categoryTests)) {
      const cell = page.getByTestId(`automation-category-${key}`).getByTestId('automation-category-tests');
      await expect(cell, `no matrix row for the ${key} category`).toBeVisible();
      counted += Number(await cell.getAttribute('data-tests'));
    }

    expect(counted, 'the matrix accounts for a different number of tests than the run reported')
      .toBe(AUTOMATION_REPORT.total);
  });

  test('each category shows the count it was reported with', async ({ page, loginPage, dashboard }) => {
    await openAutomation(loginPage, dashboard);
    await expect(page.getByTestId('automation-banner')).toBeVisible();

    for (const [key, tests] of Object.entries(AUTOMATION_REPORT.categoryTests)) {
      const cell = page.getByTestId(`automation-category-${key}`).getByTestId('automation-category-tests');
      await expect(cell, `wrong test count shown for ${key}`).toHaveAttribute('data-tests', String(tests));
    }
  });

  test('a passing run reports as passed, not stale', async ({ page, loginPage, dashboard }) => {
    await openAutomation(loginPage, dashboard);

    const banner = page.getByTestId('automation-banner');
    await expect(banner).toHaveAttribute('data-stale', 'false');
    await expect(banner).toContainText('passed its latest automated run');
    await expect(banner).toContainText(`${AUTOMATION_REPORT.total} tests passed`);
  });

  test('an old run is called out as stale rather than shown as current', async ({ page, loginPage, dashboard }) => {
    // Two runs a week apart, the newest of them months old: the cadence is
    // weekly, so this is far past twice it.
    const week = 7 * 24 * 60 * 60 * 1000;
    const newest = Date.now() - 120 * 24 * 60 * 60 * 1000;
    await withReports({
      'spec-old-1': { ...seedRun(newest - week) },
      'spec-old-2': { ...seedRun(newest) },
    }, async () => {
      await openAutomation(loginPage, dashboard);

      const banner = page.getByTestId('automation-banner');
      await expect(banner).toHaveAttribute('data-stale', 'true');
      await expect(banner).toContainText('days old');
      // And it says so instead of claiming the site is fine right now.
      await expect(banner).toContainText('snapshot of that run');
    });
  });

  test('a failing run is reported as failing', async ({ page, loginPage, dashboard }) => {
    await withReports({
      'spec-fail': {
        timestamp: Date.now(),
        status: 'FAIL',
        totalTests: AUTOMATION_REPORT.total,
        passedTests: AUTOMATION_REPORT.total - 3,
        failedTests: 3,
        successRate: Math.round(((AUTOMATION_REPORT.total - 3) / AUTOMATION_REPORT.total) * 100),
        results: AUTOMATION_REPORT.results,
      },
    }, async () => {
      await openAutomation(loginPage, dashboard);
      const banner = page.getByTestId('automation-banner');
      await expect(banner).toHaveAttribute('data-stale', 'false');
      await expect(banner).toContainText(/failing|failed/);
    });
  });

  test('the empty state renders when there is genuinely nothing to report', async ({ page, loginPage, dashboard }) => {
    await withReports({}, async () => {
      // Block the file initializeTestData fetches, so nothing can stand in for
      // the missing runs. See the DEFECT test below for what happens when it is
      // served — which is the normal case in the deployed app.
      await page.route('**/latest-test-result.json*', (route) => route.fulfill({ status: 404, body: '' }));
      await page.addInitScript(() => {
        try { window.localStorage.clear(); } catch { /* private mode */ }
      });
      await openAutomation(loginPage, dashboard);

      await expect(page.getByTestId('automation-empty')).toBeVisible();
      await expect(page.getByTestId('automation-banner')).toHaveCount(0);
    });
  });

  test('DEFECT: with no runs recorded, the tab presents a result shipped in the repo', async ({ page, loginPage, dashboard }) => {
    // AttendanceApp calls initializeTestData() on every load, which fetches
    // public/latest-test-result.json and writes it into localStorage. When
    // Firestore holds no reports, getLatestTestReport and getTestReportHistory
    // both fall back to that value — so the dashboard shows a fixed, checked-in
    // run (PARTIAL, 68%, 16 tests, 5 failing, timestamped in the past) as if it
    // were the latest result.
    //
    // The NoRuns card exists precisely to avoid this: its own copy says it is
    // there "rather than showing green placeholders". It is unreachable in the
    // deployed app, and the verdict this dashboard exists to give can be a
    // fiction — the one thing an automation report must never be.
    //
    // Fix: drop the localStorage fallback for reports (Firestore is the source
    // of truth and an empty collection is a real answer), or stop shipping
    // public/latest-test-result.json and remove initializeTestData. Then this
    // test should expect the empty state, and the one above becomes redundant.
    const shipped = JSON.parse(readFileSync('public/latest-test-result.json', 'utf8'));

    await withReports({}, async () => {
      await openAutomation(loginPage, dashboard);

      await expect(page.getByTestId('automation-empty'),
        'if this is now visible, the defect is fixed — rewrite this test').toHaveCount(0);
      await expect(page.getByTestId('automation-banner')).toBeVisible();

      // The figures below the banner come straight out of the checked-in file.
      for (const [key, result] of Object.entries(shipped.results)) {
        await expect(
          page.getByTestId(`automation-category-${key}`).getByTestId('automation-category-tests'),
          `the ${key} row is not showing the shipped file's count`,
        ).toHaveAttribute('data-tests', String(result.tests));
      }
      // And they are not the seeded run's, which is what a reader would assume
      // they were looking at.
      expect(shipped.totalTests, 'the shipped file now matches the fixture; pick different numbers')
        .not.toBe(AUTOMATION_REPORT.total);
    });
  });

  // Writing to automation_reports from a signed-in client is refused by
  // firestore.rules, and that is asserted where it belongs — in
  // tests/rules/automationReports.rules.test.js, which can hold a real
  // authenticated handle for every role. A browser spec cannot reach the app's
  // Firestore instance to try it, and should not be re-testing rules anyway.

  test('a manager sees Automation with no ICF view', async ({ loginPage, dashboard }) => {
    await openAutomation(loginPage, dashboard, 'manager@test.local');
    await expect(dashboard.automationSubtab('icf')).toHaveCount(0);
  });

  test('a role without Automation cannot reach it', async ({ loginPage, dashboard }) => {
    await loginPage.signIn('counter@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();
    await expect(dashboard.tab('automation')).toHaveCount(0);
  });
});

function seedRun(timestamp) {
  return {
    timestamp,
    status: 'PASS',
    totalTests: AUTOMATION_REPORT.total,
    passedTests: AUTOMATION_REPORT.total,
    failedTests: 0,
    successRate: 100,
    results: AUTOMATION_REPORT.results,
  };
}

test.describe('ICF school list', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  // The list is a single config document the check-in form reads, so every
  // test here restores it.
  async function withSchools(fn) {
    const original = await db.getDoc('config/icfSchools');
    try {
      await fn();
    } finally {
      const { id, ...data } = original;
      await db.setDoc('config/icfSchools', data);
    }
  }

  async function openSchools(loginPage, dashboard, who = 'admin@test.local') {
    await loginPage.signIn(who, SEED_PASSWORD);
    await dashboard.waitForLoad();
    await dashboard.openTab('icf');
    await dashboard.subtab('icf-schools').click();
  }

  test('adds a school and stores it for the check-in form to read', async ({ page, loginPage, dashboard }) => {
    await withSchools(async () => {
      await openSchools(loginPage, dashboard);
      await expect(page.getByTestId(`school-name-${ICF_SCHOOLS[0]}`)).toBeVisible();

      await page.getByTestId('school-name').fill('Reed College');
      await page.getByTestId('school-add').click();

      await expect(page.getByTestId('school-status')).toContainText('Reed College');
      await expect.poll(async () => (await db.getDoc('config/icfSchools')).schools)
        .toContain('Reed College');
      // The existing list is kept, not replaced.
      const stored = (await db.getDoc('config/icfSchools')).schools;
      for (const school of ICF_SCHOOLS) expect(stored).toContain(school);
    });
  });

  test('refuses a school already on the list', async ({ page, loginPage, dashboard }) => {
    await withSchools(async () => {
      await openSchools(loginPage, dashboard);
      const before = (await db.getDoc('config/icfSchools')).schools;

      await page.getByTestId('school-name').fill(ICF_SCHOOLS[0]);
      await page.getByTestId('school-add').click();

      await expect(page.getByTestId('school-error')).toContainText('already on the list');
      expect((await db.getDoc('config/icfSchools')).schools).toEqual(before);
    });
  });

  test('caps a school name at 100 characters', async ({ page, loginPage, dashboard }) => {
    await withSchools(async () => {
      await openSchools(loginPage, dashboard);
      await page.getByTestId('school-name').fill('C'.repeat(150));
      expect(await page.getByTestId('school-name').inputValue()).toHaveLength(100);
    });
  });

  test('removes a school after confirming', async ({ page, loginPage, dashboard }) => {
    await withSchools(async () => {
      const doomed = ICF_SCHOOLS[3];
      await openSchools(loginPage, dashboard);

      await page.getByTestId(`school-remove-${doomed}`).click();
      await page.getByTestId(`school-remove-confirm-${doomed}`).click();

      await expect.poll(async () => (await db.getDoc('config/icfSchools')).schools)
        .not.toContain(doomed);
      // Only that one.
      const stored = (await db.getDoc('config/icfSchools')).schools;
      expect(stored).toHaveLength(ICF_SCHOOLS.length - 1);
    });
  });

  test('will not let the last school be removed', async ({ page, loginPage, dashboard }) => {
    await withSchools(async () => {
      await db.setDoc('config/icfSchools', { schools: ['Only College'], updatedAt: Date.now() });
      await openSchools(loginPage, dashboard);

      // The control is disabled rather than absent, so the reason can be shown.
      const remove = page.getByTestId('school-remove-Only College');
      await expect(remove).toBeDisabled();
      await expect(remove).toHaveAttribute('title', /at least one school/);
      expect((await db.getDoc('config/icfSchools')).schools).toEqual(['Only College']);
    });
  });

  test('an ICF staff member can manage the list; a manager cannot see it', async ({ page, loginPage, dashboard }) => {
    await withSchools(async () => {
      await openSchools(loginPage, dashboard, 'icf@test.local');
      await expect(page.getByTestId('school-add')).toBeVisible();

      await dashboard.signOut.click();
      await expect(page.getByTestId('login-email')).toBeVisible();

      await loginPage.signIn('manager@test.local', SEED_PASSWORD);
      await dashboard.waitForLoad();
      await expect(dashboard.tab('icf')).toHaveCount(0);
    });
  });
});
