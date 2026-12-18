// Controlling what day and time the browser thinks it is.
//
// Two behaviours in this app are decided entirely by the clock: the Sunday
// check-in window (6:00 AM up to but not including 12:00 noon) and token
// expiry. Tested against the real clock they only mean anything one day a week
// — and a suite that silently proves nothing for six days is worse than no
// suite, because it still reports green.
//
// page.clock.setFixedTime freezes the page's clock before the app reads it, so
// these must be called before the navigation that renders the thing under test.
import { sundayOf, weekStartOf } from './fixture-data.js';

/** A Date on this week's Sunday at the given local time. */
export function thisSundayAt(hours, minutes = 0) {
  const s = sundayOf(weekStartOf());
  s.setHours(hours, minutes, 0, 0);
  return s;
}

/** A Date on this week's Saturday at the given local hour. */
export function thisSaturdayAt(hours, minutes = 0) {
  const s = sundayOf(weekStartOf());
  s.setDate(s.getDate() - 1);
  s.setHours(hours, minutes, 0, 0);
  return s;
}

/**
 * Pin the page's clock to a Sunday inside the check-in window.
 *
 * The default for any spec that needs the app to behave as it does on a Sunday
 * morning without that being the point of the test.
 */
export async function pinToSundayMorning(page, hours = 9) {
  await page.clock.setFixedTime(thisSundayAt(hours));
}

/** Pin the page's clock to a weekday, when neither programme's QR has expired. */
export async function pinToWeekday(page, hours = 12) {
  await page.clock.setFixedTime(thisSaturdayAt(hours) - 2 * 24 * 60 * 60 * 1000);
}
