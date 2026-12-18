// firestore.rules → match /tokens/{tokenId}
//
// The check-in pages read the QR token before anyone signs in, so read is
// public. Writes are admin-only, with one carve-out: the ICF role rotates its
// own tokens/icf_current. That carve-out must not reach tokens/current — an
// ICF volunteer regenerating the Sunday QR would invalidate every main-service
// check-in link in circulation.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs, readDocAsAdminSdk,
  dbAs, dbAnon, dbAsStranger, assertFails, assertSucceeds,
  ROLES, NON_ADMIN_ROLES,
} from './helpers.js';

const token = (over = {}) => ({
  sessionId: 'a'.repeat(32),
  weekStart: '2026-08-24',
  expires: 1756604399999,
  createdAt: 1756000000000,
  sundayDate: null,
  rotatedForWeek: null,
  ...over,
});

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, {
    'tokens/current': token(),
    'tokens/icf_current': token({ sessionId: 'b'.repeat(32) }),
  });
});

describe('tokens: public read', () => {
  it('lets an unauthenticated check-in page read the Sunday token and see its sessionId', async () => {
    const snap = await assertSucceeds(dbAnon(env).doc('tokens/current').get());
    expect(snap.data().sessionId).toBe('a'.repeat(32));
  });

  it('lets an unauthenticated ICF check-in page read tokens/icf_current', async () => {
    const snap = await assertSucceeds(dbAnon(env).doc('tokens/icf_current').get());
    expect(snap.data().sessionId).toBe('b'.repeat(32));
  });

  it.each(ROLES)('lets the %s role read tokens/current', async (role) => {
    await assertSucceeds(dbAs(env, role).doc('tokens/current').get());
  });
});

describe('tokens: admin writes', () => {
  it('lets an admin create a new token document', async () => {
    await assertSucceeds(dbAs(env, 'admin').doc('tokens/spare').set(token()));
    expect(await readDocAsAdminSdk(env, 'tokens/spare')).toMatchObject({ weekStart: '2026-08-24' });
  });

  it('lets an admin rotate tokens/current to a new sessionId', async () => {
    await assertSucceeds(dbAs(env, 'admin').doc('tokens/current').update({ sessionId: 'c'.repeat(32) }));
    expect((await readDocAsAdminSdk(env, 'tokens/current')).sessionId).toBe('c'.repeat(32));
  });

  it('lets an admin delete a token document', async () => {
    await assertSucceeds(dbAs(env, 'admin').doc('tokens/current').delete());
    expect(await readDocAsAdminSdk(env, 'tokens/current')).toBeNull();
  });
});

describe('tokens: the ICF carve-out is scoped to icf_current', () => {
  it('lets the icf role create tokens/icf_current from nothing', async () => {
    // Start from a database where the ICF token has never been generated.
    await resetAndSeedRoles(env);
    await assertSucceeds(dbAs(env, 'icf').doc('tokens/icf_current').set(token({ sessionId: 'd'.repeat(32) })));
    expect((await readDocAsAdminSdk(env, 'tokens/icf_current')).sessionId).toBe('d'.repeat(32));
  });

  it('lets the icf role rotate tokens/icf_current', async () => {
    await assertSucceeds(dbAs(env, 'icf').doc('tokens/icf_current').update({ sessionId: 'e'.repeat(32) }));
  });

  it('refuses to let the icf role create any token other than icf_current', async () => {
    await assertFails(dbAs(env, 'icf').doc('tokens/brand_new').set(token()));
  });

  it('refuses to let the icf role rotate the Sunday token', async () => {
    await assertFails(dbAs(env, 'icf').doc('tokens/current').update({ sessionId: 'f'.repeat(32) }));
  });

  it('refuses to let the icf role delete its own token', async () => {
    await assertFails(dbAs(env, 'icf').doc('tokens/icf_current').delete());
  });
});

describe('tokens: everyone else is refused', () => {
  it('refuses an unauthenticated create', async () => {
    await assertFails(dbAnon(env).doc('tokens/current').set(token()));
  });

  it('refuses an unauthenticated update', async () => {
    await assertFails(dbAnon(env).doc('tokens/current').update({ sessionId: 'z'.repeat(32) }));
  });

  it('refuses an unauthenticated delete', async () => {
    await assertFails(dbAnon(env).doc('tokens/current').delete());
  });

  it('refuses a signed-in caller with no role document', async () => {
    await assertFails(dbAsStranger(env).doc('tokens/current').update({ sessionId: 'z'.repeat(32) }));
  });

  it.each(NON_ADMIN_ROLES)('refuses the %s role updating tokens/current', async (role) => {
    await assertFails(dbAs(env, role).doc('tokens/current').update({ sessionId: 'z'.repeat(32) }));
  });

  it.each(NON_ADMIN_ROLES)('refuses the %s role deleting tokens/current', async (role) => {
    await assertFails(dbAs(env, role).doc('tokens/current').delete());
  });
});
