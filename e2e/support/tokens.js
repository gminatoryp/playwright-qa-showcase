// Builds check-in URLs from tokens the spec controls.
//
// Minting a token per test is what makes these specs isolated: the sessionId is
// half of the record's document id, so two tests that each check the same
// member in never touch the same document and can run in any order.
import { randomBytes } from 'node:crypto';
import { weekStartOf, weekStartBack } from './fixture-data.js';

/** Local end-of-day millis for `weekStart` + `offsetDays`. */
function endOfDay(weekStart, offsetDays) {
  const [y, m, d] = weekStart.split('-').map(Number);
  const end = new Date(y, m - 1, d);
  end.setDate(end.getDate() + offsetDays);
  end.setHours(23, 59, 59, 999);
  return end.getTime();
}

/**
 * A Sunday check-in token. Defaults to a valid one for the current week;
 * override any field to build the negative cases.
 */
export function sundayToken(overrides = {}) {
  const weekStart = overrides.weekStart ?? weekStartOf();
  return {
    sessionId: randomBytes(16).toString('hex'),
    weekStart,
    expires: endOfDay(weekStart, 6),
    createdAt: Date.now(),
    sundayDate: null,
    rotatedForWeek: null,
    // The stamp each check-in page checks so it cannot accept the other
    // gathering's code. Overridable, because the negative cases need to send a
    // token with the wrong stamp — or with none, as a pre-stamp token has.
    program: 'sunday',
    ...overrides,
  };
}

/** An ICF token — same shape and same end-of-Sunday expiry, its own document. */
export function icfToken(overrides = {}) {
  const weekStart = overrides.weekStart ?? weekStartOf();
  return {
    sessionId: randomBytes(16).toString('hex'),
    weekStart,
    expires: endOfDay(weekStart, 6),
    createdAt: Date.now(),
    rotatedForWeek: null,
    program: 'icf',
    ...overrides,
  };
}

/** A token that expired at the end of last week. */
export function expiredSundayToken() {
  const weekStart = weekStartBack(1);
  return sundayToken({ weekStart, expires: endOfDay(weekStart, 6) });
}

export const encodeToken = (token) =>
  encodeURIComponent(Buffer.from(JSON.stringify(token)).toString('base64'));

export const checkinUrl = (token) => `/#/checkin?token=${encodeToken(token)}`;
export const icfCheckinUrl = (token) => `/#/checkin-icf?token=${encodeToken(token)}`;

/** A token parameter that is not decodable at all. */
export const malformedCheckinUrl = (raw = 'not-base64-!!') => `/#/checkin?token=${encodeURIComponent(raw)}`;
