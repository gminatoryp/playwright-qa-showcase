// ICF check-in, end to end through a real camera scan.
//
// A valid token in the URL opens the form directly (scanning with the phone's
// camera app is the scan); the in-app scanner is only the fallback for a page
// opened with no token. These run under the emulator-camera
// project, where Chromium's fake video device is playing a Y4M of the app's own
// display-page QR (built by scripts/make-qr-video.mjs). That is also why the
// scanner defect was invisible until now — nothing had ever pointed a camera
// at this page.
//
// Isolation note: the record is written against the token in the URL, not the
// one that was scanned, so each test mints its own token and gets its own
// document ids while the camera keeps showing the seeded QR.
import { test, expect, fx } from '../support/test.js';
import * as db from '../support/db.js';
import { icfToken, icfCheckinUrl } from '../support/tokens.js';
import { ICF_SCHOOLS } from '../support/fixture-data.js';
import { pinToSundayMorning, thisSaturdayAt, thisSundayAt } from '../support/clock.js';

// Every attendee this file invents is recorded, so afterAll can remove the
// photos they left behind. icf_photos is keyed by email alone and carries no
// marker of who wrote it, so a blanket sweep would take the seeded fixture (and
// the older photo specs' own) with it.
const createdEmails = [];

const uniqueAttendee = (over = {}) => {
  const attendee = {
    firstName: 'Casey',
    lastName: 'Scanner',
    email: `casey.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`,
    phone: '(555) 010-2030',
    school: ICF_SCHOOLS[0],
    isMember: false,
    ...over,
  };
  createdEmails.push(attendee.email);
  return attendee;
};

const icfDocId = (sessionId, email) =>
  `${sessionId}__${email.replace(/@/g, '_at_').replace(/\./g, '_dot_')}`;

test.describe('ICF check-in via camera', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  // ICF check-in only opens Sunday 8 AM–5 PM (checkinWindow.js); without this
  // every test here would fail six days a week.
  test.beforeEach(async ({ page }) => { await pinToSundayMorning(page, 10); });

  // Leave the database as the seeder left it, so the next spec measures its own
  // fixture rather than everything this one checked in.
  test.afterAll(async () => {
    await db.clearTestData();
    await db.deletePhotos(createdEmails);
  });

  test('a scanned QR opens the form and records the attendee', async ({ icfCheckinPage }) => {
    const token = icfToken();
    const attendee = uniqueAttendee({ isMember: true });

    await icfCheckinPage.open(icfCheckinUrl(token));
    // The URL token is the scan: no second in-app scan before the form.
    await expect(icfCheckinPage.form).toBeVisible();
    await expect(icfCheckinPage.scanStage).toHaveCount(0);
    await icfCheckinPage.checkIn(attendee);

    await expect(icfCheckinPage.success).toBeVisible();
    await expect(icfCheckinPage.successMessage).toContainText(attendee.firstName);

    const stored = await db.getDoc(`icf_records/${icfDocId(token.sessionId, attendee.email)}`);
    expect(stored, 'no icf_record was written').not.toBeNull();
    expect(stored.firstName).toBe(attendee.firstName);
    expect(stored.email).toBe(attendee.email);
    expect(stored.school).toBe(attendee.school);
    expect(stored.phone).toBe(attendee.phone);
    expect(stored.isMember).toBe(true);
    expect(stored.weekStart).toBe(token.weekStart);
    expect(stored.manualEntry).toBe(false);
  });

  test('records a non-member with isMember false', async ({ icfCheckinPage }) => {
    const token = icfToken();
    const attendee = uniqueAttendee({ isMember: false });

    await icfCheckinPage.open(icfCheckinUrl(token));
    await icfCheckinPage.checkIn(attendee);
    await expect(icfCheckinPage.success).toBeVisible();

    const stored = await db.getDoc(`icf_records/${icfDocId(token.sessionId, attendee.email)}`);
    expect(stored.isMember).toBe(false);
  });

  test('writes only to icf_records, never to the Sunday records collection', async ({ icfCheckinPage }) => {
    const token = icfToken();
    const attendee = uniqueAttendee();

    await icfCheckinPage.open(icfCheckinUrl(token));
    await icfCheckinPage.checkIn(attendee);
    await expect(icfCheckinPage.success).toBeVisible();

    // The two programs look alike and have crossed before. An ICF check-in must
    // never land in Sunday attendance.
    expect(await db.recordCountForSession(token.sessionId)).toBe(0);
    expect(await db.where('records', 'email', attendee.email)).toHaveLength(0);
  });

  test('a second check-in on the same session is recognised, not duplicated', async ({ icfCheckinPage }) => {
    const token = icfToken();
    const attendee = uniqueAttendee();

    await icfCheckinPage.open(icfCheckinUrl(token));
    await icfCheckinPage.checkIn(attendee);
    await expect(icfCheckinPage.success).toBeVisible();

    // "Check In Another Person" returns to a blank form; entering the same
    // details is the double-check-in an attendee would do.
    await icfCheckinPage.checkInAnother.click();
    await icfCheckinPage.checkIn(attendee);

    await expect(icfCheckinPage.successMessage).toContainText("already checked in this week");
    expect(await db.where('icf_records', 'sessionId', token.sessionId)).toHaveLength(1);
  });

  test('refuses a submit with the school left unchosen', async ({ icfCheckinPage }) => {
    const token = icfToken();
    const attendee = uniqueAttendee();

    await icfCheckinPage.open(icfCheckinUrl(token));
    await icfCheckinPage.waitForForm();
    await icfCheckinPage.fill({ ...attendee, school: undefined });
    await icfCheckinPage.submit.click();

    await expect(icfCheckinPage.error).toHaveText('Please fill in all fields.');
    expect(await db.where('icf_records', 'sessionId', token.sessionId)).toHaveLength(0);
  });

  test('refuses an email with no @ in it', async ({ icfCheckinPage }) => {
    // The field is type=email, so the browser's own validation stops this
    // before handleSubmit runs. The app's "Please enter a valid email address."
    // message is therefore unreachable from this form — what matters, and what
    // is asserted, is that the submit does not go through and nothing is
    // written.
    const token = icfToken();

    await icfCheckinPage.open(icfCheckinUrl(token));
    await icfCheckinPage.waitForForm();
    await icfCheckinPage.fill({ ...uniqueAttendee(), email: 'nope' });
    await icfCheckinPage.submit.click();

    await expect(icfCheckinPage.form).toBeVisible();
    await expect(icfCheckinPage.success).toHaveCount(0);
    expect(await db.where('icf_records', 'sessionId', token.sessionId)).toHaveLength(0);
  });

  test('stores a school typed into the Other field', async ({ icfCheckinPage }) => {
    const token = icfToken();
    const attendee = uniqueAttendee({ school: 'Reed College' });

    await icfCheckinPage.open(icfCheckinUrl(token));
    await icfCheckinPage.checkIn(attendee);
    await expect(icfCheckinPage.success).toBeVisible();

    const stored = await db.getDoc(`icf_records/${icfDocId(token.sessionId, attendee.email)}`);
    expect(stored.school).toBe('Reed College');
  });

  test('offers the schools configured in Firestore, not only the built-in list', async ({ icfCheckinPage }) => {
    // getICFSchools falls back to DEFAULT_ICF_SCHOOLS whenever the config
    // document reads as missing, and on a cold browser the SDK's persistent
    // cache can answer "missing" before the server connection is up — so the
    // first paint of this page really can show the built-in list instead of
    // the configured one. (Same root cause as the two DEFECT tests in
    // checkin-failures.spec.js: a cache miss is not told apart from an absent
    // document.) The app gets there once the connection lands, so this reloads
    // until it does rather than asserting a single paint.
    await expect.poll(async () => {
      await icfCheckinPage.open(icfCheckinUrl(icfToken()));
      await icfCheckinPage.waitForForm();
      // The form now opens from the URL at once, before the list read lands —
      // under the old two-scan flow the scan itself hid that wait. Give the
      // read a moment on each load before calling it the built-in list.
      await icfCheckinPage.school.locator('option', { hasText: ICF_SCHOOLS[2] })
        .waitFor({ state: 'attached', timeout: 8_000 }).catch(() => {});
      return icfCheckinPage.school.locator('option').allTextContents();
    }, {
      message: 'the check-in form never offered the schools configured in Firestore',
      timeout: 60_000,
    }).toEqual(expect.arrayContaining([...ICF_SCHOOLS, 'Other']));
  });

  test('remembers an attendee and checks them in on their next scan', async ({ icfCheckinPage }) => {
    const first = icfToken();
    const attendee = uniqueAttendee();

    await icfCheckinPage.open(icfCheckinUrl(first));
    await icfCheckinPage.checkIn(attendee);
    await expect(icfCheckinPage.success).toBeVisible();

    // A new week's QR: the scan alone should be enough.
    const second = icfToken();
    await icfCheckinPage.open(icfCheckinUrl(second));
    await expect(icfCheckinPage.success).toBeVisible({ timeout: 30_000 });

    const stored = await db.getDoc(`icf_records/${icfDocId(second.sessionId, attendee.email)}`);
    expect(stored, 'the automatic check-in wrote no record').not.toBeNull();
    expect(stored.school).toBe(attendee.school);
  });

  test('remembers an attendee before the write lands, not after it', async ({ context, icfCheckinPage }) => {
    // The member page saves the identity before its write for this reason; the
    // ICF page used to save it afterwards, so a check-in that never completed
    // in a weak-signal hall cost the attendee their pre-fill — and on iOS the
    // Set-Cookie layer that survives Safari's 7-day purge was never written at
    // all. Offline, the duplicate-check read neither resolves nor throws, so
    // the submit simply hangs: the fields stay disabled and no success screen
    // arrives. That is the window this asserts in. Under the old ordering
    // nothing was stored in it.
    //
    // The identity is what is checked, not the cookie: the emulator host serves
    // no Netlify functions, so layer 2 cannot run here — it is live on Netlify.
    const token = icfToken();
    const attendee = uniqueAttendee();

    await icfCheckinPage.open(icfCheckinUrl(token));
    await icfCheckinPage.waitForForm();
    await icfCheckinPage.fill(attendee);

    await context.setOffline(true);
    try {
      await icfCheckinPage.submit.click();
      // The submit is in flight and cannot have finished — the form is locked.
      await expect(icfCheckinPage.firstName).toBeDisabled();

      await expect.poll(
        () => icfCheckinPage.page.evaluate(
          () => JSON.parse(localStorage.getItem('icf_checkin_info') ?? 'null')?.email ?? null
        ),
        { message: 'the attendee was not remembered while the write was still pending' }
      ).toBe(attendee.email);

      const remembered = await icfCheckinPage.page.evaluate(
        () => JSON.parse(localStorage.getItem('icf_checkin_info'))
      );
      expect(remembered.school, 'the school has to come back too, or they retype it')
        .toBe(attendee.school);
      await expect(icfCheckinPage.success).toHaveCount(0);
    } finally {
      await context.setOffline(false);
    }
  });

  test('"Check In Another Person" does not overwrite the remembered attendee', async ({ icfCheckinPage }) => {
    // The phone's owner lends it to a friend. The friend's details must not
    // become what the phone remembers.
    const token = icfToken();
    const owner = uniqueAttendee({ firstName: 'Owner', school: ICF_SCHOOLS[0] });
    const guest = uniqueAttendee({ firstName: 'Guest', school: ICF_SCHOOLS[1] });

    await icfCheckinPage.open(icfCheckinUrl(token));
    await icfCheckinPage.checkIn(owner);
    await expect(icfCheckinPage.success).toBeVisible();

    await icfCheckinPage.checkInAnother.click();
    await icfCheckinPage.waitForForm();
    // The form is blank for the guest, not pre-filled with the owner.
    expect(await icfCheckinPage.firstName.inputValue()).toBe('');
    await icfCheckinPage.fill(guest);
    await icfCheckinPage.submit.click();
    await expect(icfCheckinPage.success).toBeVisible();

    // Both are recorded...
    expect(await db.where('icf_records', 'sessionId', token.sessionId)).toHaveLength(2);

    // ...and a fresh scan still recognises the owner, not the guest.
    const next = icfToken();
    await icfCheckinPage.open(icfCheckinUrl(next));
    await expect(icfCheckinPage.success).toBeVisible({ timeout: 30_000 });
    const stored = await db.getDoc(`icf_records/${icfDocId(next.sessionId, owner.email)}`);
    expect(stored, 'the phone forgot its owner after a guest used it').not.toBeNull();
  });

  test('stores an attached photo against the attendee', async ({ icfCheckinPage }) => {
    const token = icfToken();
    const attendee = uniqueAttendee();

    await icfCheckinPage.open(icfCheckinUrl(token));
    await icfCheckinPage.waitForForm();
    await icfCheckinPage.photoFile.setInputFiles({
      name: 'face.png', mimeType: 'image/png', buffer: PNG_FIXTURE,
    });
    await icfCheckinPage.fill(attendee);
    await icfCheckinPage.submit.click();
    await expect(icfCheckinPage.success).toBeVisible();

    const photo = await db.getDoc(`icf_photos/${attendee.email.toLowerCase()}`);
    expect(photo, 'the photo was not stored').not.toBeNull();
    expect(photo.photo.startsWith('data:image/jpeg;base64,'), 'the photo was not re-encoded as JPEG').toBe(true);
    // ICF_PHOTO_MAX_CHARS is 150000; the compression passes exist to stay under it.
    expect(photo.photo.length).toBeLessThanOrEqual(150000);
  });

  test('says why a non-image file cannot be used as a photo', async ({ icfCheckinPage }) => {
    await icfCheckinPage.open(icfCheckinUrl(icfToken()));
    await icfCheckinPage.waitForForm();

    await icfCheckinPage.photoFile.setInputFiles({
      name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a picture'),
    });

    await expect(icfCheckinPage.photoError).toContainText('not an image');
  });

  test('a rejected photo does not block the check-in', async ({ icfCheckinPage }) => {
    // The photo is explicitly a nice-to-have: nobody loses their attendance
    // because their camera roll handed over something odd.
    const token = icfToken();
    const attendee = uniqueAttendee();

    await icfCheckinPage.open(icfCheckinUrl(token));
    await icfCheckinPage.waitForForm();
    await icfCheckinPage.photoFile.setInputFiles({
      name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a picture'),
    });
    await expect(icfCheckinPage.photoError).toBeVisible();

    await icfCheckinPage.fill(attendee);
    await icfCheckinPage.submit.click();
    await expect(icfCheckinPage.success).toBeVisible();

    expect(await db.getDoc(`icf_records/${icfDocId(token.sessionId, attendee.email)}`)).not.toBeNull();
    expect(await db.getDoc(`icf_photos/${attendee.email.toLowerCase()}`)).toBeNull();
  });
});

test.describe('ICF check-in window', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  for (const [label, when] of [
    ['Saturday noon', () => thisSaturdayAt(12)],
    ['Sunday 5:59 AM', () => thisSundayAt(5, 59)],
    ['Sunday 3:00 PM', () => thisSundayAt(15)],
  ]) {
    test(`refuses a scan at ${label}`, async ({ page, icfCheckinPage }) => {
      await page.clock.setFixedTime(when());
      await icfCheckinPage.open(icfCheckinUrl(icfToken()));
      await expect(page.getByText('only available on Sundays between 6:00 AM and 3:00 PM')).toBeVisible({ timeout: 20000 });
    });
  }
});

test.describe('ICF token', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  test('an expired ICF token never reaches the scanner', async ({ icfCheckinPage }) => {
    await icfCheckinPage.open(fx.urls.icfExpired);

    await expect(icfCheckinPage.invalidToken).toBeVisible();
    await expect(icfCheckinPage.scanner).toHaveCount(0);
  });

  test('both tokens run to the end of their own Sunday', async () => {
    // ICF met on Saturday until September 2026 and its token died a day before
    // the Sunday one. It now meets Sunday, so the two share a deadline — and
    // this is the assertion that would have caught the old rule rejecting every
    // scan at the gathering it was minted for.
    //
    // Asserted as each token against its own weekStart rather than the two
    // against each other: the dashboard's weekend rotation can rewrite either
    // document mid-run, so which week each is filed under is not stable here.
    const sunday = await db.getDoc('tokens/current');
    const icf = await db.getDoc('tokens/icf_current');

    /** Local end-of-day millis for `weekStart` + `offsetDays`. */
    const endOfDay = (weekStart, offsetDays) => {
      const [y, m, d] = weekStart.split('-').map(Number);
      const end = new Date(y, m - 1, d);
      end.setDate(end.getDate() + offsetDays);
      end.setHours(23, 59, 59, 999);
      return end.getTime();
    };

    expect(icf.expires, 'ICF expires end of its own Sunday (weekStart + 6)')
      .toBe(endOfDay(icf.weekStart, 6));
    expect(sunday.expires, 'Sunday expires end of its own Sunday (weekStart + 6)')
      .toBe(endOfDay(sunday.weekStart, 6));

    expect(new Date(icf.expires).getDay(), 'the ICF token should expire on a Sunday').toBe(0);
    expect(new Date(sunday.expires).getDay(), 'the Sunday token should expire on a Sunday').toBe(0);

    // They remain two separate codes for two separate gatherings.
    expect(icf.sessionId, 'the two programs must not share a code').not.toBe(sunday.sessionId);
  });
});

// 8x8 red PNG — small, valid, and decodable by the browser's Image().
const PNG_FIXTURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAHElEQVQoz2P8z8Dwn4GKgIm'
  + 'BymDUwFEDRw0cNRAAJ8oCAWQnJhIAAAAASUVORK5CYII=',
  'base64',
);
