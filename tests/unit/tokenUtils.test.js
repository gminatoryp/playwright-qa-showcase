/**
 * The QR token: what week it belongs to, when it dies, and what survives a
 * round-trip through the URL.
 *
 * Expiry is asserted as *local wall clock* (Sunday 23:59:59.999), never as a
 * fixed epoch number, because the whole point of the rule is that the QR stops
 * working at the end of the church's Sunday — and the two DST weekends move
 * that instant by an hour without moving the wall clock at all.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  getWeekStart,
  generateToken,
  generateICFToken,
  isTokenValid,
  isTokenForProgram,
  SUNDAY_PROGRAM,
  ICF_PROGRAM,
  encodeToken,
  decodeToken,
  formatWeekLabel,
} from '../../src/attendance/tokenUtils.js';

// A week that spans nothing unusual: Mon 2026-06-01 … Sun 2026-06-07.
const PLAIN_WEEK = '2026-06-01';

function at(y, m, d, h = 12, min = 0) {
  return new Date(y, m - 1, d, h, min, 0, 0);
}

// Local wall-clock parts, so an assertion reads like the rule it is checking.
function parts(ms) {
  const d = new Date(ms);
  return {
    year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(),
    weekday: d.getDay(),
    hours: d.getHours(), minutes: d.getMinutes(),
    seconds: d.getSeconds(), ms: d.getMilliseconds(),
  };
}

describe('getWeekStart', () => {
  it('returns the same Monday for every day of one week', () => {
    // Mon 1st through Sun 7th of June 2026.
    for (let day = 1; day <= 7; day++) {
      expect(getWeekStart(at(2026, 6, day)), `June ${day}`).toBe(PLAIN_WEEK);
    }
  });

  it('rolls to the next Monday, not back, once Monday arrives', () => {
    expect(getWeekStart(at(2026, 6, 7, 23, 59))).toBe('2026-06-01'); // Sunday night
    expect(getWeekStart(at(2026, 6, 8, 0, 0))).toBe('2026-06-08');   // Monday midnight
  });

  it('treats Sunday as the end of the week it started, not the start of a new one', () => {
    // The `day === 0 ? -6 : 1` branch. Sunday 2026-06-07 belongs to the week
    // that began Monday 2026-06-01, six days earlier.
    expect(getWeekStart(at(2026, 6, 7))).toBe('2026-06-01');
  });

  it('crosses the year boundary: Dec 29 2025 through Jan 4 2026 is one week', () => {
    expect(getWeekStart(at(2025, 12, 29))).toBe('2025-12-29'); // Monday
    expect(getWeekStart(at(2025, 12, 31))).toBe('2025-12-29');
    expect(getWeekStart(at(2026, 1, 1))).toBe('2025-12-29');
    expect(getWeekStart(at(2026, 1, 4))).toBe('2025-12-29');   // Sunday
    expect(getWeekStart(at(2026, 1, 5))).toBe('2026-01-05');   // next Monday
  });

  it('holds through the spring-forward weekend', () => {
    // US DST begins Sun 2026-03-08 at 02:00. Every day of that week keys to Mar 2.
    for (let day = 2; day <= 8; day++) {
      expect(getWeekStart(at(2026, 3, day, 3)), `March ${day}`).toBe('2026-03-02');
    }
  });

  it('holds through the fall-back weekend', () => {
    // US DST ends Sun 2026-11-01 at 02:00. Every day of that week keys to Oct 26.
    for (let day = 26; day <= 31; day++) {
      expect(getWeekStart(at(2026, 10, day, 1)), `October ${day}`).toBe('2026-10-26');
    }
    expect(getWeekStart(at(2026, 11, 1, 1))).toBe('2026-10-26');
  });

  it('defaults to now when called with no argument', () => {
    expect(getWeekStart()).toBe(getWeekStart(new Date()));
  });
});

describe('generateToken', () => {
  afterEach(() => { vi.useRealTimers(); });

  function tokenAt(date) {
    vi.useFakeTimers();
    vi.setSystemTime(date);
    const token = generateToken();
    vi.useRealTimers();
    return token;
  }

  it('expires at Sunday 23:59:59.999 local', () => {
    const token = tokenAt(at(2026, 6, 3, 10)); // Wednesday
    expect(token.weekStart).toBe(PLAIN_WEEK);
    expect(parts(token.expires)).toEqual({
      year: 2026, month: 6, day: 7, weekday: 0,
      hours: 23, minutes: 59, seconds: 59, ms: 999,
    });
  });

  it('expires on the Sunday of the week it was made, from any day of that week', () => {
    for (let day = 1; day <= 7; day++) {
      const { day: expDay, weekday, hours } = parts(tokenAt(at(2026, 6, day)).expires);
      expect({ expDay, weekday, hours }, `made June ${day}`)
        .toEqual({ expDay: 7, weekday: 0, hours: 23 });
    }
  });

  it('still lands on Sunday 23:59 through the spring-forward weekend', () => {
    // Made Wed Mar 4 (EST); expiry is Sun Mar 8 (EDT). One fewer hour elapses
    // than a naive +6 days of milliseconds would give — the wall clock is what
    // the rule is written in.
    const token = tokenAt(at(2026, 3, 4, 10));
    expect(token.weekStart).toBe('2026-03-02');
    expect(parts(token.expires)).toMatchObject({
      month: 3, day: 8, weekday: 0, hours: 23, minutes: 59, seconds: 59, ms: 999,
    });
  });

  it('still lands on Sunday 23:59 through the fall-back weekend', () => {
    const token = tokenAt(at(2026, 10, 28, 10)); // Wed Oct 28
    expect(token.weekStart).toBe('2026-10-26');
    expect(parts(token.expires)).toMatchObject({
      month: 11, day: 1, weekday: 0, hours: 23, minutes: 59, seconds: 59, ms: 999,
    });
  });

  it('expires on Jan 4 for the week that starts Dec 29', () => {
    const token = tokenAt(at(2025, 12, 31, 9));
    expect(token.weekStart).toBe('2025-12-29');
    expect(parts(token.expires)).toMatchObject({
      year: 2026, month: 1, day: 4, weekday: 0, hours: 23,
    });
  });

  it('never expires before it is created', () => {
    for (let day = 1; day <= 7; day++) {
      const token = tokenAt(at(2026, 6, day, 23, 30));
      expect(token.expires, `made June ${day}`).toBeGreaterThan(token.createdAt);
    }
  });

  it('stamps sundayDate only on a Sunday, as the local calendar date', () => {
    // Sun 2026-06-07 at 00:30 local — the half hour that toISOString() would
    // still call Saturday in any zone east of Greenwich.
    expect(tokenAt(at(2026, 6, 7, 0, 30)).sundayDate).toBe('2026-06-07');
    expect(tokenAt(at(2026, 6, 7, 23, 30)).sundayDate).toBe('2026-06-07');
    for (let day = 1; day <= 6; day++) {
      expect(tokenAt(at(2026, 6, day)).sundayDate, `June ${day}`).toBeNull();
    }
  });

  it('stamps rotatedForWeek only on Saturday and Sunday', () => {
    // Mon–Fri: no stamp, so a weekday regeneration does not consume the
    // weekend's one scheduled rotation.
    for (let day = 1; day <= 5; day++) {
      expect(tokenAt(at(2026, 6, day)).rotatedForWeek, `June ${day}`).toBeNull();
    }
    expect(tokenAt(at(2026, 6, 6)).rotatedForWeek).toBe(PLAIN_WEEK); // Saturday
    expect(tokenAt(at(2026, 6, 7)).rotatedForWeek).toBe(PLAIN_WEEK); // Sunday
  });

  it('produces a 32-character lowercase hex sessionId', () => {
    expect(generateToken().sessionId).toMatch(/^[0-9a-f]{32}$/);
  });

  it('produces a distinct sessionId every time over 1000 generations', () => {
    const ids = new Set();
    for (let i = 0; i < 1000; i++) ids.add(generateToken().sessionId);
    expect(ids.size).toBe(1000);
  });
});

describe('generateICFToken', () => {
  afterEach(() => { vi.useRealTimers(); });

  function tokenAt(date) {
    vi.useFakeTimers();
    vi.setSystemTime(date);
    const token = generateICFToken();
    vi.useRealTimers();
    return token;
  }

  it('expires at Sunday 23:59:59.999 local — ICF meets on Sunday', () => {
    const token = tokenAt(at(2026, 6, 3, 10)); // Wednesday
    expect(token.weekStart).toBe(PLAIN_WEEK);
    expect(parts(token.expires)).toEqual({
      year: 2026, month: 6, day: 7, weekday: 0,
      hours: 23, minutes: 59, seconds: 59, ms: 999,
    });
  });

  // Until September 2026 this expired a day earlier, when ICF met on Saturday.
  // A Saturday deadline on a Sunday gathering rejects every scan at the
  // gathering, so the two now run to the same instant.
  it('runs to the same deadline as the IBC token for the same week', () => {
    vi.useFakeTimers();
    vi.setSystemTime(at(2026, 6, 3, 10));
    const icf = generateICFToken();
    const ibc = generateToken();
    vi.useRealTimers();
    expect(parts(icf.expires).weekday).toBe(0);
    expect(parts(ibc.expires).weekday).toBe(0);
    expect(icf.expires).toBe(ibc.expires);
  });

  it('holds its Sunday through both DST weekends and the year boundary', () => {
    expect(parts(tokenAt(at(2026, 3, 4)).expires)).toMatchObject({ month: 3, day: 8, weekday: 0, hours: 23 });
    expect(parts(tokenAt(at(2026, 10, 28)).expires)).toMatchObject({ month: 11, day: 1, weekday: 0, hours: 23 });
    expect(parts(tokenAt(at(2025, 12, 31)).expires)).toMatchObject({ year: 2026, month: 1, day: 4, weekday: 0, hours: 23 });
  });

  // The ICF token still carries no sundayDate: that field drives the Sunday
  // service's own check-in window, which ICF does not use.
  it('carries no sundayDate', () => {
    expect(tokenAt(at(2026, 6, 7))).not.toHaveProperty('sundayDate');
  });

  it('stamps rotatedForWeek only on Saturday and Sunday', () => {
    for (let day = 1; day <= 5; day++) {
      expect(tokenAt(at(2026, 6, day)).rotatedForWeek, `June ${day}`).toBeNull();
    }
    expect(tokenAt(at(2026, 6, 6)).rotatedForWeek).toBe(PLAIN_WEEK);
    expect(tokenAt(at(2026, 6, 7)).rotatedForWeek).toBe(PLAIN_WEEK);
  });

  it('produces a 32-character hex sessionId, distinct over 1000 generations', () => {
    const ids = new Set();
    for (let i = 0; i < 1000; i++) {
      const id = generateICFToken().sessionId;
      expect(id).toMatch(/^[0-9a-f]{32}$/);
      ids.add(id);
    }
    expect(ids.size).toBe(1000);
  });

  // This was pinned as a defect while ICF met on Saturday: minted on a Sunday,
  // the token expired the day before it was made, so the weekend auto-rotation
  // could replace the ICF QR on Sunday morning with one nobody could scan. The
  // Sunday expiry is what fixes it — the rotation and the gathering now agree
  // about which day the code has to survive.
  it('is valid on the Sunday it was generated', () => {
    const sunday = at(2026, 6, 7); // Sunday
    const token = tokenAt(sunday);

    expect(parts(token.expires)).toMatchObject({ month: 6, day: 7, weekday: 0 });
    expect(token.expires).toBeGreaterThan(sunday.getTime());

    vi.useFakeTimers();
    vi.setSystemTime(sunday);
    const validOnTheDayItWasMade = isTokenValid(token);
    vi.useRealTimers();
    expect(validOnTheDayItWasMade,
      'a code minted on the morning of the gathering must work at it').toBe(true);
  });
});

describe('isTokenValid', () => {
  afterEach(() => { vi.useRealTimers(); });

  // Sunday 2026-06-07 23:59:59.999 local — what generateToken() writes.
  const EXPIRES = new Date(2026, 5, 7, 23, 59, 59, 999).getTime();

  function validAt(ms, token = { expires: EXPIRES }) {
    vi.useFakeTimers();
    vi.setSystemTime(ms);
    const result = isTokenValid(token);
    vi.useRealTimers();
    return result;
  }

  it('is valid one millisecond before expiry', () => {
    expect(validAt(EXPIRES - 1)).toBe(true);
  });

  it('is invalid at the expiry instant itself', () => {
    // The check is `Date.now() < expires`, so the boundary millisecond is dead.
    expect(validAt(EXPIRES)).toBe(false);
  });

  it('is invalid one millisecond after expiry', () => {
    expect(validAt(EXPIRES + 1)).toBe(false);
  });

  it('rejects a missing or empty token rather than throwing', () => {
    expect(isTokenValid(null)).toBe(false);
    expect(isTokenValid(undefined)).toBe(false);
    expect(isTokenValid({})).toBe(false);
  });

  it('rejects a token with no expires field', () => {
    expect(isTokenValid({ sessionId: 'abc', weekStart: PLAIN_WEEK })).toBe(false);
  });

  it('rejects a token whose expires is falsy', () => {
    // `expires: 0` is the epoch — long past — and the guard catches it before
    // the comparison, which is the same answer for the right-enough reason.
    expect(isTokenValid({ expires: 0 })).toBe(false);
  });
});

describe('encodeToken / decodeToken', () => {
  it('round-trips a real token unchanged', () => {
    const token = generateToken();
    expect(decodeToken(encodeToken(token))).toEqual(token);
  });

  it('round-trips nulls, numbers and nested values', () => {
    const token = {
      sessionId: 'a'.repeat(32), weekStart: PLAIN_WEEK, expires: 1780000000000,
      createdAt: 1779000000000, sundayDate: null, rotatedForWeek: null,
    };
    expect(decodeToken(encodeToken(token))).toEqual(token);
  });

  it('returns null for malformed base64', () => {
    expect(decodeToken('!!!not base64!!!')).toBeNull();
  });

  it('returns null for valid base64 that is not JSON', () => {
    expect(decodeToken(btoa('this is plain text, not JSON'))).toBeNull();
  });

  it('returns null for the empty string', () => {
    // atob('') succeeds and yields ''; JSON.parse('') is what throws.
    expect(decodeToken('')).toBeNull();
  });

  it('returns null rather than throwing for null and undefined', () => {
    expect(decodeToken(null)).toBeNull();
    expect(decodeToken(undefined)).toBeNull();
  });

  it('returns null for base64 of a truncated JSON object', () => {
    expect(decodeToken(btoa('{"sessionId":"abc"'))).toBeNull();
  });
});

describe('formatWeekLabel', () => {
  it('formats the Monday key as a readable local date', () => {
    expect(formatWeekLabel('2026-06-01')).toBe('June 1, 2026');
  });

  it('does not slip a day at the year boundary', () => {
    // `new Date('2025-12-29')` would parse as UTC midnight and print Dec 28 in
    // the US; this reads the components as local, which is why it does not.
    expect(formatWeekLabel('2025-12-29')).toBe('December 29, 2025');
  });

  it('returns an empty string for a missing week', () => {
    expect(formatWeekLabel('')).toBe('');
    expect(formatWeekLabel(null)).toBe('');
    expect(formatWeekLabel(undefined)).toBe('');
  });
});

describe('isTokenForProgram', () => {
  it('stamps each generator with its own programme', () => {
    expect(generateToken().program).toBe(SUNDAY_PROGRAM);
    expect(generateICFToken().program).toBe(ICF_PROGRAM);
  });

  it('lets each page accept its own code', () => {
    expect(isTokenForProgram(generateToken(), SUNDAY_PROGRAM)).toBe(true);
    expect(isTokenForProgram(generateICFToken(), ICF_PROGRAM)).toBe(true);
  });

  it('refuses the other gathering\'s code, which is the whole point', () => {
    expect(isTokenForProgram(generateICFToken(), SUNDAY_PROGRAM)).toBe(false);
    expect(isTokenForProgram(generateToken(), ICF_PROGRAM)).toBe(false);
  });

  // The live tokens carry no stamp until the next rotation writes over them.
  // Refusing those would lock out everyone holding this week's QR at deploy.
  it('accepts a token minted before programmes were stamped', () => {
    const legacy = { sessionId: 'abc', weekStart: '2026-06-01', expires: Date.now() + 1000 };
    expect(isTokenForProgram(legacy, SUNDAY_PROGRAM)).toBe(true);
    expect(isTokenForProgram(legacy, ICF_PROGRAM)).toBe(true);
  });

  it('survives the round trip through the QR payload', () => {
    // The stamp is only useful if it reaches the page that has to check it.
    const decoded = decodeToken(encodeToken(generateICFToken()));
    expect(decoded.program).toBe(ICF_PROGRAM);
    expect(isTokenForProgram(decoded, SUNDAY_PROGRAM)).toBe(false);
  });

  it('is not fooled by a null or undefined token', () => {
    expect(isTokenForProgram(null, SUNDAY_PROGRAM)).toBe(true);
    expect(isTokenForProgram(undefined, ICF_PROGRAM)).toBe(true);
  });
});
