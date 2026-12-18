#!/usr/bin/env node
/**
 * Checks computeReportSummary() against hand-worked numbers.
 *
 * The emailed report and the Reports page both read from this function, so a
 * mistake here sends elders wrong figures. Run with:  node scripts/test-report-summary.mjs
 */
import assert from 'node:assert/strict';
import { computeReportSummary, getAllSundayWeekStarts, getSundayDate, REPORTS_START }
  from '../src/attendance/weeks.js';

let failures = 0;
function check(name, fn) {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failures++; console.error(`  FAIL ${name}\n       ${err.message}`); }
}

// A fixed "now" so the suite does not drift with the calendar.
const NOW = new Date(2026, 7, 26, 12, 0, 0); // Wed 26 Aug 2026, local noon

const weeks = getAllSundayWeekStarts(NOW).filter((w) => w >= REPORTS_START);
const [w1, w2, w3] = weeks.slice(-3); // three most recent Sundays

const members = [
  { email: 'ada@x.org' }, { email: 'ben@x.org' },
  { email: 'cleo@x.org' }, { email: 'dev@x.org' },
];

const records = [
  // w1: ada, ben  → 2 unique
  { weekStart: w1, email: 'ada@x.org' },
  { weekStart: w1, email: 'ben@x.org' },
  // w2: ada twice (one attender), cleo → 2 unique
  { weekStart: w2, email: 'ada@x.org' },
  { weekStart: w2, email: 'ada@x.org' },
  { weekStart: w2, email: 'cleo@x.org' },
  // w3: ada only → 1 unique
  { weekStart: w3, email: 'ada@x.org' },
];

const headcounts = { [w1]: { count: 10 }, [w3]: { count: 20 } }; // w2 deliberately missing

const s = computeReportSummary({ members, records, headcounts }, NOW);
const byWeek = Object.fromEntries(s.weeklyStats.map((x) => [x.weekStart, x]));

console.log(`\ncomputeReportSummary  (weeks ${w1} → ${w3})\n`);

check('counts each person once per week', () => {
  assert.equal(byWeek[w2].checkedIn, 2, 'ada checked in twice on w2; that is one attender');
});

check('weekly counts are the unique-email totals', () => {
  assert.equal(byWeek[w1].checkedIn, 2);
  assert.equal(byWeek[w3].checkedIn, 1);
});

check('percent of members uses the roster size', () => {
  assert.equal(byWeek[w1].pct, 50);  // 2 of 4
  assert.equal(byWeek[w3].pct, 25);  // 1 of 4
});

check('a missing head count reads as null, not zero', () => {
  assert.equal(byWeek[w2].totalPresent, null);
  assert.equal(byWeek[w2].ofTotalPct, null);
  assert.equal(byWeek[w1].totalPresent, 10);
});

check('share of total present is checked-in over head count', () => {
  assert.equal(byWeek[w1].ofTotalPct, 20); // 2 of 10
  assert.equal(byWeek[w3].ofTotalPct, 5);  // 1 of 20
});

check('latest Sunday is the most recent elapsed week', () => {
  assert.equal(s.latestWeek.weekStart, w3);
  assert.equal(s.latestHeadcount, 20);
});

check('active members are those who ever attended', () => {
  assert.equal(s.activeMembers, 3);   // ada, ben, cleo — not dev
  assert.equal(s.neverAttended, 1);
  assert.equal(s.activePct, 75);
});

check('the year average divides by every elapsed Sunday, not just attended ones', () => {
  const total = s.pastWeeklyStats.reduce((a, x) => a + x.checkedIn, 0);
  assert.equal(total, 5, 'only the five unique check-ins above');
  assert.equal(s.avgPerSundayYTD, (5 / s.pastWeeklyStats.length).toFixed(1));
});

check('the month average only averages head counts that exist', () => {
  // w1/w3 carry counts, w2 does not — the mean must be over 2 Sundays, not 3.
  const inMonth = s.currentMonthHeadcountWeeks.map((x) => x.weekStart);
  const expected = [w1, w2, w3].filter((w) => headcounts[w] && inMonth.includes(w));
  assert.deepEqual(inMonth, expected);
  if (inMonth.length) {
    const mean = inMonth.reduce((a, w) => a + headcounts[w].count, 0) / inMonth.length;
    assert.equal(s.avgCurrentMonthTotal, mean.toFixed(1));
  }
});

check('an empty roster does not divide by zero', () => {
  const empty = computeReportSummary({ members: [], records: [], headcounts: {} }, NOW);
  assert.equal(empty.activePct, 0);
  assert.equal(empty.memberCount, 0);
  assert.ok(Array.isArray(empty.weeklyStats));
});

check('weeks land on Sundays', () => {
  for (const w of s.weeks.slice(-5)) assert.equal(getSundayDate(w).getDay(), 0, `${w} is not a Sunday`);
});

check('monthly totals equal the sum of their weeks', () => {
  for (const m of s.monthlyStats) {
    const sum = s.weeklyStats
      .filter((x) => m.label === getSundayDate(x.weekStart).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }))
      .reduce((a, x) => a + x.checkedIn, 0);
    assert.equal(m.totalCheckins, sum, `${m.label}: rollup ${m.totalCheckins} vs weeks ${sum}`);
  }
});

console.log(failures ? `\n${failures} failing\n` : '\nAll checks passed.\n');
process.exit(failures ? 1 : 0);
