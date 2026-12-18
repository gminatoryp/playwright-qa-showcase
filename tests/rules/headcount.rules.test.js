// firestore.rules → match /headcount/{weekId}
//
// The counter enters a room count per week. Writes are counter+ (which, per
// isCounter(), also means admin, manager and elder); reads are open to any
// signed-in dashboard user because several tabs display the number.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs, readDocAsAdminSdk,
  dbAs, dbAnon, dbAsStranger, assertFails, assertSucceeds,
  ROLES, COUNTER_ROLES, NON_COUNTER_ROLES,
} from './helpers.js';

const WEEK = 'headcount/2026-08-24';

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, { [WEEK]: { count: 142, weekStart: '2026-08-24', updatedAt: 1756000000000 } });
});

describe('headcount: any signed-in user may read', () => {
  it.each(ROLES)('lets the %s role read this week’s count', async (role) => {
    const snap = await assertSucceeds(dbAs(env, role).doc(WEEK).get());
    expect(snap.data().count).toBe(142);
  });

  it('lets a signed-in caller with no role document read the count', async () => {
    await assertSucceeds(dbAsStranger(env).doc(WEEK).get());
  });

  it('refuses an unauthenticated read', async () => {
    await assertFails(dbAnon(env).doc(WEEK).get());
  });
});

describe('headcount: counter and above may write', () => {
  it.each(COUNTER_ROLES)('lets the %s role save a count', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(WEEK).set({ count: 200, weekStart: '2026-08-24', updatedAt: 1 }));
    expect((await readDocAsAdminSdk(env, WEEK)).count).toBe(200);
  });

  it.each(COUNTER_ROLES)('lets the %s role create a count for a new week', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(`headcount/2026-09-0${COUNTER_ROLES.indexOf(role) + 1}`).set({ count: 5 }));
  });

  it.each(COUNTER_ROLES)('lets the %s role delete a count', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(WEEK).delete());
  });

  it.each(NON_COUNTER_ROLES)('refuses the %s role saving a count', async (role) => {
    await assertFails(dbAs(env, role).doc(WEEK).set({ count: 999 }));
  });

  it.each(NON_COUNTER_ROLES)('refuses the %s role deleting a count', async (role) => {
    await assertFails(dbAs(env, role).doc(WEEK).delete());
  });

  it('refuses an unauthenticated write', async () => {
    await assertFails(dbAnon(env).doc(WEEK).set({ count: 999 }));
  });

  it('refuses a signed-in caller with no role document', async () => {
    await assertFails(dbAsStranger(env).doc(WEEK).set({ count: 999 }));
  });
});
