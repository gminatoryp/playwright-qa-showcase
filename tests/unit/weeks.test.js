/**
 * Report week math.
 *
 * The totals here are also what goes out in the weekly email, so a fixture with
 * hand-computed numbers is the point of this file: if the arithmetic drifts, an
 * elder reads one figure on the screen and a different one in their inbox.
 */
import { describe, it, expect } from 'vitest';
import {
  REPORTS_START,
  dateKey,
  parseDateKey,
  getSundayDate,
  formatSundayLabel,
  getAllSundayWeekStarts,
  computeReportSummary,
} from '../../src/attendance/weeks.js';

function ymd(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

describe('dateKey / parseDateKey round-trip', () => {
  // Keys name a calendar day, not an instant. Turning one back into a Date with
  // `new Date(key)` gives UTC midnight — the previous evening west of Greenwich
  // — so every local field read off it is a day short. That is not theoretical:
  // it is exactly how the ICF weekly chart came to read one day behind.
  const KEYS = [
    '2026-06-01', '2026-06-07', '2025-12-29', '2026-01-04',
    '2026-03-08', // spring forward
    '2026-11-01', // fall back
    '2026-01-01', '2026-12-31', '2024-02-29', // leap day
  ];

  it('round-trips every key back to itself', () => {
    for (const key of KEYS) {
      expect(dateKey(parseDateKey(key)), key).toBe(key);
    }
  });

  it('returns local midnight, not an instant in the previous evening', () => {
    for (const key of KEYS) {
      const date = parseDateKey(key);
      expect({ h: date.getHours(), m: date.getMinutes() }, key).toEqual({ h: 0, m: 0 });
    }
  });

  it('preserves the weekday, which `new Date(key)` does not west of Greenwich', () => {
    expect(parseDateKey('2026-06-01').getDay()).toBe(1); // Monday
    expect(parseDateKey('2026-06-07').getDay()).toBe(0); // Sunday
  });

  it('is not the same as `new Date(key)` at a negative UTC offset', () => {
    // The trap this helper exists to close. Where the offset is negative the two
    // disagree by a day; where it is zero or positive they happen to match,
    // which is why a blanket switch to dateKey looked safe and was not.
    const key = '2026-06-01';
    const offsetMinutes = parseDateKey(key).getTimezoneOffset();
    if (offsetMinutes > 0) {
      expect(dateKey(new Date(key))).not.toBe(key);
      expect(dateKey(parseDateKey(key))).toBe(key);
    } else {
      expect(dateKey(new Date(key))).toBe(key);
    }
  });

  it('walks seven days from a Monday key onto the right seven calendar days', () => {
    // The ICF weekly chart's loop, in miniature.
    const start = parseDateKey('2026-06-01');
    const days = [];
    for (let i = 0; i < 7; i++) {
      const day = new Date(start);
      day.setDate(day.getDate() + i);
      days.push(dateKey(day));
    }
    expect(days).toEqual([
      '2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04',
      '2026-06-05', '2026-06-06', '2026-06-07',
    ]);
  });

  it('walks seven days correctly across the spring-forward weekend', () => {
    const start = parseDateKey('2026-03-02');
    const days = [];
    for (let i = 0; i < 7; i++) {
      const day = new Date(start);
      day.setDate(day.getDate() + i);
      days.push(dateKey(day));
    }
    expect(days).toEqual([
      '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05',
      '2026-03-06', '2026-03-07', '2026-03-08',
    ]);
  });

  it('is what getSundayDate is built on', () => {
    for (const key of ['2026-06-01', '2025-12-29', '2026-10-26']) {
      expect(getSundayDate(key).getDay(), key).toBe(0);
    }
  });
});

describe('getSundayDate', () => {
  it('is the Monday key plus six days', () => {
    const sunday = getSundayDate('2026-06-01');
    expect(ymd(sunday)).toBe('2026-06-07');
    expect(sunday.getDay()).toBe(0);
  });

  it('returns a local Date, not a UTC-shifted one', () => {
    // Reading the key as components rather than `new Date(str)` is what keeps
    // this at local midnight instead of 19:00 the previous evening.
    const sunday = getSundayDate('2026-06-01');
    expect(sunday.getHours()).toBe(0);
    expect(sunday.getMinutes()).toBe(0);
  });

  it('crosses the year boundary: Dec 29 2025 → Jan 4 2026', () => {
    expect(ymd(getSundayDate('2025-12-29'))).toBe('2026-01-04');
  });

  it('crosses the spring-forward and fall-back weekends', () => {
    expect(ymd(getSundayDate('2026-03-02'))).toBe('2026-03-08'); // DST starts
    expect(ymd(getSundayDate('2026-10-26'))).toBe('2026-11-01'); // DST ends
  });

  it('lands on a Sunday for every week of a year', () => {
    const monday = new Date(2026, 0, 5);
    for (let i = 0; i < 52; i++) {
      expect(getSundayDate(ymd(monday)).getDay(), ymd(monday)).toBe(0);
      monday.setDate(monday.getDate() + 7);
    }
  });
});

describe('formatSundayLabel', () => {
  it('renders the short month and day of the Sunday, not the Monday', () => {
    expect(formatSundayLabel('2026-06-01')).toBe('Jun 7');
  });

  it('shows the January date for the week that starts in December', () => {
    expect(formatSundayLabel('2025-12-29')).toBe('Jan 4');
  });

  it('is not shifted by DST on either changeover weekend', () => {
    expect(formatSundayLabel('2026-03-02')).toBe('Mar 8');
    expect(formatSundayLabel('2026-10-26')).toBe('Nov 1');
  });
});

describe('getAllSundayWeekStarts', () => {
  it('starts at Dec 29 2025 — the Monday of the week holding the first Sunday of 2026', () => {
    const weeks = getAllSundayWeekStarts(new Date(2026, 0, 20));
    expect(weeks[0]).toBe('2025-12-29');
  });

  it('lists consecutive Mondays seven days apart', () => {
    const weeks = getAllSundayWeekStarts(new Date(2026, 2, 1));
    for (let i = 1; i < weeks.length; i++) {
      const [py, pm, pd] = weeks[i - 1].split('-').map(Number);
      const prev = new Date(py, pm - 1, pd);
      prev.setDate(prev.getDate() + 7);
      expect(ymd(prev), `after ${weeks[i - 1]}`).toBe(weeks[i]);
      expect(prev.getDay()).toBe(1);
    }
  });

  it('includes today when today IS the Sunday', () => {
    // Sun 2026-01-04, the very first Sunday. The service has happened; the
    // week must appear rather than waiting for Monday.
    const weeks = getAllSundayWeekStarts(new Date(2026, 0, 4, 10, 0));
    expect(weeks).toEqual(['2025-12-29']);
  });

  it('includes the Sunday just gone when today is Monday', () => {
    const weeks = getAllSundayWeekStarts(new Date(2026, 0, 5, 9, 0)); // Mon Jan 5
    expect(weeks).toEqual(['2025-12-29']);
    // The week that began that same Monday is not listed — its Sunday is still
    // six days out.
    expect(weeks).not.toContain('2026-01-05');
  });

  it('excludes a Sunday that has not arrived yet', () => {
    // Sat 2026-01-03 — the first Sunday is tomorrow, so there is nothing to report.
    expect(getAllSundayWeekStarts(new Date(2026, 0, 3, 23, 0))).toEqual([]);
  });

  it('counts a Sunday from its first minute, not from the evening', () => {
    // 00:00:01 on Sun Jan 4. The cutoff is 23:59:59 of `now`'s own day, so the
    // Sunday counts all day rather than appearing partway through it.
    expect(getAllSundayWeekStarts(new Date(2026, 0, 4, 0, 0, 1))).toEqual(['2025-12-29']);
  });

  it('produces one week per Sunday across a full year', () => {
    // 2026 has 52 Sundays: Jan 4 through Dec 27.
    const weeks = getAllSundayWeekStarts(new Date(2026, 11, 31));
    expect(weeks.length).toBe(52);
    expect(weeks[weeks.length - 1]).toBe('2026-12-21'); // Sunday Dec 27
  });

  it('spans the DST weekends without dropping or duplicating a week', () => {
    const weeks = getAllSundayWeekStarts(new Date(2026, 11, 31));
    expect(new Set(weeks).size).toBe(weeks.length);
    expect(weeks).toContain('2026-03-02'); // Sunday Mar 8, spring forward
    expect(weeks).toContain('2026-10-26'); // Sunday Nov 1, fall back
  });
});

/**
 * A fixture small enough that every number below was worked out by hand.
 *
 * Members: 4 (ann, bob, cy, dee).
 * REPORTS_START is 2026-06-01, so June weeks are the ones in scope.
 *
 *   2026-06-01 (Sun Jun 7):  ann, bob, ann again → 2 unique. Headcount 10.
 *   2026-06-08 (Sun Jun 14): ann, bob, cy        → 3 unique. Headcount 12.
 *   2026-06-15 (Sun Jun 21): ann                 → 1 unique. No headcount.
 *   2026-06-22 (Sun Jun 28): nobody              → 0 unique. Headcount 8.
 *   2026-05-25 (Sun May 31): dee                 → before the cutoff, dropped.
 */
const MEMBERS = [
  { email: 'ann@example.org', firstName: 'Ann', lastName: 'A' },
  { email: 'bob@example.org', firstName: 'Bob', lastName: 'B' },
  { email: 'cy@example.org', firstName: 'Cy', lastName: 'C' },
  { email: 'dee@example.org', firstName: 'Dee', lastName: 'D' },
];

const RECORDS = [
  { weekStart: '2026-06-01', email: 'ann@example.org' },
  { weekStart: '2026-06-01', email: 'bob@example.org' },
  { weekStart: '2026-06-01', email: 'ann@example.org' }, // duplicate, same person
  { weekStart: '2026-06-08', email: 'ann@example.org' },
  { weekStart: '2026-06-08', email: 'bob@example.org' },
  { weekStart: '2026-06-08', email: 'cy@example.org' },
  { weekStart: '2026-06-15', email: 'ann@example.org' },
  { weekStart: '2026-05-25', email: 'dee@example.org' }, // before REPORTS_START
];

const HEADCOUNTS = {
  '2026-06-01': { count: 10 },
  '2026-06-08': { count: 12, note: '  All-church retreat — no service at the building.  ' },
  '2026-06-22': { count: 8, note: '' },
};

// Mon 2026-06-29, the morning after the Jun 28 service.
const NOW = new Date(2026, 5, 29, 9, 0);

describe('computeReportSummary', () => {
  const summary = computeReportSummary(
    { members: MEMBERS, records: RECORDS, headcounts: HEADCOUNTS },
    NOW,
  );

  it('lists exactly the four June weeks, in order', () => {
    expect(summary.weeks).toEqual(['2026-06-01', '2026-06-08', '2026-06-15', '2026-06-22']);
  });

  it('counts unique emails per week, so a double check-in is one attender', () => {
    expect(summary.weeklyStats.map((s) => s.checkedIn)).toEqual([2, 3, 1, 0]);
  });

  it('computes each week as a percentage of the 4 members', () => {
    // 2/4 = 50, 3/4 = 75, 1/4 = 25, 0/4 = 0.
    expect(summary.weeklyStats.map((s) => s.pct)).toEqual([50, 75, 25, 0]);
  });

  it('carries the usher headcount through, and null where none was recorded', () => {
    expect(summary.weeklyStats.map((s) => s.totalPresent)).toEqual([10, 12, null, 8]);
  });

  it('carries a Sunday note through, trimmed, and null where there is none', () => {
    // The emailed report and the on-screen one both read weeklyStats, so a
    // Sunday's explanation cannot drift away from the figure it explains.
    expect(summary.weeklyStats.map((s) => s.note)).toEqual([
      null,
      'All-church retreat — no service at the building.',
      null,
      null,
    ]);
  });

  it('computes the share of the people actually present, rounded', () => {
    // 2/10 = 20, 3/12 = 25, no headcount → null, 0/8 = 0.
    expect(summary.weeklyStats.map((s) => s.ofTotalPct)).toEqual([20, 25, null, 0]);
  });

  it('rolls the four weeks into one June month row', () => {
    expect(summary.monthlyStats).toHaveLength(1);
    expect(summary.monthlyStats[0]).toMatchObject({
      key: '2026-06',
      label: 'June 2026',
      sundayCount: 4,
      totalCheckins: 6,      // 2 + 3 + 1 + 0
      avgPerSunday: '1.5',   // 6 / 4
      pct: 38,               // 6 / (4 members × 4 Sundays) = 37.5 → 38
      totalPresent: 30,      // 10 + 12 + 8; the week with no headcount is skipped
      ofTotalPct: 20,        // 6 / 30
    });
    // Averaged over the three Sundays that actually have a headcount, not four.
    expect(summary.monthlyStats[0].avgPresentPerSunday).toBe(10);
  });

  it('reports the year-to-date average over past Sundays only', () => {
    expect(summary.avgPerSundayYTD).toBe('1.5'); // 6 check-ins / 4 Sundays
  });

  it('counts a member as active if they attended any week, including before the cutoff', () => {
    // Dee's only check-in is the pre-cutoff May week. `attendedAnyWeek` is built
    // from every record, so all four members count as active even though Dee
    // appears in no reported week. Pinning it so a change is a decision, not a drift.
    expect(summary.activeMembers).toBe(4);
    expect(summary.activePct).toBe(100);
    expect(summary.neverAttended).toBe(0);
    expect(summary.memberCount).toBe(4);
  });

  it('reports the latest past week and its headcount', () => {
    expect(summary.latestWeek).toMatchObject({ weekStart: '2026-06-22', checkedIn: 0 });
    expect(summary.latestHeadcount).toBe(8);
  });

  it('reports the current month by name and its own averages', () => {
    expect(summary.currentMonthLabel).toBe('June');
    expect(summary.currentMonthWeeks).toHaveLength(4);
    expect(summary.avgCurrentMonth).toBe('1.5');
    expect(summary.avgCurrentMonthTotal).toBe('10.0'); // (10 + 12 + 8) / 3
  });

  it('handles no members without dividing by zero', () => {
    const empty = computeReportSummary({ members: [], records: RECORDS, headcounts: HEADCOUNTS }, NOW);
    expect(empty.weeklyStats.every((s) => s.pct === 0)).toBe(true);
    expect(empty.activePct).toBe(0);
    expect(empty.monthlyStats[0].pct).toBe(0);
  });

  it('handles no data at all: the Sundays still appear, all at zero', () => {
    // The schedule comes from the calendar, not from the data, so a church with
    // no check-ins yet sees its Sundays listed with zeroes rather than a blank
    // page that looks like the report is broken.
    const empty = computeReportSummary({}, NOW);
    expect(empty.weeks).toEqual(['2026-06-01', '2026-06-08', '2026-06-15', '2026-06-22']);
    expect(empty.weeklyStats.every((s) => s.checkedIn === 0 && s.pct === 0)).toBe(true);
    expect(empty.weeklyStats.every((s) => s.totalPresent === null && s.ofTotalPct === null)).toBe(true);
    expect(empty.monthlyStats).toHaveLength(1);
    expect(empty.monthlyStats[0]).toMatchObject({ totalCheckins: 0, avgPerSunday: '0.0', totalPresent: null });
    expect(empty.avgPerSundayYTD).toBe('0.0');
    expect(empty.avgCurrentMonth).toBe('0.0');
    expect(empty.avgCurrentMonthTotal).toBe('—');
    expect(empty.latestWeek).toMatchObject({ weekStart: '2026-06-22', checkedIn: 0 });
    expect(empty.latestHeadcount).toBeNull();
    expect(empty.memberCount).toBe(0);
    expect(empty.activeMembers).toBe(0);
  });

  it('reports em-dashes only when there is no Sunday to average over', () => {
    // Before the very first reportable Sunday there is genuinely nothing to
    // divide by, and the page shows "—" rather than a misleading 0.0.
    const beforeAnyService = computeReportSummary({}, new Date(2026, 5, 2, 9, 0)); // Tue Jun 2
    expect(beforeAnyService.weeks).toEqual([]);
    expect(beforeAnyService.weeklyStats).toEqual([]);
    expect(beforeAnyService.monthlyStats).toEqual([]);
    expect(beforeAnyService.avgPerSundayYTD).toBe('—');
    expect(beforeAnyService.avgCurrentMonth).toBe('—');
    expect(beforeAnyService.latestWeek).toBeNull();
    expect(beforeAnyService.latestHeadcount).toBeNull();
  });

  it('called with no arguments at all, still returns a shape the page can render', () => {
    const summary = computeReportSummary();
    expect(Array.isArray(summary.weeks)).toBe(true);
    expect(summary.memberCount).toBe(0);
  });
});

describe('computeReportSummary and the REPORTS_START cutoff', () => {
  it('is the documented start date', () => {
    expect(REPORTS_START).toBe('2026-06-01');
  });

  it('drops scheduled Sundays before the cutoff', () => {
    const summary = computeReportSummary({ members: MEMBERS, records: RECORDS }, NOW);
    // 2026 has Sundays from Jan 4 onward, but nothing before the June cutoff
    // is reported.
    expect(summary.weeks.every((w) => w >= REPORTS_START)).toBe(true);
    expect(summary.weeks).not.toContain('2025-12-29');
    expect(summary.weeks).not.toContain('2026-05-25');
  });

  it('drops a check-in from before the cutoff even though the member is real', () => {
    const summary = computeReportSummary({ members: MEMBERS, records: RECORDS }, NOW);
    const total = summary.weeklyStats.reduce((sum, s) => sum + s.checkedIn, 0);
    expect(total).toBe(6); // Dee's May check-in is not among them
  });

  it('drops a headcount recorded before the cutoff', () => {
    const summary = computeReportSummary(
      { members: MEMBERS, records: [], headcounts: { '2026-05-25': { count: 99 } } },
      NOW,
    );
    expect(summary.weeks).not.toContain('2026-05-25');
  });

  it('keeps an off-schedule week that carries data, once it is past and after the cutoff', () => {
    // A moved service on a Wednesday, imported with its own Monday key.
    const summary = computeReportSummary(
      {
        members: MEMBERS,
        records: [...RECORDS, { weekStart: '2026-06-03', email: 'cy@example.org' }],
        headcounts: HEADCOUNTS,
      },
      NOW,
    );
    expect(summary.weeks).toContain('2026-06-03');
    // Sorted in with the scheduled weeks rather than appended at the end.
    expect(summary.weeks).toEqual(
      ['2026-06-01', '2026-06-03', '2026-06-08', '2026-06-15', '2026-06-22'],
    );
  });

  it('does not report an off-schedule week whose service has not happened yet', () => {
    const summary = computeReportSummary(
      { members: MEMBERS, records: [{ weekStart: '2026-06-29', email: 'ann@example.org' }] },
      NOW, // Mon Jun 29 — that week's Sunday, Jul 5, is still ahead
    );
    expect(summary.weeks).not.toContain('2026-06-29');
  });
});

describe('excluded Sundays (the retreat weekend)', () => {
  // Sep 6, 2026 (weekStart 2026-08-31) is the annual church retreat: almost
  // nobody checks in at the building, so counting it drags the September and
  // YTD averages down for a reason that has nothing to do with the roster.
  // It still has to appear week by week — it happened.
  const MEMBERS_4 = [
    { email: 'a@x.org' }, { email: 'b@x.org' }, { email: 'c@x.org' }, { email: 'd@x.org' },
  ];
  const SEPT_RECORDS = [
    // Aug 30 (2026-08-24) — 4 in
    ...['a', 'b', 'c', 'd'].map((n) => ({ weekStart: '2026-08-24', email: `${n}@x.org` })),
    // Sep 6 (2026-08-31) — retreat, 1 in
    { weekStart: '2026-08-31', email: 'a@x.org' },
    // Sep 13 (2026-09-07) — 4 in
    ...['a', 'b', 'c', 'd'].map((n) => ({ weekStart: '2026-09-07', email: `${n}@x.org` })),
  ];
  const HEADCOUNTS_SEPT = {
    '2026-08-24': { count: 10 },
    '2026-08-31': { count: 2 },
    '2026-09-07': { count: 10 },
  };
  const NOW_SEPT = new Date(2026, 8, 13, 12, 0, 0); // Sunday Sep 13, 2026
  const summary = computeReportSummary(
    { members: MEMBERS_4, records: SEPT_RECORDS, headcounts: HEADCOUNTS_SEPT },
    NOW_SEPT,
  );

  it('still lists the retreat Sunday with its real count', () => {
    const week = summary.weeklyStats.find((s) => s.weekStart === '2026-08-31');
    expect(week.checkedIn).toBe(1);
    expect(week.excluded).toBe(true);
    expect(week.note).toMatch(/retreat/i);
  });

  it('leaves it out of the September rollup entirely', () => {
    const sept = summary.monthlyStats.find((s) => s.key === '2026-09');
    // Sep 6 and Sep 13 fall in September; only Sep 13 is counted.
    expect(sept.sundayCount).toBe(1);
    expect(sept.excludedCount).toBe(1);
    expect(sept.totalCheckins).toBe(4);
    expect(sept.avgPerSunday).toBe('4.0');
    expect(sept.avgPresentPerSunday).toBe(10);
  });

  it('leaves it out of the current-month and YTD averages', () => {
    expect(summary.currentMonthWeeks.map((s) => s.weekStart)).toEqual(['2026-09-07']);
    expect(summary.avgCurrentMonth).toBe('4.0');
    expect(summary.avgCurrentMonthTotal).toBe('10.0');
    expect(summary.countedWeeklyStats.some((s) => s.weekStart === '2026-08-31')).toBe(false);
    // The counted Sundays from Jun 1 on all have 0 or 4 check-ins; the retreat's
    // single check-in never enters the divisor or the numerator.
    const counted = summary.countedWeeklyStats;
    const expected = (counted.reduce((sum, s) => sum + s.checkedIn, 0) / counted.length).toFixed(1);
    expect(summary.avgPerSundayYTD).toBe(expected);
    expect(counted.every((s) => s.checkedIn !== 1)).toBe(true);
  });
});
