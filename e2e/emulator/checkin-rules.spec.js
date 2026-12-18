// The two gates in front of a check-in: the Sunday-only window and the
// geofence. Both live in config/geofence, both are read once on page load, and
// both have their own message when they refuse.
//
// The clock is frozen for the window tests, so "Sunday 5:59 AM is refused" is
// a fact about the app rather than a fact about the day the suite happened to
// run. The geofence tests drive the browser's own geolocation, so the distance
// in the message is the app's arithmetic on real coordinates.
import { test, expect, fx } from '../support/test.js';
import * as db from '../support/db.js';
import { sundayToken, checkinUrl } from '../support/tokens.js';
import {
  MEMBERS, CHURCH, GEO_RADIUS_MILES, GEO_INSIDE, GEO_OUTSIDE, GEO_NEAR,
} from '../support/fixture-data.js';
import { thisSundayAt, thisSaturdayAt } from '../support/clock.js';

const MEMBER = MEMBERS[0];

test.describe('Sunday-only window', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  // Leave the database as the seeder left it, so the next spec measures its own
  // fixture rather than everything this one checked in.
  test.afterAll(async () => { await db.clearTestData(); });

  // The window is 6:00 AM up to (not including) 3:00 PM — checkinWindow.js's
  // isWithinSundayWindow: getHours() >= 6 && getHours() < 15. Both edges are
  // pinned on the minute either side, because an off-by-one hour here is the
  // difference between a member signing in and being told to come back.
  const CASES = [
    { when: () => thisSundayAt(5, 59),  allowed: false, label: 'Sunday at 5:59 AM' },
    { when: () => thisSundayAt(6, 0),   allowed: true,  label: 'Sunday at 6:00 AM' },
    { when: () => thisSundayAt(11, 59), allowed: true,  label: 'Sunday at 11:59 AM' },
    { when: () => thisSundayAt(12, 0),  allowed: true,  label: 'Sunday at 12:00 noon' },
    { when: () => thisSundayAt(14, 59), allowed: true,  label: 'Sunday at 2:59 PM' },
    { when: () => thisSundayAt(15, 0),  allowed: false, label: 'Sunday at 3:00 PM' },
    { when: () => thisSaturdayAt(12),   allowed: false, label: 'Saturday at noon' },
  ];

  for (const { when, allowed, label } of CASES) {
    test(`${allowed ? 'allows' : 'refuses'} a check-in on ${label}`, async ({ page, checkinPage }) => {
      await db.setGeofence({ sundayOnly: true });
      try {
        await page.clock.setFixedTime(when());
        const token = sundayToken();
        await checkinPage.open(checkinUrl(token));
        await checkinPage.checkIn(MEMBER);

        if (allowed) {
          await expect(checkinPage.success).toBeVisible();
          expect(await db.recordFor(token.sessionId, MEMBER.email)).not.toBeNull();
        } else {
          await expect(checkinPage.error).toContainText('only available on Sundays between 6:00 AM and 3:00 PM');
          expect(await db.recordCountForSession(token.sessionId)).toBe(0);
        }
      } finally {
        await db.resetGeofence();
      }
    });
  }

  test('allows any day when sundayOnly is off', async ({ page, checkinPage }) => {
    await db.setGeofence({ sundayOnly: false });
    try {
      await page.clock.setFixedTime(thisSaturdayAt(12));
      const token = sundayToken();
      await checkinPage.open(checkinUrl(token));
      await checkinPage.checkIn(MEMBER);

      await expect(checkinPage.success).toBeVisible();
      expect(await db.recordFor(token.sessionId, MEMBER.email)).not.toBeNull();
    } finally {
      await db.resetGeofence();
    }
  });

  test('defaults to restricted when sundayOnly is absent from the config', async ({ page, checkinPage }) => {
    // CheckinPage reads `geo.sundayOnly ?? true` — an admin who has never
    // touched the setting gets the safe behaviour, not the open one.
    await db.setDoc('config/geofence', { enabled: false, lat: null, lon: null, radiusMiles: null });
    try {
      await page.clock.setFixedTime(thisSaturdayAt(12));
      const token = sundayToken();
      await checkinPage.open(checkinUrl(token));
      await checkinPage.checkIn(MEMBER);

      await expect(checkinPage.error).toContainText('only available on Sundays');
      expect(await db.recordCountForSession(token.sessionId)).toBe(0);
    } finally {
      await db.resetGeofence();
    }
  });
});

test.describe('geofence', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  test.use({ permissions: ['camera', 'geolocation'] });

  test('allows a check-in from inside the radius', async ({ context, checkinPage }) => {
    await db.setGeofence({ enabled: true, ...CHURCH, radiusMiles: GEO_RADIUS_MILES });
    try {
      await context.setGeolocation({ latitude: GEO_INSIDE.lat, longitude: GEO_INSIDE.lon });
      const token = sundayToken();
      await checkinPage.open(checkinUrl(token));
      await checkinPage.checkIn(MEMBER);

      await expect(checkinPage.success).toBeVisible();
      expect(await db.recordFor(token.sessionId, MEMBER.email)).not.toBeNull();
    } finally {
      await db.resetGeofence();
    }
  });

  test('refuses a check-in from outside the radius and logs it', async ({ context, checkinPage }) => {
    await db.setGeofence({ enabled: true, ...CHURCH, radiusMiles: GEO_RADIUS_MILES });
    try {
      await context.setGeolocation({ latitude: GEO_OUTSIDE.lat, longitude: GEO_OUTSIDE.lon });
      const token = sundayToken();
      await checkinPage.open(checkinUrl(token));
      await checkinPage.checkIn(MEMBER);

      await expect(checkinPage.error).toContainText('outside the church');
      // The distance is stated in miles once it reaches one.
      await expect(checkinPage.error).toContainText(/\d+\.\d miles away/);
      expect(await db.recordCountForSession(token.sessionId)).toBe(0);

      // A blocked attempt has to leave a trace, or an admin cannot tell a
      // geofence that is too tight from a Sunday nobody came.
      await expect.poll(async () => (await db.logEntries('checkin_blocked')).length,
        { message: 'no checkin_blocked entry was logged' }).toBeGreaterThan(0);
    } finally {
      await db.resetGeofence();
    }
  });

  test('states a sub-mile distance in feet, not miles', async ({ context, checkinPage }) => {
    // A radius small enough that GEO_NEAR (~350 ft away) falls outside it.
    await db.setGeofence({ enabled: true, ...CHURCH, radiusMiles: 0.01 });
    try {
      await context.setGeolocation({ latitude: GEO_NEAR.lat, longitude: GEO_NEAR.lon });
      const token = sundayToken();
      await checkinPage.open(checkinUrl(token));
      await checkinPage.checkIn(MEMBER);

      await expect(checkinPage.error).toContainText(/\d+ ft away/);
      await expect(checkinPage.error).not.toContainText('miles');
      expect(await db.recordCountForSession(token.sessionId)).toBe(0);
    } finally {
      await db.resetGeofence();
    }
  });

  test('skips the distance check when radiusMiles is null', async ({ context, checkinPage }) => {
    // `geo.radiusMiles != null` guards the comparison, so an enabled geofence
    // with no radius set must not lock everyone out.
    await db.setGeofence({ enabled: true, ...CHURCH, radiusMiles: null });
    try {
      await context.setGeolocation({ latitude: GEO_OUTSIDE.lat, longitude: GEO_OUTSIDE.lon });
      const token = sundayToken();
      await checkinPage.open(checkinUrl(token));
      await checkinPage.checkIn(MEMBER);

      await expect(checkinPage.success).toBeVisible();
      expect(await db.recordFor(token.sessionId, MEMBER.email)).not.toBeNull();
    } finally {
      await db.resetGeofence();
    }
  });

  test('is inactive when enabled but the church location is unset', async ({ context, checkinPage }) => {
    // geoActive is `enabled && lat && lon` — with no coordinates the whole
    // block is skipped, so an admin who ticked the box without setting a
    // location does not silently block the service.
    await db.setGeofence({ enabled: true, lat: null, lon: null, radiusMiles: GEO_RADIUS_MILES });
    try {
      await context.setGeolocation({ latitude: GEO_OUTSIDE.lat, longitude: GEO_OUTSIDE.lon });
      const token = sundayToken();
      await checkinPage.open(checkinUrl(token));
      await checkinPage.checkIn(MEMBER);

      await expect(checkinPage.success).toBeVisible();
    } finally {
      await db.resetGeofence();
    }
  });

  // Each geolocation failure has its own message, and telling them apart is the
  // difference between "turn your location on" and "try again". Revoking the
  // permission in the browser makes the request hang rather than reject, so the
  // API is stubbed to fail with the exact code under test.
  const GEO_ERRORS = [
    { code: 1, name: 'permission denied', expect: 'Location access was blocked' },
    { code: 2, name: 'position unavailable', expect: 'find your location' },
    { code: 3, name: 'timeout', expect: 'took too long' },
  ];

  for (const geoError of GEO_ERRORS) {
    test(`explains a ${geoError.name} and writes no record`, async ({ page, checkinPage }) => {
      await db.setGeofence({ enabled: true, ...CHURCH, radiusMiles: GEO_RADIUS_MILES });
      try {
        await page.addInitScript((code) => {
          navigator.geolocation.getCurrentPosition = (_ok, fail) => fail({ code, message: '' });
        }, geoError.code);

        const token = sundayToken();
        await checkinPage.open(checkinUrl(token));
        await checkinPage.checkIn(MEMBER);

        await expect(checkinPage.error).toContainText(geoError.expect);
        expect(await db.recordCountForSession(token.sessionId)).toBe(0);
      } finally {
        await db.resetGeofence();
      }
    });
  }

  test('explains a browser with no geolocation support at all', async ({ page, checkinPage }) => {
    await db.setGeofence({ enabled: true, ...CHURCH, radiusMiles: GEO_RADIUS_MILES });
    try {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true });
      });

      const token = sundayToken();
      await checkinPage.open(checkinUrl(token));
      await checkinPage.checkIn(MEMBER);

      await expect(checkinPage.error).toContainText('does not support location services');
      expect(await db.recordCountForSession(token.sessionId)).toBe(0);
    } finally {
      await db.resetGeofence();
    }
  });

  test('is not consulted at all while the geofence is disabled', async ({ context, checkinPage }) => {
    await db.setGeofence({ enabled: false, ...CHURCH, radiusMiles: GEO_RADIUS_MILES });
    try {
      // Far outside, and the permission revoked: neither can matter.
      await context.clearPermissions();
      await context.setGeolocation({ latitude: GEO_OUTSIDE.lat, longitude: GEO_OUTSIDE.lon });
      const token = sundayToken();
      await checkinPage.open(checkinUrl(token));
      await checkinPage.checkIn(MEMBER);

      await expect(checkinPage.success).toBeVisible();
    } finally {
      await db.resetGeofence();
    }
  });
});
