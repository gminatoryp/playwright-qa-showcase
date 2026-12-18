// The admin maintenance cards.
//
// Every one of these writes to the attendance record, several irreversibly, and
// none had a test. What matters for each is the same three things: it touches
// exactly the records it is meant to, running it twice does not compound, and
// it leaves an activity-log entry saying what it did.
//
// Each test builds its own records under its own session id and clears up
// afterwards, so the seeded weekly totals the reports specs assert stay intact.
import { test, expect, fx } from '../support/test.js';
import * as db from '../support/db.js';
import {
  SEED_PASSWORD, MEMBERS, RECORD_PLAN, reportWeek,
  weekStartOf, weekStartBack, sundayOf, recordId,
} from '../support/fixture-data.js';

/** Local millis for a given weekday inside the week beginning `weekStart`. */
function dayOfWeek(weekStart, offsetDays, hour = 12) {
  const [y, m, d] = weekStart.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + offsetDays);
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
}

async function openTools(loginPage, dashboard, page, subTab = 'tools') {
  await loginPage.signIn('admin@test.local', SEED_PASSWORD);
  await dashboard.waitForLoad();

  // Open Reports first and wait for a figure that can only have come from the
  // server. The cards below read with getDocs, and the SDK's persistent cache
  // will answer an early one from an empty cache rather than wait for the
  // connection — so a card clicked on a cold page reports finding no records
  // and does nothing. (Same root cause as the two DEFECT tests in
  // checkin-failures.spec.js.) Waiting on a real number proves the channel is
  // up before anything is asked to act on the data.
  await dashboard.openTab('reports');
  await expect(page.getByTestId(`weekly-row-${reportWeek(0)}`).getByTestId('weekly-checked-in'))
    .toHaveText(String(RECORD_PLAN.find((w) => w.weeksBack === 0).attendees.length));

  await dashboard.openTab('settings');
  await page.getByTestId(`settings-subtab-${subTab}`).click();
}

test.describe('maintenance cards', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  test.afterEach(async () => { await db.clearTestData(); });

  test('Delete Test Data removes non-Sunday records and keeps Sunday ones', async ({ page, loginPage, dashboard }) => {
    const week = weekStartOf();
    const sundayRec = recordId('spec-cleanup', MEMBERS[0].email);
    const wednesdayRec = recordId('spec-cleanup', MEMBERS[1].email);
    await db.setDoc(`records/${sundayRec}`, {
      sessionId: 'spec-cleanup', weekStart: week, ...MEMBERS[0],
      timestamp: dayOfWeek(week, 6), // Sunday
    });
    await db.setDoc(`records/${wednesdayRec}`, {
      sessionId: 'spec-cleanup', weekStart: week, ...MEMBERS[1],
      timestamp: dayOfWeek(week, 2), // Wednesday
    });

    await openTools(loginPage, dashboard, page, 'data');
    await page.getByTestId('cleanup-start').click();
    await page.getByTestId('cleanup-confirm').click();

    await expect(page.getByTestId('card-status')).toContainText('Deleted');

    // Exactly the midweek one, and nothing else.
    expect(await db.getDoc(`records/${wednesdayRec}`), 'the midweek record survived').toBeNull();
    expect(await db.getDoc(`records/${sundayRec}`), 'a real Sunday check-in was deleted').not.toBeNull();

    // logActivity is fire-and-forget in the card, so the status text lands
    // before the log write commits — poll rather than read once.
    await expect.poll(async () => (await db.logEntries('records_cleaned')).length,
      { message: 'the deletion was not logged' }).toBeGreaterThan(0);
  });

  test('Delete Test Data run twice deletes nothing the second time', async ({ page, loginPage, dashboard }) => {
    const week = weekStartOf();
    await db.setDoc(`records/${recordId('spec-cleanup2', MEMBERS[0].email)}`, {
      sessionId: 'spec-cleanup2', weekStart: week, ...MEMBERS[0], timestamp: dayOfWeek(week, 2),
    });

    await openTools(loginPage, dashboard, page, 'data');
    await page.getByTestId('cleanup-start').click();
    await page.getByTestId('cleanup-confirm').click();
    await expect(page.getByTestId('card-status')).toContainText('Deleted 1 test record');

    await page.getByTestId('cleanup-start').click();
    await page.getByTestId('cleanup-confirm').click();
    await expect(page.getByTestId('card-status')).toContainText('nothing to delete');
  });

  test('Delete Test Data is not offered to a manager', async ({ page, loginPage, dashboard }) => {
    // The Data Management sub-tab is admin-only, so the card cannot be reached.
    await loginPage.signIn('manager@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();
    await expect(dashboard.tab('settings'), 'manager should have no Settings tab').toHaveCount(0);
    await expect(page.getByTestId('card-cleanup-test-data')).toHaveCount(0);
  });

  test('Fix Manual Check-in Visibility moves a midweek record onto a Sunday', async ({ page, loginPage, dashboard }) => {
    const token = await db.getDoc('tokens/current');
    const id = recordId(token.sessionId, MEMBERS[0].email);
    await db.setDoc(`records/${id}`, {
      sessionId: token.sessionId, weekStart: token.weekStart, ...MEMBERS[0],
      timestamp: dayOfWeek(token.weekStart, 2), // Wednesday
      manualEntry: true,
    });

    await openTools(loginPage, dashboard, page);
    await page.getByTestId('card-fix-timestamps').getByTestId('fix-timestamps-run').click();
    await expect(page.getByTestId('card-fix-timestamps').getByTestId('card-status')).toContainText('Fixed 1 record');

    const fixed = await db.getDoc(`records/${id}`);
    expect(new Date(fixed.timestamp).getDay(), 'the record is still not on a Sunday').toBe(0);

    // And on the Sunday of its OWN week — the one weekStart names. Every other
    // write path in the dashboard uses weekStart + 6 for this.
    const expected = sundayOf(token.weekStart);
    const actual = new Date(fixed.timestamp);
    expect(
      `${actual.getFullYear()}-${actual.getMonth()}-${actual.getDate()}`,
      'the fixed timestamp landed on the wrong Sunday',
    ).toBe(`${expected.getFullYear()}-${expected.getMonth()}-${expected.getDate()}`);

    await expect.poll(async () => (await db.logEntries('fix_manual_timestamps')).length,
      { message: 'the timestamp fix was not logged' }).toBeGreaterThan(0);
  });

  test('Fix Manual Check-in Visibility leaves an already-Sunday record alone', async ({ page, loginPage, dashboard }) => {
    const token = await db.getDoc('tokens/current');
    const id = recordId(token.sessionId, MEMBERS[1].email);
    const onSunday = dayOfWeek(token.weekStart, 6, 9);
    await db.setDoc(`records/${id}`, {
      sessionId: token.sessionId, weekStart: token.weekStart, ...MEMBERS[1],
      timestamp: onSunday, manualEntry: true,
    });

    await openTools(loginPage, dashboard, page);
    await page.getByTestId('card-fix-timestamps').getByTestId('fix-timestamps-run').click();
    await expect(page.getByTestId('card-fix-timestamps').getByTestId('card-status'))
      .toContainText('No records needed fixing');

    expect((await db.getDoc(`records/${id}`)).timestamp,
      'a record already on a Sunday was rewritten').toBe(onSunday);
  });

  test('Fix Manual Check-in Visibility run twice does not move a record again', async ({ page, loginPage, dashboard }) => {
    const token = await db.getDoc('tokens/current');
    const id = recordId(token.sessionId, MEMBERS[2].email);
    await db.setDoc(`records/${id}`, {
      sessionId: token.sessionId, weekStart: token.weekStart, ...MEMBERS[2],
      timestamp: dayOfWeek(token.weekStart, 3), manualEntry: true,
    });

    await openTools(loginPage, dashboard, page);
    const card = page.getByTestId('card-fix-timestamps');
    await card.getByTestId('fix-timestamps-run').click();
    await expect(card.getByTestId('card-status')).toContainText('Fixed 1 record');
    const afterFirst = (await db.getDoc(`records/${id}`)).timestamp;

    await card.getByTestId('fix-timestamps-run').click();
    await expect(card.getByTestId('card-status')).toContainText('No records needed fixing');
    expect((await db.getDoc(`records/${id}`)).timestamp,
      'a second run moved the record again').toBe(afterFirst);
  });

  test('Reassign to Latest Sunday copies this session onto the previous week', async ({ page, loginPage, dashboard }) => {
    const token = await db.getDoc('tokens/current');
    const previous = weekStartBack(1);
    await db.setDoc(`records/${recordId(token.sessionId, MEMBERS[0].email)}`, {
      sessionId: token.sessionId, weekStart: token.weekStart, ...MEMBERS[0],
      timestamp: Date.now(),
    });

    await openTools(loginPage, dashboard, page);
    await page.getByTestId('card-reassign-week').getByTestId('reassign-run').click();
    await expect(page.getByTestId('card-reassign-week').getByTestId('card-status'))
      .toContainText('record(s) moved');

    // A copy under a synthetic session for the previous week, on that week's Sunday.
    const moved = await db.getDoc(`records/manual_${previous}__${MEMBERS[0].email.replace(/@/g, '_at_').replace(/\./g, '_dot_')}`);
    expect(moved, 'nothing was written for the previous week').not.toBeNull();
    expect(moved.weekStart).toBe(previous);
    expect(moved.manualEntry).toBe(true);
    expect(new Date(moved.timestamp).getDay(), 'the moved record is not on a Sunday').toBe(0);

    await expect.poll(async () => (await db.logEntries('reassign_week')).length,
      { message: 'the reassignment was not logged' }).toBeGreaterThan(0);
  });

  test('Retry Location-Blocked Check-ins checks in only blocked members not already present', async ({ page, loginPage, dashboard }) => {
    const token = await db.getDoc('tokens/current');
    const blocked = MEMBERS[0];
    const alreadyIn = MEMBERS[1];
    const stranger = 'nobody.blocked@example.com';
    const now = Date.now();

    // Three log entries this week: a member who was blocked, a member who was
    // blocked but has since checked in, and someone not on the roster at all.
    for (const [email, note] of [[blocked.email, 'blocked'], [alreadyIn.email, 'blocked'], [stranger, 'blocked']]) {
      await db.db.collection('activityLog').add({
        action: 'checkin_error',
        details: 'Location access was blocked by your browser.',
        performedBy: email,
        timestamp: now,
        note,
      });
    }
    await db.setDoc(`records/${recordId(token.sessionId, alreadyIn.email)}`, {
      sessionId: token.sessionId, weekStart: token.weekStart, ...alreadyIn, timestamp: now,
    });

    await openTools(loginPage, dashboard, page);
    const card = page.getByTestId('card-backfill-location');
    await card.getByTestId('backfill-preview').click();
    await expect(card).toContainText(`${blocked.firstName} ${blocked.lastName}`);
    await card.getByRole('button', { name: /Check In \d+ Member/ }).click();
    await card.getByTestId('backfill-confirm').click();
    await expect(card.getByTestId('card-status')).toContainText('checked in');

    // Exactly the one member who was blocked and not yet present.
    expect(await db.recordFor(token.sessionId, blocked.email),
      'the blocked member was not backfilled').not.toBeNull();
    expect(await db.recordFor(token.sessionId, stranger),
      'someone who is not a member was checked in').toBeNull();
    expect(await db.recordCountForSession(token.sessionId),
      'more records were created than the one member who needed one').toBe(2);

    await expect.poll(async () => (await db.logEntries('backfill_location_errors')).length,
      { message: 'the backfill was not logged' }).toBeGreaterThan(0);
  });

  test('Retry Location-Blocked Check-ins run twice adds nobody the second time', async ({ page, loginPage, dashboard }) => {
    const token = await db.getDoc('tokens/current');
    const blocked = MEMBERS[3];
    await db.db.collection('activityLog').add({
      action: 'checkin_error',
      details: 'Location access was blocked by your browser.',
      performedBy: blocked.email,
      timestamp: Date.now(),
    });

    await openTools(loginPage, dashboard, page);
    const card = page.getByTestId('card-backfill-location');
    await card.getByTestId('backfill-preview').click();
    await card.getByRole('button', { name: /Check In \d+ Member/ }).click();
    await card.getByTestId('backfill-confirm').click();
    await expect(card.getByTestId('card-status')).toContainText('checked in');
    const after = await db.recordCountForSession(token.sessionId);

    // The member is now checked in, so a second pass must find nothing to do.
    await card.getByTestId('backfill-preview').click();
    await expect(card).toContainText('Found');
    await expect(card.getByRole('button', { name: /Check In \d+ Member/ })).toHaveCount(0);
    expect(await db.recordCountForSession(token.sessionId),
      'a second backfill created duplicate records').toBe(after);
  });

  test('Error Message Member Check-in backfills a connection error, not a location one', async ({ page, loginPage, dashboard }) => {
    const token = await db.getDoc('tokens/current');
    const dropped = MEMBERS[0];
    const blocked = MEMBERS[1];
    const now = Date.now();

    await db.db.collection('activityLog').add({
      action: 'checkin_error',
      details: 'Something went wrong. Please check your connection and try again.',
      performedBy: dropped.email,
      timestamp: now,
    });
    // A location error must be left for the other card — the two must not
    // both claim the same person.
    await db.db.collection('activityLog').add({
      action: 'checkin_error',
      details: 'Location access was blocked by your browser.',
      performedBy: blocked.email,
      timestamp: now,
    });

    await openTools(loginPage, dashboard, page);
    const card = page.getByTestId('card-backfill-connection');
    await card.getByTestId('backfill-preview').click();
    await expect(card).toContainText(`${dropped.firstName} ${dropped.lastName}`);
    await expect(card, 'the connection card claimed a location-blocked member')
      .not.toContainText(`${blocked.firstName} ${blocked.lastName}`);

    await card.getByRole('button', { name: /Check In \d+ Member/ }).click();
    await card.getByTestId('backfill-confirm').click();
    await expect(card.getByTestId('card-status')).toContainText('checked in');

    expect(await db.recordFor(token.sessionId, dropped.email)).not.toBeNull();
    expect(await db.recordFor(token.sessionId, blocked.email),
      'the connection backfill checked in a location-blocked member').toBeNull();
  });
});
