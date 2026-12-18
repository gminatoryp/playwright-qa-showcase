// firestore.rules → match /automation_reports/{reportId}
//
// This collection feeds the dashboard's Automation tab. It once had no rule at
// all, so the default deny applied and every read from the page was rejected —
// the tab fell back to empty localStorage and looked like the suite had never
// run. Writes come from the GitHub Actions job through the Admin SDK, which
// bypasses rules entirely, so no client — not even an admin — may write here.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs,
  dbAs, dbAnon, dbAsStranger, assertFails, assertSucceeds,
  ROLES, STAFF_READ_ROLES, NON_STAFF_READ_ROLES,
} from './helpers.js';

const REPORT = 'automation_reports/2026-08-24T00-00-00Z';

const report = {
  runAt: 1756000000000,
  total: 200,
  passed: 200,
  failed: 0,
  grade: 'PASS',
  categories: { security: 60, checkinFlow: 80, reports: 60 },
};

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, { [REPORT]: report });
});

describe('automation_reports: manager+ may read', () => {
  it.each(STAFF_READ_ROLES)('lets the %s role read the latest run and its totals', async (role) => {
    const snap = await assertSucceeds(dbAs(env, role).doc(REPORT).get());
    expect(snap.data().total).toBe(200);
  });

  it.each(STAFF_READ_ROLES)('lets the %s role query the run history for the trend chart', async (role) => {
    const snap = await assertSucceeds(dbAs(env, role).collection('automation_reports').get());
    expect(snap.size).toBe(1);
  });

  it.each(NON_STAFF_READ_ROLES)('refuses the %s role reading a run report', async (role) => {
    await assertFails(dbAs(env, role).doc(REPORT).get());
  });

  it('refuses an unauthenticated read', async () => {
    await assertFails(dbAnon(env).doc(REPORT).get());
  });

  it('refuses a signed-in caller with no role document', async () => {
    await assertFails(dbAsStranger(env).doc(REPORT).get());
  });
});

describe('automation_reports: no client may write, admin included', () => {
  it.each(ROLES)('refuses the %s role publishing a run report', async (role) => {
    await assertFails(dbAs(env, role).doc('automation_reports/forged').set(report));
  });

  it.each(ROLES)('refuses the %s role editing a run report', async (role) => {
    await assertFails(dbAs(env, role).doc(REPORT).update({ grade: 'PASS', failed: 0 }));
  });

  it.each(ROLES)('refuses the %s role deleting a run report', async (role) => {
    await assertFails(dbAs(env, role).doc(REPORT).delete());
  });

  it('refuses an unauthenticated write', async () => {
    await assertFails(dbAnon(env).doc('automation_reports/forged').set(report));
  });
});
