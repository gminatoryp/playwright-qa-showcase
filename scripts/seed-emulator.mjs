// Seeds the Firebase emulators with the deterministic fixtures in
// e2e/support/fixture-data.js: a login for each of the nine roles, a roster,
// Sunday and ICF attendance with known weekly totals, head counts, slides,
// schools, an automation report, and valid QR tokens for both programs.
//
// The numbers live in fixture-data.js rather than here, because the specs
// import the same module to build their expectations — seeding "3 check-ins
// last Sunday" and asserting "3" must never be two independent literals.
//
// Writes e2e/.emulator-fixtures.json for the Playwright specs to read.
//
// Expects the emulator env vars (the e2e runner sets these):
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
//   FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
//   GCLOUD_PROJECT=demo-ibc-test
import admin from 'firebase-admin';
import { randomBytes } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import {
  ymd, weekStartOf, weekStartBack, reportWeek, sundayOf, sundayNoonMillis, recordId,
  ROLES, SEED_PASSWORD, MEMBERS, ICF_PEOPLE, ICF_SCHOOLS,
  RECORD_PLAN, ICF_RECORD_PLAN, HEADCOUNTS, SLIDE_CONTENT, ANNOUNCEMENTS_CONTENT,
  SEED_PHOTO, PHOTOED_ICF_PERSON, AUTOMATION_REPORT,
} from '../e2e/support/fixture-data.js';

const PROJECT = process.env.GCLOUD_PROJECT || 'demo-ibc-test';

// Hard guard. This script deletes collections wholesale; running it against a
// real project would wipe a live roster. A "demo-" project id cannot reach
// Firebase at all, and FIRESTORE_EMULATOR_HOST is only ever set by the runner.
if (!process.env.FIRESTORE_EMULATOR_HOST || !PROJECT.startsWith('demo-')) {
  console.error('✖ Refusing to seed: this script only runs against the local emulator.');
  console.error(`  FIRESTORE_EMULATOR_HOST=${process.env.FIRESTORE_EMULATOR_HOST ?? '(unset)'} GCLOUD_PROJECT=${PROJECT}`);
  process.exit(1);
}

admin.initializeApp({ projectId: PROJECT });
const db = admin.firestore();
const auth = admin.auth();

const COLLECTIONS = [
  'tokens', 'config', 'members', 'former_members', 'records', 'icf_records',
  'icf_photos', 'icf_archived', 'icf_contacts', 'activityLog', 'icf_activityLog', 'headcount',
  'automation_reports', 'users',
];

// Auth users are cleared by listing rather than by known uid: an earlier seed
// (or a spec that created an account) may hold one of these emails under a
// different uid, and createUser then fails with email-already-exists.
async function clearAuth() {
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    if (page.users.length) await auth.deleteUsers(page.users.map((u) => u.uid));
    pageToken = page.pageToken;
  } while (pageToken);
}

async function clearAll() {
  for (const name of COLLECTIONS) {
    const snap = await db.collection(name).get();
    while (snap.docs.length) {
      const batch = db.batch();
      snap.docs.splice(0, 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }
}

// ── Tokens ────────────────────────────────────────────────────
const now = new Date();
const weekStart = weekStartOf(now);

// Mirrors tokenUtils.generateToken, including the two weekend fields.
//
// rotatedForWeek matters more than it looks. The dashboard rotates the QR once
// per weekend — on a Saturday or Sunday after 6am it regenerates any token
// whose rotatedForWeek is not the current week — so a token seeded with null
// gets replaced the moment an admin signs in. On a weekend that quietly
// invalidated the fake-camera videos, which are captured from the token that
// was just seeded, and the camera specs then scanned a code for a session that
// no longer existed. Stamping it the way generateToken would is what makes the
// seeded token stable for the length of a run.
function tokenFor(weekStartKey, { endOffsetDays, program, sessionId = randomBytes(16).toString('hex') }) {
  const [y, m, d] = weekStartKey.split('-').map(Number);
  const end = new Date(y, m - 1, d);
  end.setDate(end.getDate() + endOffsetDays);
  end.setHours(23, 59, 59, 999);
  const dow = now.getDay(); // 0=Sun … 6=Sat
  return {
    sessionId,
    weekStart: weekStartKey,
    expires: end.getTime(),
    createdAt: now.getTime(),
    sundayDate: dow === 0 ? ymd(now) : null,
    rotatedForWeek: dow === 6 || dow === 0 ? weekStartKey : null,
    // The seeded QR is what the camera specs actually scan, so it has to carry
    // the programme stamp the pages check — otherwise those specs exercise the
    // pre-stamp path and prove nothing about the refusal.
    program,
  };
}

// Both tokens expire at the end of Sunday (Monday + 6): ICF meets Sunday too,
// so they run to the same deadline off the same week. They stay two separate
// documents — tokens/current and tokens/icf_current — and two distinct codes.
const token = tokenFor(weekStart, { endOffsetDays: 6, program: 'sunday' });
const icfToken = tokenFor(weekStart, { endOffsetDays: 6, program: 'icf' });

// Tokens the specs need but that must never be the live one. An expired token
// (last week's, already past), and a well-formed token for a week that is not
// the current one — the app validates by expiry, so these fail differently.
const expiredToken = tokenFor(weekStartBack(1), { endOffsetDays: 6, program: 'sunday' });
const wrongWeekToken = { ...token, weekStart: weekStartBack(2), sessionId: randomBytes(16).toString('hex') };

const encode = (t) => encodeURIComponent(Buffer.from(JSON.stringify(t)).toString('base64'));
const checkinUrlFor = (t) => `/#/checkin?token=${encode(t)}`;
const icfCheckinUrlFor = (t) => `/#/checkin-icf?token=${encode(t)}`;

// ── Fixture sets ──────────────────────────────────────────────
// Which groups of fixtures to seed, as `--only=records,icf` or SEED_SETS=...
// Default is everything, which is what the runner always uses — the selection
// exists so a developer iterating on one spec can reseed in a fraction of the
// time rather than waiting for the whole corpus.
//
// The base (config, tokens, members, auth users) is always seeded: nothing can
// sign in or check in without it, and the optional sets below hang off it.
const OPTIONAL_SETS = ['records', 'icf', 'headcount', 'automation'];
const requested = (
  process.argv.find((a) => a.startsWith('--only='))?.slice('--only='.length)
  ?? process.env.SEED_SETS
  ?? ''
).split(',').map((x) => x.trim()).filter(Boolean);

const unknown = requested.filter((r) => !OPTIONAL_SETS.includes(r));
if (unknown.length) {
  console.error(`Unknown fixture set(s): ${unknown.join(', ')}`);
  console.error(`Available: ${OPTIONAL_SETS.join(', ')} (omit to seed all)`);
  process.exit(1);
}
/** True when `set` should be seeded — everything, unless a subset was asked for. */
const wants = (set) => requested.length === 0 || requested.includes(set);

async function main() {
  await clearAll();
  await clearAuth();

  // ── Config ──────────────────────────────────────────────────
  // Geofence off and no Sunday restriction: the permissive baseline. Specs that
  // test either rule set the config themselves and put it back afterwards.
  await db.doc('config/geofence').set({ enabled: false, sundayOnly: false, lat: null, lon: null, radiusMiles: null });
  await db.doc('config/icfSchools').set({ schools: ICF_SCHOOLS, updatedAt: Date.now() });
  await db.doc('config/slideContent').set(SLIDE_CONTENT);
  await db.doc('config/announcementsSlide').set(ANNOUNCEMENTS_CONTENT);
  // This Sunday's songs (public-domain hymns), so #/songs and the check-in
  // success screen have something to show.
  await db.doc('config/songs').set({
    date: 'November 8, 2026',
    songs: [
      { title: 'Crown Him With Many Crowns', sections: [
        { label: 'Verse 1', lines: ['Crown Him with many crowns', 'The Lamb upon His throne', 'Hark how the heavenly anthem drowns', 'All music but its own'] },
        { label: 'Verse 2', lines: ['Crown Him the Lord of life', "Who triumphed o'er the grave"] },
      ] },
      { title: 'All Creatures of Our God and King', sections: [
        { label: 'Verse 1', lines: ['All creatures of our God and King', 'Lift up your voice and with us sing', 'Oh praise Him', 'Alleluia'] },
      ] },
      { title: 'Be Thou My Vision', sections: [
        { label: 'Verse 1', lines: ['Be Thou my vision', 'O Lord of my heart', 'Naught be all else to me', 'Save that Thou art'] },
      ] },
    ],
    sermon: { title: 'Grace Alone', passage: 'Ephesians 2:1-10' },
    updatedAt: Date.now(),
  });

  // ── Tokens ──────────────────────────────────────────────────
  await db.doc('tokens/current').set(token);
  await db.doc('tokens/icf_current').set(icfToken);

  // ── Members ─────────────────────────────────────────────────
  // Deterministic doc IDs so a spec can address a member row without querying.
  const memberIds = [];
  for (const [i, m] of MEMBERS.entries()) {
    const id = `seed-member-${i}`;
    memberIds.push(id);
    await db.doc(`members/${id}`).set({
      ...m,
      firstNameLower: m.firstName.toLowerCase(),
      lastNameLower: m.lastName.toLowerCase(),
    });
  }
  // The ICF attendees are on the roster too, so the member/non-member split in
  // the ICF reports has something to resolve against.
  for (const [i, p] of ICF_PEOPLE.entries()) {
    await db.doc(`members/seed-icf-member-${i}`).set({
      firstName: p.firstName, lastName: p.lastName, email: p.email,
      firstNameLower: p.firstName.toLowerCase(), lastNameLower: p.lastName.toLowerCase(),
    });
  }

if (wants('records')) {
    // ── Sunday attendance ───────────────────────────────────────
    for (const { weeksBack, attendees } of RECORD_PLAN) {
      const ws = reportWeek(weeksBack);
      const ts = sundayNoonMillis(ws);
      for (const idx of attendees) {
        const m = MEMBERS[idx];
        await db.doc(`records/${recordId(`seed-session-${ws}`, m.email)}`).set({
          sessionId: `seed-session-${ws}`,
          weekStart: ws,
          firstName: m.firstName,
          lastName: m.lastName,
          email: m.email,
          timestamp: ts,
        });
      }
    }
  }

  if (wants('icf')) {
    // ── ICF attendance ──────────────────────────────────────────
    for (const { weeksBack, attendees } of ICF_RECORD_PLAN) {
      const ws = reportWeek(weeksBack);
      const ts = sundayNoonMillis(ws);
      for (const idx of attendees) {
        const p = ICF_PEOPLE[idx];
        const safe = p.email.replace(/@/g, '_at_').replace(/\./g, '_dot_');
        await db.doc(`icf_records/seed-icf-${ws}__${safe}`).set({
          firstName: p.firstName, lastName: p.lastName, email: p.email,
          school: p.school, isMember: p.isMember, phone: null,
          sessionId: `seed-icf-${ws}`, weekStart: ws, date: ymd(sundayOf(ws)),
          timestamp: ts, manualEntry: false,
        });
      }
    }

    // One attendee has a photo so the attendance table renders both a face and
    // initials-only rows.
    await db.doc(`icf_photos/${PHOTOED_ICF_PERSON.email.toLowerCase()}`).set({ photo: SEED_PHOTO, updatedAt: Date.now() });
  }

  if (wants('headcount')) {
    // ── Head counts ─────────────────────────────────────────────
    for (const { weeksBack, count, note = '' } of HEADCOUNTS) {
      const ws = reportWeek(weeksBack);
      await db.doc(`headcount/${ws}`).set({ weekStart: ws, count, note, recordedBy: 'seed', updatedAt: Date.now() });
    }
  }

  if (wants('automation')) {
    // ── Automation report ───────────────────────────────────────
    // The Automation tab reads the newest document in this collection. Category
    // counts sum to totalTests on purpose: a spec asserts that invariant.
    // The shape AutomationTab.normalizeRun reads: per-category counts live under
    // `results`, keyed by the CATEGORIES list in that file. The per-category
    // totals add up to totalTests on purpose — a spec asserts that invariant,
    // because a matrix that accounts for fewer tests than the run reports is
    // exactly the failure this dashboard is meant to make visible.
    await db.collection('automation_reports').doc('seed-report').set({
      timestamp: Date.now(),
      status: 'PASS',
      totalTests: AUTOMATION_REPORT.total,
      passedTests: AUTOMATION_REPORT.total,
      failedTests: 0,
      successRate: 100,
      results: AUTOMATION_REPORT.results,
    });
  }

    // ── Auth users + role docs ──────────────────────────────────
  for (const u of ROLES) {
    await auth.createUser({ uid: u.uid, email: u.email, password: SEED_PASSWORD });
    await db.doc(`users/${u.uid}`).set({
      email: u.email, role: u.role, createdAt: Date.now(), createdBy: 'seed',
    });
  }

  const fixtures = {
    weekStart,
    // Back-compat keys the original emulator/walkthrough specs read.
    checkinUrl: checkinUrlFor(token),
    icfCheckinUrl: icfCheckinUrlFor(icfToken),
    member: MEMBERS[0],
    icfPeople: ICF_PEOPLE,
    admin: { email: 'admin@test.local', password: SEED_PASSWORD },
    icf: { email: 'icf@test.local', password: SEED_PASSWORD },
    // Tokens and the URLs built from them, for the token-validity specs.
    token,
    icfToken,
    expiredToken,
    wrongWeekToken,
    urls: {
      valid: checkinUrlFor(token),
      expired: checkinUrlFor(expiredToken),
      wrongWeek: checkinUrlFor(wrongWeekToken),
      icfValid: icfCheckinUrlFor(icfToken),
      icfExpired: icfCheckinUrlFor(tokenFor(weekStartBack(1), { endOffsetDays: 6, program: 'icf' })),
    },
    memberIds,
    password: SEED_PASSWORD,
  };
  mkdirSync('e2e', { recursive: true });
  writeFileSync('e2e/.emulator-fixtures.json', JSON.stringify(fixtures, null, 2));
  console.log(`Seeded emulator (week ${weekStart}). Fixtures written to e2e/.emulator-fixtures.json`);
}

main().then(() => process.exit(0)).catch((err) => { console.error(err); process.exit(1); });
