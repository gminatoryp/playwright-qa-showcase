// Deterministic fixture data, shared by the seeder (scripts/seed-emulator.mjs)
// and by the specs that assert against it.
//
// The point of putting it here rather than in the seeder is that a test may
// never hard-code a number the seeder produced. Both sides import the same
// constants, so "3 check-ins on the most recent Sunday" is one fact in one
// place — change the fixture and the expectation moves with it.
//
// Every date is derived from LOCAL calendar components, the same way
// tokenUtils.getWeekStart does it. Deriving them from toISOString() would put
// the fixtures a day off from the app's own week keys east of Greenwich, which
// is the exact bug the unit suite already pins down.

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Local YYYY-MM-DD for the Monday of the given date's week. */
export function weekStartOf(date = new Date()) {
  const d = new Date(date);
  const day = d.getDay();
  d.setDate(d.getDate() - day + (day === 0 ? -6 : 1));
  d.setHours(0, 0, 0, 0);
  return ymd(d);
}

/** The Monday `n` weeks before the given week's Monday. */
export function weekStartBack(n, from = new Date()) {
  const [y, m, d] = weekStartOf(from).split('-').map(Number);
  const monday = new Date(y, m - 1, d);
  monday.setDate(monday.getDate() - 7 * n);
  return ymd(monday);
}

/**
 * The week key (Monday) of the most recent Sunday that has already happened.
 *
 * Reports deliberately leave out a Sunday that has not arrived yet — a service
 * in the future is not a service with nobody at it. So attendance fixtures have
 * to hang off the last Sunday that actually occurred, not off today's calendar
 * week: seeded against the current week from a Saturday, every record lands on
 * tomorrow's service and the report is right to ignore all of it.
 */
export function lastSundayWeekStart(from = new Date()) {
  const sunday = new Date(from);
  sunday.setDate(sunday.getDate() - sunday.getDay()); // back to this week's Sunday
  sunday.setHours(0, 0, 0, 0);
  if (sunday > from) sunday.setDate(sunday.getDate() - 7);
  const monday = new Date(sunday);
  monday.setDate(monday.getDate() - 6); // that Sunday closes the week starting here
  return ymd(monday);
}

/** `n` weeks before the most recent past Sunday's week. */
export function reportWeek(n = 0, from = new Date()) {
  const [y, m, d] = lastSundayWeekStart(from).split('-').map(Number);
  const monday = new Date(y, m - 1, d);
  monday.setDate(monday.getDate() - 7 * n);
  return ymd(monday);
}

/** The Sunday that closes the week beginning at `weekStart` (Monday + 6). */
export function sundayOf(weekStart) {
  const [y, m, d] = weekStart.split('-').map(Number);
  const s = new Date(y, m - 1, d);
  s.setDate(s.getDate() + 6);
  return s;
}

/** Midday on that week's Sunday — a timestamp inside the check-in window. */
export function sundayNoonMillis(weekStart) {
  const s = sundayOf(weekStart);
  s.setHours(12, 0, 0, 0);
  return s.getTime();
}

/** The doc ID storage.addRecord derives for a session + email. */
export function recordId(sessionId, email) {
  return `${sessionId}__${email.replace(/@/g, '_at_').replace(/\./g, '_dot_')}`;
}

// ── Roles ─────────────────────────────────────────────────────
// One login per role in TABS_BY_ROLE. The tab expectations live with the role
// so a spec can walk this table instead of restating the dashboard's config.
export const ROLES = [
  { role: 'admin',   uid: 'seed-uid-admin',   email: 'admin@test.local',   tabs: ['Home', 'Automation', 'Head Count', 'Members', 'Reports', 'Announcements', 'Feedback', 'Settings', 'ICF'] },
  { role: 'elder',   uid: 'seed-uid-elder',   email: 'elder@test.local',   tabs: ['Member Status', 'Reports', 'Feedback'] },
  { role: 'manager', uid: 'seed-uid-manager', email: 'manager@test.local', tabs: ['Home', 'Automation', 'Members', 'Reports', 'Feedback'] },
  { role: 'counter', uid: 'seed-uid-counter', email: 'counter@test.local', tabs: ['Home', 'Head Count', 'Reports'] },
  { role: 'slides',  uid: 'seed-uid-slides',  email: 'slides@test.local',  tabs: ['Home', 'Announcements'] },
  // The display role's nav is suppressed entirely (AdminDashboard renders the
  // tab bar only when role !== 'display'), so its tab set is empty on screen
  // even though TABS_BY_ROLE gives it 'qr'.
  { role: 'display', uid: 'seed-uid-display', email: 'display@test.local', tabs: [] },
  { role: 'snacks',  uid: 'seed-uid-snacks',  email: 'snacks@test.local',  tabs: ['Reports'] },
  { role: 'icf',     uid: 'seed-uid-icf',     email: 'icf@test.local',     tabs: ['ICF'] },
  { role: 'user',    uid: 'seed-uid-user',    email: 'user@test.local',    tabs: ['Member Status'] },
];

export const SEED_PASSWORD = 'test1234';

/** The email of the account firestore.rules singles out as the owner. */
export const OWNER_EMAIL = 'owner@example.com';

// ── Members ───────────────────────────────────────────────────
// Names chosen to exercise the matching rules rather than to look realistic:
// mixed case, a leading/trailing space in the check-in input, an apostrophe, a
// hyphen, a plus-addressed email, and two people whose emails collapse to the
// same safeEmail once addRecord replaces @ and . (o.brien@x.com vs
// o_brien@x.com would not — but obrien@a.b.com and obrien@a.b.com would; the
// pair below is the real collision shape).
export const MEMBERS = [
  { firstName: 'Test',    lastName: 'Member',   email: 'test.member@example.com' },
  { firstName: 'Ana',     lastName: "O'Brien",  email: 'ana.obrien@example.com' },
  { firstName: 'Jean-Luc', lastName: 'Picard',  email: 'jl.picard@example.com' },
  { firstName: 'Mary',    lastName: 'Smith',    email: 'mary+church@example.com' },
  { firstName: 'Wei',     lastName: 'Zhang',    email: 'wei.zhang@example.com' },
];

/** A member who exists under a different email than people tend to type. */
export const ALT_EMAIL_MEMBER = MEMBERS[4];
export const ALT_EMAIL_TYPED = 'wei.zhang@work.example.com';

/** Someone who is definitely not on the roster. */
export const NON_MEMBER = { firstName: 'Nora', lastName: 'Nobody', email: 'nora.nobody@example.com' };

// ── Sunday attendance records ─────────────────────────────────
// Known totals, asserted by the reports specs. The offsets are report weeks —
// counted back from the most recent Sunday that has already happened, so the
// numbers mean the same thing whichever day the suite runs on:
//   week 0 (most recent past Sunday) → 3 check-ins
//   week 1                           → 2
//   week 2                           → 4
//   week 3                           → 1
// Total across the four seeded weeks = 10.
export const RECORD_PLAN = [
  { weeksBack: 0, attendees: [0, 1, 2] },
  { weeksBack: 1, attendees: [0, 3] },
  { weeksBack: 2, attendees: [0, 1, 2, 3] },
  { weeksBack: 3, attendees: [4] },
];
export const TOTAL_SEEDED_RECORDS = RECORD_PLAN.reduce((n, w) => n + w.attendees.length, 0);

// ── ICF ───────────────────────────────────────────────────────
// One attendee has no email on purpose: addICFRecord has to key them by name,
// and two same-named attendees must not overwrite each other.
export const ICF_PEOPLE = [
  { firstName: 'Grace',  lastName: 'Kim', email: 'grace.kim@example.com',  school: 'UCLA',  isMember: true },
  { firstName: 'Daniel', lastName: 'Cho', email: 'daniel.cho@example.com', school: 'USC',   isMember: false },
  { firstName: 'Hannah', lastName: 'Lee', email: 'hannah.lee@example.com', school: 'UCLA',  isMember: true },
];

// week 0 → 3 attendees (2 members), week 1 → 2 (1 member), week 2 → 3 (2 members).
export const ICF_RECORD_PLAN = [
  { weeksBack: 0, attendees: [0, 1, 2] },
  { weeksBack: 1, attendees: [0, 1] },
  { weeksBack: 2, attendees: [0, 1, 2] },
];
export const TOTAL_SEEDED_ICF_RECORDS = ICF_RECORD_PLAN.reduce((n, w) => n + w.attendees.length, 0);

export const ICF_SCHOOLS = ['UCLA', 'USC', 'Cal State LA', 'Pasadena City College'];

// A 2x2 JPEG. One attendee is seeded with it so the attendance table renders
// both a face and initials-only rows; the app only ever uses it as an <img>
// source, so its content does not matter, only that it is a valid data URL.
export const SEED_PHOTO =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsL'
  + 'DBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAACAAIBAREA/8QAFAAB'
  + 'AAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';

/** The attendee the seeder gives a photo to. */
export const PHOTOED_ICF_PERSON = ICF_PEOPLE[0];

// ── Head count ────────────────────────────────────────────────
// The counts are asserted by the reports specs; the note is not, and is here
// so the Reports tab renders a Sunday note somewhere. It explains the fixture's
// own oddity — 142 in the room against 3 check-ins — which is the shape a real
// note takes: the figure is right, the reason it looks wrong is the story.
export const HEADCOUNTS = [
  { weeksBack: 0, count: 142, note: 'Guest speaker Sunday — the QR slide never went up, so check-ins are far below the head count.' },
  { weeksBack: 1, count: 118 },
];

// ── Geofence reference point ──────────────────────────────────
// A church location and three probes around it: inside, exactly on the radius,
// and well outside. The distances are what geoUtils.getDistanceMiles returns
// for these pairs, so the geofence specs assert the app's own arithmetic.
export const CHURCH = { lat: 34.0522, lon: -118.2437 };
export const GEO_RADIUS_MILES = 0.5;
// ~0.19 mi north of CHURCH.
export const GEO_INSIDE = { lat: 34.0550, lon: -118.2437 };
// ~2.8 mi north — comfortably outside a 0.5 mi radius.
export const GEO_OUTSIDE = { lat: 34.0930, lon: -118.2437 };
// ~350 ft east — inside, and close enough that the message must use feet.
export const GEO_NEAR = { lat: 34.0522, lon: -118.2425 };

// ── Announcements / slides ────────────────────────────────────
// These must match the shape storage.js documents in DEFAULT_SLIDE_CONTENT and
// DEFAULT_ANNOUNCEMENTS_SLIDE_CONTENT — { title, entries: [{ bold, normal, sub }] }.
// The editors render the slide onto a canvas and destructure `entries` without
// a guard, so a config document missing that key throws during render and, with
// no error boundary above it, unmounts the whole dashboard rather than the one
// tab. Seeding the wrong shape here blanks the app.
export const SLIDE_TITLE = 'Seeded Slide Title';
export const SLIDE_CONTENT = {
  title: SLIDE_TITLE,
  entries: [
    { time: '10:30a', bold: 'Seeded Refreshments', normal: ' (Patio)', sub: [] },
    { time: '11:00a', bold: 'Seeded Equip Hour', normal: '', sub: ['Seeded ICF College Group'] },
  ],
};

export const ANNOUNCEMENT_TITLE = 'Seeded Announcement';
export const ANNOUNCEMENTS_CONTENT = {
  title: ANNOUNCEMENT_TITLE,
  entries: [
    { bold: 'Seeded Notice', normal: ' — details here', sub: [] },
  ],
};

// ── Automation report ─────────────────────────────────────────
// One seeded run for the Automation tab. The keys are the CATEGORIES list in
// src/attendance/AutomationTab.jsx, and the per-category test counts add up to
// `total` — the invariant the dashboard exists to surface, and one the specs
// assert rather than assume.
// Deliberately NOT the same total as public/latest-test-result.json (16). The
// DEFECT test about the shipped file distinguishes the two sources by their
// numbers, so they have to differ for it to mean anything.
const AUTOMATION_CATEGORY_TESTS = {
  qrCode: 5,
  navigation: 4,
  performance: 2,
  responsiveDesign: 3,
  errorHandling: 3,
  accessibility: 2,
};

export const AUTOMATION_REPORT = {
  total: Object.values(AUTOMATION_CATEGORY_TESTS).reduce((a, b) => a + b, 0),
  categoryTests: AUTOMATION_CATEGORY_TESTS,
  results: Object.fromEntries(
    Object.entries(AUTOMATION_CATEGORY_TESTS).map(([key, tests]) => [
      key, { tests, passed: tests, status: 'PASS' },
    ]),
  ),
};
