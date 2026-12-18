// What happens when the write does not go through.
//
// The check-in page is deliberately generous here: a member on a weak signal
// is shown the success screen rather than a red error, and the attempt is left
// in the activity log for an admin to back-fill. That design means the screen
// cannot be trusted as evidence, so every test below also asks the database.
import { test, expect, fx } from '../support/test.js';
import * as db from '../support/db.js';
import { sundayToken, checkinUrl } from '../support/tokens.js';
import { MEMBERS, recordId } from '../support/fixture-data.js';

const MEMBER = MEMBERS[0];

test.describe('check-in failure handling', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  // Leave the database as the seeder left it, so the next spec measures its own
  // fixture rather than everything this one checked in.
  test.afterAll(async () => { await db.clearTestData(); });

  test('a record that already exists is accepted, not overwritten', async ({ checkinPage }) => {
    // firestore.rules forbids updating a record, so the app's setDoc onto an
    // existing document comes back permission-denied. CheckinPage reads that
    // as "they already checked in" and shows success — the alternative is
    // telling someone who is standing in the room that they were refused.
    const token = sundayToken();
    const id = recordId(token.sessionId, MEMBER.email);
    const original = {
      sessionId: token.sessionId,
      weekStart: token.weekStart,
      firstName: MEMBER.firstName,
      lastName: MEMBER.lastName,
      email: MEMBER.email,
      timestamp: 1,
    };
    await db.setDoc(`records/${id}`, original);

    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn(MEMBER);
    await expect(checkinPage.success).toBeVisible();

    expect(await db.recordCountForSession(token.sessionId)).toBe(1);
    // The seeded timestamp survives: the client is not allowed to rewrite it,
    // so the first check-in of the morning stays the recorded one.
    const stored = await db.recordFor(token.sessionId, MEMBER.email);
    expect(stored.timestamp).toBe(1);
  });

  test('a double-tapped submit still produces one record', async ({ checkinPage }) => {
    const token = sundayToken();
    await checkinPage.open(checkinUrl(token));
    await checkinPage.waitForForm();
    await checkinPage.fill(MEMBER);

    // Two clicks in the same task, so React has no chance to disable the button
    // between them — which is what a real double-tap looks like.
    await checkinPage.submit.evaluate((el) => { el.click(); el.click(); });
    await expect(checkinPage.success).toBeVisible();

    expect(await db.recordCountForSession(token.sessionId)).toBe(1);
  });

  // ── DEFECT ────────────────────────────────────────────────
  // These two pin behaviour that is wrong. They are written against what the
  // app does today so the suite stays honest and green; the day the defect is
  // fixed they fail, and the comment says what to change them to.
  //
  // CheckinPage's lookup has an explicit branch for "membership could not be
  // VERIFIED", distinct from "not found", precisely so a member on a bad
  // connection is not accused of not being a member. It cannot fire. firebase.js
  // configures the SDK with persistentLocalCache, so with no network getDocs
  // does not reject — it resolves from cache, and the cache holds no members
  // because this page never reads the roster except at submit. An empty result
  // is indistinguishable from "not on the roster".
  //
  // Fix: have findMember/findMemberByName detect a cache-only answer
  // (snap.metadata.fromCache with an empty result) or read from the server, and
  // route that through the same settleAsPending path as a thrown error. Then
  // these two tests should expect the success screen and a checkin_error entry
  // whose details match isConnectionError.
  test('DEFECT: an offline member is told they are not on the roster', async ({ context, checkinPage }) => {
    const token = sundayToken();
    await checkinPage.open(checkinUrl(token));
    await checkinPage.waitForForm();
    await checkinPage.fill(MEMBER);

    await context.setOffline(true);
    try {
      await checkinPage.submit.click();

      // What it should say: nothing, and quietly queue the check-in.
      // What it says: you are not a member.
      await expect(checkinPage.error).toContainText('find you on our member list');
      await expect(checkinPage.success).toHaveCount(0);
    } finally {
      await context.setOffline(false);
    }

    expect(await db.recordCountForSession(token.sessionId)).toBe(0);
  });

  test('DEFECT: an offline check-in is logged in a form the back-fill cannot recover', async ({ context, checkinPage }) => {
    // The consequence of the above. AdminDashboard's "Retry Connection-Error
    // Check-ins" card matches on CONNECTION_ERROR_PHRASES — "something went
    // wrong. please check your connection" or "connection timed out". A refused
    // offline member is logged as "Not found in member list", which matches
    // neither, so the attempt cannot be recovered from the dashboard either.
    const token = sundayToken();
    const solo = { firstName: MEMBERS[3].firstName, lastName: MEMBERS[3].lastName, email: MEMBERS[3].email };

    await checkinPage.open(checkinUrl(token));
    await checkinPage.waitForForm();
    await checkinPage.fill(solo);

    await context.setOffline(true);
    try {
      await checkinPage.submit.click();
      await expect(checkinPage.error).toContainText('find you on our member list');
    } finally {
      await context.setOffline(false);
    }

    // The log entry queued while offline flushes once the network is back.
    await expect.poll(async () => {
      const logs = await db.logEntries('checkin_error');
      return logs.find((l) => (l.details ?? '').includes(solo.email))?.details ?? null;
    }, { message: 'no checkin_error entry was logged for the offline attempt', timeout: 30_000 })
      .toContain('Not found in member list');

    const logs = await db.logEntries('checkin_error');
    const entry = logs.find((l) => (l.details ?? '').includes(solo.email));
    const CONNECTION_ERROR_PHRASES = ['something went wrong. please check your connection', 'connection timed out'];
    expect(
      CONNECTION_ERROR_PHRASES.some((phrase) => entry.details.toLowerCase().includes(phrase)),
      'if this is now true, the defect is fixed — rewrite both DEFECT tests',
    ).toBe(false);
  });
});
