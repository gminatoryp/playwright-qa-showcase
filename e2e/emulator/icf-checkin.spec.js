// ICF check-in from the link the QR encodes — the path attendees actually take.
//
// Scanning the on-screen QR with a phone's camera app opens #/checkin-icf with
// the week's token in the URL. That is the scan: the page must go straight to
// the form (or, for a remembered attendee, straight to "You’re Checked In")
// without asking for the code to be scanned a second time in-app. It used to,
// and every ICF attendee had to scan twice.
//
// No fake camera is needed, so this runs in the plain `emulator` project. The
// camera-driven fallback (page opened with no token) stays in
// icf-checkin.camera.spec.js.
import { test, expect, fx } from '../support/test.js';
import * as db from '../support/db.js';
import { icfToken, sundayToken, icfCheckinUrl } from '../support/tokens.js';
import { ICF_SCHOOLS } from '../support/fixture-data.js';
import { pinToSundayMorning, thisSaturdayAt } from '../support/clock.js';

const createdEmails = [];
const uniqueAttendee = (over = {}) => {
  const attendee = {
    firstName: 'Quinn',
    lastName: 'Linkscan',
    email: `quinn.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`,
    phone: '(555) 010-4040',
    school: ICF_SCHOOLS[0],
    isMember: false,
    ...over,
  };
  createdEmails.push(attendee.email);
  return attendee;
};

const icfDocId = (sessionId, email) =>
  `${sessionId}__${email.replace(/@/g, '_at_').replace(/\./g, '_dot_')}`;

test.describe('ICF check-in from the QR link (single scan)', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  test.beforeEach(async ({ page }) => { await pinToSundayMorning(page, 10); });

  test.afterAll(async () => {
    await db.clearTestData();
    await db.deletePhotos(createdEmails);
  });

  test('opens the form immediately, with no in-app scanner', async ({ icfCheckinPage }) => {
    await icfCheckinPage.open(icfCheckinUrl(icfToken()));

    await expect(icfCheckinPage.form).toBeVisible();
    await expect(icfCheckinPage.scanStage).toHaveCount(0);
    await expect(icfCheckinPage.scanner).toHaveCount(0);
  });

  test('a first-time attendee fills the form once and is recorded', async ({ icfCheckinPage }) => {
    const token = icfToken();
    const attendee = uniqueAttendee({ isMember: true });

    await icfCheckinPage.open(icfCheckinUrl(token));
    await icfCheckinPage.checkIn(attendee);

    await expect(icfCheckinPage.success).toBeVisible();
    await expect(icfCheckinPage.successMessage).toContainText(`Welcome, ${attendee.firstName}`);

    const stored = await db.getDoc(`icf_records/${icfDocId(token.sessionId, attendee.email)}`);
    expect(stored, 'no icf_record was written').not.toBeNull();
    expect(stored).toMatchObject({
      sessionId: token.sessionId,
      weekStart: token.weekStart,
      firstName: attendee.firstName,
      email: attendee.email,
      school: attendee.school,
      isMember: true,
      manualEntry: false,
    });
    // Never crosses into Sunday attendance.
    expect(await db.recordCountForSession(token.sessionId)).toBe(0);
  });

  test('a returning attendee is checked in by opening the link alone', async ({ icfCheckinPage }) => {
    const attendee = uniqueAttendee();

    await icfCheckinPage.open(icfCheckinUrl(icfToken()));
    await icfCheckinPage.checkIn(attendee);
    await expect(icfCheckinPage.success).toBeVisible();

    // Next week's code: one scan with the phone camera and they're done.
    const next = icfToken();
    await icfCheckinPage.open(icfCheckinUrl(next));
    await expect(icfCheckinPage.success).toBeVisible({ timeout: 20_000 });
    await expect(icfCheckinPage.scanner).toHaveCount(0);

    const stored = await db.getDoc(`icf_records/${icfDocId(next.sessionId, attendee.email)}`);
    expect(stored, 'the automatic check-in wrote no record').not.toBeNull();
  });

  test('re-opening the same link does not create a duplicate', async ({ icfCheckinPage }) => {
    const token = icfToken();
    const attendee = uniqueAttendee();

    await icfCheckinPage.open(icfCheckinUrl(token));
    await icfCheckinPage.checkIn(attendee);
    await expect(icfCheckinPage.success).toBeVisible();

    // The remembered attendee is checked straight in again, and the page
    // recognises the existing record instead of writing a second one.
    await icfCheckinPage.open(icfCheckinUrl(token));
    await expect(icfCheckinPage.successMessage).toContainText('already checked in this week', { timeout: 20_000 });

    expect(await db.where('icf_records', 'sessionId', token.sessionId)).toHaveLength(1);
  });

  test('"Check In Another Person" goes back to a blank form, not a scanner', async ({ icfCheckinPage }) => {
    const token = icfToken();
    const owner = uniqueAttendee({ firstName: 'Owner' });
    const guest = uniqueAttendee({ firstName: 'Guest', school: ICF_SCHOOLS[1] });

    await icfCheckinPage.open(icfCheckinUrl(token));
    await icfCheckinPage.checkIn(owner);
    await expect(icfCheckinPage.success).toBeVisible();

    await icfCheckinPage.checkInAnother.click();
    await expect(icfCheckinPage.form).toBeVisible();
    await expect(icfCheckinPage.scanner).toHaveCount(0);
    await expect(icfCheckinPage.firstName).toHaveValue('');

    await icfCheckinPage.fill(guest);
    await icfCheckinPage.submit.click();
    await expect(icfCheckinPage.success).toBeVisible();
    expect(await db.where('icf_records', 'sessionId', token.sessionId)).toHaveLength(2);
  });

  test('outside check-in hours the form says so and nothing is written', async ({ page, icfCheckinPage }) => {
    await page.clock.setFixedTime(thisSaturdayAt(12));
    const token = icfToken();

    await icfCheckinPage.open(icfCheckinUrl(token));
    await expect(icfCheckinPage.form).toBeVisible();
    await expect(icfCheckinPage.error).toContainText('only available on Sundays');
    expect(await db.where('icf_records', 'sessionId', token.sessionId)).toHaveLength(0);
  });

  test('the Sunday code on the ICF page is named as the wrong code', async ({ icfCheckinPage }) => {
    await icfCheckinPage.open(icfCheckinUrl(sundayToken()));

    await expect(icfCheckinPage.invalidToken).toHaveText('Wrong QR Code');
    await expect(icfCheckinPage.form).toHaveCount(0);
  });
});
