// Reports — the numbers.
//
// The seeded attendance has known weekly totals (RECORD_PLAN in
// e2e/support/fixture-data.js), so these assert the figures the app computes
// rather than that a table rendered. Both sides read the same fixture, so
// changing the seed moves the expectations with it.
import { test, expect, fx } from '../support/test.js';
import * as db from '../support/db.js';
import {
  SEED_PASSWORD, MEMBERS, RECORD_PLAN, TOTAL_SEEDED_RECORDS,
  HEADCOUNTS, reportWeek, lastSundayWeekStart, sundayOf, recordId,
} from '../support/fixture-data.js';
// The app's own exclusion list, not a copy: a Sunday added to it must move this
// spec's expectations with it, the way the fixture already does.
import { isExcludedWeek } from '../../src/attendance/weeks.js';

async function openReports(loginPage, dashboard, who = 'admin@test.local') {
  await loginPage.signIn(who, SEED_PASSWORD);
  await dashboard.waitForLoad();
  await dashboard.openTab('reports');
}

test.describe('reports', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  test.afterAll(async () => { await db.clearTestData(); });

  test('the weekly detail shows the exact number checked in for each seeded week', async ({ page, loginPage, dashboard }) => {
    await openReports(loginPage, dashboard);

    for (const { weeksBack, attendees } of RECORD_PLAN) {
      const week = reportWeek(weeksBack);
      const row = page.getByTestId(`weekly-row-${week}`);
      await expect(row, `no weekly row for ${week}`).toBeVisible();
      await expect(row.getByTestId('weekly-checked-in'),
        `wrong check-in count for the week of ${week}`).toHaveText(String(attendees.length));
    }
  });

  test('the seeded weeks sum to the number of records that were seeded', async ({ page, loginPage, dashboard }) => {
    await openReports(loginPage, dashboard);
    // Wait for a known figure to appear, not merely for the row. The table
    // renders its full set of Sundays with zeros the moment the tab opens and
    // fills the counts in when the records subscription delivers, so a visible
    // row is not yet a loaded one — reading too early sums a column of zeros.
    await expect(page.getByTestId(`weekly-row-${reportWeek(0)}`).getByTestId('weekly-checked-in'))
      .toHaveText(String(RECORD_PLAN.find((w) => w.weeksBack === 0).attendees.length));

    let total = 0;
    for (const { weeksBack } of RECORD_PLAN) {
      const cell = page.getByTestId(`weekly-row-${reportWeek(weeksBack)}`).getByTestId('weekly-checked-in');
      total += Number(await cell.innerText());
    }
    expect(total, 'the weekly rows do not add up to the seeded attendance').toBe(TOTAL_SEEDED_RECORDS);
    // And that is what is actually stored, not just what is displayed.
    expect((await db.all('records')).length).toBe(TOTAL_SEEDED_RECORDS);
  });

  test('a week with no attendance shows zero rather than being left out', async ({ page, loginPage, dashboard }) => {
    // RECORD_PLAN seeds weeks 0-3. Week 4 has nobody, and must still appear —
    // a Sunday that vanishes from the table reads as a Sunday that did not
    // happen, which is a different fact from nobody signing in.
    const empty = reportWeek(4);
    await openReports(loginPage, dashboard);

    const row = page.getByTestId(`weekly-row-${empty}`);
    await expect(row, 'a Sunday with no check-ins was dropped from the table').toBeVisible();
    await expect(row.getByTestId('weekly-checked-in')).toHaveText('0');
  });

  test('the current week resolves to the most recent past Sunday', async ({ page, loginPage, dashboard }) => {
    // getAllSundayWeekStarts must not offer a Sunday that has not happened yet.
    await openReports(loginPage, dashboard);

    // The most recent past Sunday must be listed...
    const latest = lastSundayWeekStart();
    await expect(page.getByTestId(`weekly-row-${latest}`),
      'the most recent past Sunday is missing from the report').toBeVisible();
    expect(sundayOf(latest).getTime(), 'lastSundayWeekStart returned a future Sunday')
      .toBeLessThanOrEqual(Date.now());

    // ...and the Sunday after it, which has not happened, must not be.
    const next = reportWeek(-1);
    if (sundayOf(next) > new Date()) {
      await expect(page.getByTestId(`weekly-row-${next}`),
        'a Sunday that has not happened yet was listed in the report').toHaveCount(0);
    }
  });

  test('the head count column shows the recorded total, and a dash where none was taken', async ({ page, loginPage, dashboard }) => {
    await openReports(loginPage, dashboard);

    for (const { weeksBack, count } of HEADCOUNTS) {
      const row = page.getByTestId(`weekly-row-${reportWeek(weeksBack)}`);
      await expect(row.getByTestId('weekly-total-present')).toHaveText(String(count));
    }

    // Week 2 is seeded with attendance but no head count.
    const noCount = page.getByTestId(`weekly-row-${reportWeek(2)}`).getByTestId('weekly-total-present');
    await expect(noCount, 'a week with no head count should show a dash, not a zero').toHaveText('—');
  });

  test('the monthly rollup adds up the Sundays it counts, and says so when it drops one', async ({ page, loginPage, dashboard }) => {
    await openReports(loginPage, dashboard);
    // As above: wait for a real figure, not just for the table to exist.
    await expect(page.getByTestId(`weekly-row-${reportWeek(0)}`).getByTestId('weekly-checked-in'))
      .toHaveText(String(RECORD_PLAN.find((w) => w.weeksBack === 0).attendees.length));

    // An excluded Sunday (EXCLUDED_WEEKS — the annual retreat) is deliberately
    // left out of the monthly figures while still appearing in the weekly
    // detail, so the two columns are only equal once it is taken off the
    // weekly side. Asserting a bare monthly === weekly, as this used to, made
    // the suite red the moment that exclusion shipped.
    const excludedWeeks = RECORD_PLAN
      .map((w) => reportWeek(w.weeksBack))
      .filter((w) => isExcludedWeek(w));

    let monthlyTotal = 0;
    const rows = page.locator('[data-testid^="monthly-row-"]');
    const count = await rows.count();
    expect(count, 'the monthly summary is empty').toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      monthlyTotal += Number(await rows.nth(i).getByTestId('monthly-checkins').innerText());
    }

    let weeklyTotal = 0;
    let excludedTotal = 0;
    const weeklyRows = page.locator('[data-testid^="weekly-row-"]');
    for (let i = 0; i < await weeklyRows.count(); i++) {
      const row = weeklyRows.nth(i);
      const checkedIn = Number(await row.getByTestId('weekly-checked-in').innerText());
      weeklyTotal += checkedIn;
      const week = (await row.getAttribute('data-testid')).replace('weekly-row-', '');
      if (isExcludedWeek(week)) excludedTotal += checkedIn;
    }

    expect(monthlyTotal, 'the monthly rollup does not match the weekly detail it counts')
      .toBe(weeklyTotal - excludedTotal);

    // With no excluded Sunday in range the two are simply equal, and the
    // subtraction above would hold for the wrong reason. Pin the exclusion
    // itself whenever the fixture window does contain one.
    if (excludedWeeks.length > 0) {
      expect(excludedTotal, 'an excluded Sunday with no check-ins proves nothing here')
        .toBeGreaterThan(0);
      expect(monthlyTotal, 'the excluded Sunday was counted in the monthly rollup')
        .toBeLessThan(weeklyTotal);
      // And the row says it dropped one, rather than quietly reporting a
      // smaller number than the weeks above it.
      const month = page.locator('[data-testid^="monthly-row-"]', { hasText: 'not counted' });
      await expect(month, 'no monthly row admits to excluding a Sunday').toHaveCount(1);
    }
  });

  test('a member counted twice in one week is still one check-in', async ({ page, loginPage, dashboard }) => {
    // weeklyStats counts distinct emails. Two records for one person in one
    // week — which the reassign card can produce — must not inflate the total.
    const week = reportWeek(1);
    const member = MEMBERS[0];
    const before = RECORD_PLAN.find((w) => w.weeksBack === 1).attendees.length;

    await db.setDoc(`records/${recordId('spec-double', member.email)}`, {
      sessionId: 'spec-double', weekStart: week, ...member, timestamp: sundayOf(week).getTime(),
    });
    try {
      await openReports(loginPage, dashboard);
      await expect(page.getByTestId(`weekly-row-${week}`).getByTestId('weekly-checked-in'),
        'a duplicate record inflated the weekly count').toHaveText(String(before));
    } finally {
      await db.deleteDoc(`records/${recordId('spec-double', member.email)}`);
    }
  });

  test('a role with Reports but nothing else still sees the numbers', async ({ page, loginPage, dashboard }) => {
    await openReports(loginPage, dashboard, 'snacks@test.local');

    const week = reportWeek(0);
    await expect(page.getByTestId(`weekly-row-${week}`).getByTestId('weekly-checked-in'))
      .toHaveText(String(RECORD_PLAN.find((w) => w.weeksBack === 0).attendees.length));
  });

  test('an unauthenticated visitor cannot reach Reports at all', async ({ page, loginPage, dashboard }) => {
    await page.goto('/#/reports');
    await expect(loginPage.email).toBeVisible();
    await expect(dashboard.tab('reports')).toHaveCount(0);
    await expect(page.locator('[data-testid^="weekly-row-"]')).toHaveCount(0);
  });
});
