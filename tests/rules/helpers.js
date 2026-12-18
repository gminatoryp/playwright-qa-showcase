// Shared harness for the Firestore security-rules tests.
//
// These run against the *rules* — not the app — by driving the Firestore
// emulator through @firebase/rules-unit-testing with firestore.rules loaded
// verbatim. Nothing here touches production: the guard below refuses to run
// unless the emulator env var is set and the project is a throwaway "demo-"
// project, which the emulator serves fully offline.
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';

export { assertFails, assertSucceeds };

export const PROJECT_ID = 'demo-ibc-test';

// The ten roles TABS_BY_ROLE in AdminDashboard.jsx knows about. Every rule
// test that varies by caller iterates this list so a new role can never be
// added without a rules test having an opinion about it.
export const ROLES = [
  'admin',
  'elder',
  'manager',
  'counter',
  'slides',
  'display',
  'snacks',
  'icf',
  'user',
  'viewer',
];

// Role groupings as firestore.rules defines them, not as the tab table does.
// isManager() and isCounter() are deliberately broader than the tab sets.
export const MANAGER_ROLES = ['admin', 'manager', 'elder'];
export const COUNTER_ROLES = ['admin', 'manager', 'elder', 'counter'];
export const ICF_STAFF_ROLES = ['admin', 'icf'];
// canWriteRoster() — narrower than isManager(): elder reads the roster but may
// not mutate it.
export const ROSTER_WRITE_ROLES = ['admin', 'manager'];
// canStaffRead() — isManager() plus the read-only viewer.
export const STAFF_READ_ROLES = [...MANAGER_ROLES, 'viewer'];
export const NON_STAFF_READ_ROLES = ROLES.filter((r) => !STAFF_READ_ROLES.includes(r));

export const NON_MANAGER_ROLES = ROLES.filter((r) => !MANAGER_ROLES.includes(r));
export const NON_ROSTER_WRITE_ROLES = ROLES.filter((r) => !ROSTER_WRITE_ROLES.includes(r));
export const NON_COUNTER_ROLES = ROLES.filter((r) => !COUNTER_ROLES.includes(r));
export const NON_ICF_STAFF_ROLES = ROLES.filter((r) => !ICF_STAFF_ROLES.includes(r));
export const NON_ADMIN_ROLES = ROLES.filter((r) => r !== 'admin');

// The protected account: users/{uid} rules single it out by email so one admin
// cannot lock the owner out of their own dashboard.
export const OWNER_EMAIL = 'owner@example.com';
export const OWNER_UID = 'uid-owner-admin';

// A signed-in caller with no users/{uid} document at all. userRole() returns
// null for them, which exercises the exists() branch of the role helpers.
export const STRANGER_UID = 'uid-no-role-doc';
export const STRANGER_EMAIL = 'stranger@test.local';

export const uidFor = (role) => `uid-${role}`;
export const emailFor = (role) => `${role}@test.local`;

function emulatorTarget() {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) {
    throw new Error(
      'FIRESTORE_EMULATOR_HOST is not set. Rules tests must run inside the ' +
        'Firestore emulator — use `npm run test:rules`, never a bare vitest run.'
    );
  }
  const [hostname, port] = host.split(':');
  return { host: hostname, port: Number(port) };
}

let envPromise = null;

/**
 * One RulesTestEnvironment per test file, with firestore.rules loaded from disk
 * so the tests can never drift from the deployed rules.
 */
export function getTestEnv() {
  if (!envPromise) {
    const { host, port } = emulatorTarget();
    const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
    envPromise = initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules, host, port },
    });
  }
  return envPromise;
}

export async function teardownTestEnv() {
  if (!envPromise) return;
  const env = await envPromise;
  envPromise = null;
  await env.cleanup();
}

/**
 * Wipe Firestore and re-seed the users/{uid} role documents the rules read
 * through userRole(). Every test starts from exactly this state.
 */
export async function resetAndSeedRoles(env) {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await Promise.all([
      ...ROLES.map((role) =>
        db.doc(`users/${uidFor(role)}`).set({
          email: emailFor(role),
          role,
          createdAt: 1700000000000,
          createdBy: 'rules-test-seed',
        })
      ),
      db.doc(`users/${OWNER_UID}`).set({
        email: OWNER_EMAIL,
        role: 'admin',
        createdAt: 1700000000000,
        createdBy: 'rules-test-seed',
      }),
    ]);
  });
}

/** Write fixture documents with the rules switched off. */
export async function seedDocs(env, docs) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await Promise.all(Object.entries(docs).map(([path, data]) => db.doc(path).set(data)));
  });
}

/** Read a document back with the rules switched off, to assert a write landed. */
export async function readDocAsAdminSdk(env, path) {
  let snap;
  await env.withSecurityRulesDisabled(async (ctx) => {
    snap = await ctx.firestore().doc(path).get();
  });
  return snap.exists ? snap.data() : null;
}

export const dbAs = (env, role) =>
  env
    .authenticatedContext(uidFor(role), { email: emailFor(role), email_verified: true })
    .firestore();

export const dbAsOwner = (env) =>
  env.authenticatedContext(OWNER_UID, { email: OWNER_EMAIL, email_verified: true }).firestore();

export const dbAsStranger = (env) =>
  env
    .authenticatedContext(STRANGER_UID, { email: STRANGER_EMAIL, email_verified: true })
    .firestore();

export const dbAnon = (env) => env.unauthenticatedContext().firestore();

// ── Fixture payloads that mirror what the app actually writes ──────────────

export const validMember = (over = {}) => ({
  firstName: 'Test',
  lastName: 'Member',
  email: 'test.member@example.com',
  firstNameLower: 'test',
  lastNameLower: 'member',
  ...over,
});

// Shape written by storage.addRecord().
export const validRecord = (over = {}) => ({
  sessionId: 'session-abc',
  weekStart: '2026-08-24',
  firstName: 'Test',
  lastName: 'Member',
  email: 'test.member@example.com',
  timestamp: 1756000000000,
  ...over,
});

// ICF records carry no timestamp — that difference is asserted, not assumed.
export const validIcfRecord = (over = {}) => ({
  sessionId: 'icf-session-abc',
  weekStart: '2026-08-24',
  firstName: 'Grace',
  lastName: 'Kim',
  email: 'grace.kim@example.com',
  school: 'UCLA',
  isMember: true,
  ...over,
});

// Shape written by storage.logActivity().
export const validLogEntry = (over = {}) => ({
  action: 'checkin_blocked',
  details: 'Outside geofence by 0.8 miles',
  performedBy: 'test.member@example.com',
  timestamp: 1756000000000,
  ...over,
});

// A 1x1 JPEG data URL, well under the 150k-character ceiling in the rules.
export const TINY_JPEG =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsL' +
  'DBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAAB' +
  'AAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';

export const validPhoto = (over = {}) => ({
  photo: TINY_JPEG,
  updatedAt: 1756000000000,
  ...over,
});

/** A data-URL JPEG string of exactly `size` characters, for the 150k boundary. */
export function jpegOfLength(size) {
  const prefix = 'data:image/jpeg;base64,';
  return prefix + 'A'.repeat(size - prefix.length);
}

export const stringOfLength = (n) => 'x'.repeat(n);
