/**
 * The app's week key and the scheduled rotator's week key must be the same
 * string, in every zone a browser might be in.
 *
 * `scripts/rotate-token.mjs` writes `tokens/current`; the browser regenerates a
 * token from `src/attendance/tokenUtils.js` when it thinks the stored one is
 * stale. If the two derive different `weekStart` values, the QR on the TV and
 * the QR the phone validates against belong to different weeks, and nobody can
 * check in. So the rotator is the reference implementation here and the app is
 * the thing under test.
 */
import { describe, it, expect, afterAll, vi } from 'vitest';
import {
  getWeekStart as appGetWeekStart,
  generateICFToken as appGenerateICFToken,
  generateToken as appGenerateToken,
} from '../../src/attendance/tokenUtils.js';
import {
  getWeekStart as scriptGetWeekStart,
  generateICFToken as scriptGenerateICFToken,
} from '../../scripts/rotate-token.mjs';
import { dateKey, getAllSundayWeekStarts } from '../../src/attendance/weeks.js';

const ORIGINAL_TZ = process.env.TZ;
afterAll(() => { process.env.TZ = ORIGINAL_TZ; });

// The three zones that matter: the church's own (negative offset, observes DST),
// the one every serverless runtime defaults to, and a positive offset — where
// building a local midnight and then calling toISOString() rolls back a day.
const ZONES = ['America/New_York', 'UTC', 'Asia/Kolkata'];

// Every hour of a day is worth trying, not just noon: the bug only shows up in
// the slice of the local day that falls on the other side of the UTC boundary.
const HOURS = [0, 1, 5, 9, 12, 17, 23];

const WEEKS = [
  { label: 'an ordinary week', monday: [2026, 5, 1] },        // Mon 2026-06-01
  { label: 'the spring-forward week', monday: [2026, 2, 2] }, // Mon 2026-03-02, DST starts Sun Mar 8
  { label: 'the fall-back week', monday: [2026, 9, 26] },     // Mon 2026-10-26, DST ends Sun Nov 1
  { label: 'the year boundary', monday: [2025, 11, 29] },     // Mon 2025-12-29 → Sun 2026-01-04
];

function expectedKey([y, m, d], dayOffset) {
  const date = new Date(y, m, d + dayOffset);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

describe('getWeekStart agrees between the app and the rotation script', () => {
  for (const zone of ZONES) {
    for (const week of WEEKS) {
      it(`${week.label}, every day and hour, in ${zone}`, () => {
        process.env.TZ = zone;
        const [y, m, d] = week.monday;
        const mondayKey = expectedKey(week.monday, 0);

        for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
          for (const hour of HOURS) {
            const now = new Date(y, m, d + dayOffset, hour, 30, 0, 0);
            const fromScript = scriptGetWeekStart(now);
            const fromApp = appGetWeekStart(now);
            const where = `${zone} @ ${now.toString()}`;

            // The rotator is correct by construction — it reads local calendar
            // components. Pin it first so a regression there is not mistaken
            // for an app bug.
            expect(fromScript, `script week key, ${where}`).toBe(mondayKey);
            expect(fromApp, `app week key, ${where}`).toBe(fromScript);
          }
        }
      });
    }
  }
});

describe('getWeekStart returns a Monday in local time', () => {
  for (const zone of ZONES) {
    it(`in ${zone}`, () => {
      process.env.TZ = zone;
      for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
        // 00:30 local — the hour a positive-offset zone is still "yesterday" in UTC.
        const now = new Date(2026, 5, 1 + dayOffset, 0, 30);
        const [y, m, d] = appGetWeekStart(now).split('-').map(Number);
        expect(new Date(y, m - 1, d).getDay(), `${zone} day ${dayOffset}`).toBe(1);
      }
    });
  }
});

/**
 * `dateKey` is now the one way the app turns a Date into a YYYY-MM-DD key —
 * AdminDashboard's Counter tab and the ICF historical import both build their
 * week keys with it. It has to produce the same string the token does, or a
 * headcount and the check-ins it belongs with land in different weeks.
 */
describe('dateKey is the same rule the token uses', () => {
  for (const zone of ZONES) {
    it(`agrees with getWeekStart on the Monday it names, in ${zone}`, () => {
      process.env.TZ = zone;
      for (const week of WEEKS) {
        const [y, m, d] = week.monday;
        for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
          for (const hour of HOURS) {
            const now = new Date(y, m, d + dayOffset, hour, 30);
            // The Monday of this date, found without any string round-trip.
            const monday = new Date(now);
            monday.setDate(monday.getDate() - (monday.getDay() === 0 ? 6 : monday.getDay() - 1));
            expect(dateKey(monday), `${zone} @ ${now}`).toBe(appGetWeekStart(now));
          }
        }
      }
    });

    it(`never disagrees with toISOString at a non-positive offset, in ${zone}`, () => {
      process.env.TZ = zone;
      const offsetMinutes = new Date(2026, 5, 1).getTimezoneOffset();
      const key = dateKey(new Date(2026, 5, 1, 0, 30));
      const iso = new Date(2026, 5, 1, 0, 30).toISOString().split('T')[0];
      // getTimezoneOffset is positive for zones *behind* UTC. Where the app has
      // always run, the two agree — which is exactly why the bug survived.
      if (offsetMinutes >= 0) expect(key).toBe(iso);
      else expect(key).not.toBe(iso);
    });
  }

  it('produces the week keys the reports iterate over', () => {
    // getAllSundayWeekStarts builds its list with dateKey, so every entry has
    // to be a key getWeekStart would also produce for a day in that week.
    process.env.TZ = 'Asia/Kolkata';
    for (const week of getAllSundayWeekStarts(new Date(2026, 11, 31)).slice(0, 12)) {
      const [y, m, d] = week.split('-').map(Number);
      expect(appGetWeekStart(new Date(y, m - 1, d, 0, 30)), week).toBe(week);
    }
  });

  // The ICF token has the same failure mode as the week key, one level up: the
  // scheduled rotator writes tokens/icf_current, and the browser regenerates it
  // when it judges the stored one stale. An expiry the two compute differently
  // means the QR on the screen is not the QR the phone accepts.
  it('expires the ICF token at the end of Sunday, in every zone', () => {
    for (const zone of ZONES) {
      process.env.TZ = zone;
      for (const week of WEEKS) {
        const [y, m, d] = week.monday;
        for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
          const now = new Date(y, m, d + dayOffset, 8, 30, 0, 0);
          const expires = new Date(scriptGenerateICFToken(now).expires);
          const where = `${week.label}, ${zone} @ ${now.toString()}`;

          expect(expires.getDay(), `ICF expiry weekday, ${where}`).toBe(0);
          expect(
            [expires.getHours(), expires.getMinutes(), expires.getSeconds()],
            `ICF expiry wall clock, ${where}`
          ).toEqual([23, 59, 59]);
        }
      }
    }
  });

  it('agrees with the app on the ICF token, field for field', () => {
    for (const zone of ZONES) {
      process.env.TZ = zone;
      for (const week of WEEKS) {
        const [y, m, d] = week.monday;
        for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
          const now = new Date(y, m, d + dayOffset, 8, 30, 0, 0);
          const where = `${week.label}, ${zone} @ ${now.toString()}`;

          vi.useFakeTimers();
          vi.setSystemTime(now);
          const fromApp = appGenerateICFToken();
          vi.useRealTimers();
          const fromScript = scriptGenerateICFToken(now);

          expect(fromScript.weekStart, `ICF weekStart, ${where}`).toBe(fromApp.weekStart);
          expect(fromScript.expires, `ICF expires, ${where}`).toBe(fromApp.expires);
          expect(fromScript.rotatedForWeek, `ICF rotatedForWeek, ${where}`).toBe(fromApp.rotatedForWeek);
        }
      }
    }
  });

  // Both gatherings are on Sunday, so the two tokens share a deadline. They
  // stay separate documents and separate codes — a scan is validated against
  // the one its own check-in page reads.
  it('gives the ICF token the same deadline as the Sunday token', () => {
    for (const zone of ZONES) {
      process.env.TZ = zone;
      const now = new Date(2026, 5, 3, 8, 30, 0, 0); // Wed 2026-06-03
      vi.useFakeTimers();
      vi.setSystemTime(now);
      const sunday = appGenerateToken();
      vi.useRealTimers();
      const icf = scriptGenerateICFToken(now);

      expect(icf.weekStart, zone).toBe(sunday.weekStart);
      expect(icf.expires, `both tokens run to the same instant, ${zone}`).toBe(sunday.expires);
      expect(new Date(sunday.expires).getDay(), zone).toBe(0);
      expect(icf.sessionId, zone).not.toBe(sunday.sessionId);
    }
  });
});
