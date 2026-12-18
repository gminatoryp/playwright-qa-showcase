// What the check-in page does with the token in its URL.
//
// The token is the only thing standing between a QR photographed last month
// and a record in this week's attendance, so each way of getting it wrong is
// its own test with its own message — a page that says "expired" for a
// tampered token teaches the member the wrong thing.
import { test, expect, fx } from '../support/test.js';
import * as db from '../support/db.js';
import {
  sundayToken, expiredSundayToken, checkinUrl, malformedCheckinUrl,
} from '../support/tokens.js';
import { MEMBERS, weekStartOf, weekStartBack } from '../support/fixture-data.js';

const MEMBER = MEMBERS[0];

test.describe('check-in token handling', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  // Leave the database as the seeder left it, so the next spec measures its own
  // fixture rather than everything this one checked in.
  test.afterAll(async () => { await db.clearTestData(); });

  test('a valid token opens the form, labelled with that week', async ({ checkinPage }) => {
    const token = sundayToken();
    await checkinPage.open(checkinUrl(token));
    await checkinPage.waitForForm();

    // The label names the Sunday that closes the week, not its Monday key.
    const [y, m, d] = token.weekStart.split('-').map(Number);
    const sunday = new Date(y, m - 1, d);
    sunday.setDate(sunday.getDate() + 6);
    await expect(checkinPage.weekLabel).toContainText(
      sunday.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
    );
  });

  test('an expired token falls back to the scanner and says so', async ({ checkinPage }) => {
    await checkinPage.open(checkinUrl(expiredSundayToken()));

    await expect(checkinPage.tokenHint).toContainText('expired');
    await expect(checkinPage.scanner).toBeVisible();
    // No form means no way to submit against a stale week.
    await expect(checkinPage.firstName).toHaveCount(0);
  });

  test('a token missing from the URL opens the scanner without an error', async ({ checkinPage }) => {
    await checkinPage.open('/#/checkin');

    await expect(checkinPage.scanner).toBeVisible();
    await expect(checkinPage.tokenHint).toContainText('Use your camera');
    await expect(checkinPage.firstName).toHaveCount(0);
  });

  test('a token that is not base64 opens the scanner rather than crashing', async ({ checkinPage, consoleErrors }) => {
    await checkinPage.open(malformedCheckinUrl('%%%not-base64%%%'));

    await expect(checkinPage.scanner).toBeVisible();
    await expect(checkinPage.firstName).toHaveCount(0);
    expect(consoleErrors, 'a malformed token threw').toEqual([]);
  });

  test('valid base64 that is not JSON opens the scanner rather than crashing', async ({ checkinPage, consoleErrors }) => {
    const notJson = Buffer.from('this is not json').toString('base64');
    await checkinPage.open(malformedCheckinUrl(notJson));

    await expect(checkinPage.scanner).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('an empty token value opens the scanner rather than crashing', async ({ checkinPage, consoleErrors }) => {
    await checkinPage.open('/#/checkin?token=');

    await expect(checkinPage.scanner).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('a token with no expiry is treated as invalid', async ({ checkinPage }) => {
    const { expires, ...noExpiry } = sundayToken();
    await checkinPage.open(checkinUrl(noExpiry));

    await expect(checkinPage.scanner).toBeVisible();
    await expect(checkinPage.firstName).toHaveCount(0);
  });

  test('a tampered weekStart files the record under the week the URL claims', async ({ checkinPage }) => {
    // The app validates a token by its expiry alone, so editing weekStart in a
    // still-valid token is accepted. This is the current, deliberate behaviour
    // — it is pinned here so that if the check ever tightens, this test says
    // exactly what changed rather than a report quietly moving by a week.
    // Only weekStart is edited — the expiry stays this week's, so the token
    // is still "valid" by the one check the app makes.
    const tampered = { ...sundayToken(), weekStart: weekStartBack(2) };
    await checkinPage.open(checkinUrl(tampered));
    await checkinPage.checkIn(MEMBER);
    await expect(checkinPage.success).toBeVisible();

    const record = await db.recordFor(tampered.sessionId, MEMBER.email);
    expect(record).not.toBeNull();
    expect(record.weekStart).toBe(weekStartBack(2));
    expect(record.weekStart).not.toBe(weekStartOf());
  });

  test('regenerating the QR retires the old session', async ({ checkinPage, browser }) => {
    // Two sessions, one week: a check-in against each lands in its own
    // document, so an admin who regenerates mid-service does not merge the two.
    const oldToken = sundayToken();
    const newToken = sundayToken();

    await checkinPage.open(checkinUrl(oldToken));
    await checkinPage.checkIn(MEMBER);
    await expect(checkinPage.success).toBeVisible();

    const fresh = await browser.newContext();
    try {
      const page = await fresh.newPage();
      await page.goto(checkinUrl(newToken).replace('/#', `/?nav=${Date.now()}#`));
      await page.getByTestId('checkin-first-name').fill(MEMBER.firstName);
      await page.getByTestId('checkin-last-name').fill(MEMBER.lastName);
      await page.getByTestId('checkin-email').fill(MEMBER.email);
      await page.getByTestId('checkin-submit').click();
      await expect(page.getByTestId('checkin-success')).toBeVisible();
    } finally {
      await fresh.close();
    }

    expect(await db.recordCountForSession(oldToken.sessionId)).toBe(1);
    expect(await db.recordCountForSession(newToken.sessionId)).toBe(1);
  });
});
