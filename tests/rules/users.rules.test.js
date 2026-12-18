// firestore.rules → match /users/{userId}
//
// The users collection is what every other rule reads through userRole(), so a
// hole here is a hole everywhere. Two subtleties are load-bearing and both are
// covered below:
//
//   • get and list are split. A single `read` rule also governs queries, and on
//     a query there is no {userId} to bind — the comparison evaluates against
//     null and raises "Null value error for 'list'", which surfaced as an
//     unhandled rejection on every dashboard load.
//   • The owner account is singled out by email so one admin cannot demote or
//     delete the account that hands out admin in the first place.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs, readDocAsAdminSdk,
  dbAs, dbAsOwner, dbAnon, dbAsStranger, assertFails, assertSucceeds,
  ROLES, NON_ADMIN_ROLES, uidFor, emailFor, OWNER_UID, OWNER_EMAIL,
} from './helpers.js';

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => { await resetAndSeedRoles(env); });

describe('users: a signed-in user may read their own record', () => {
  it.each(ROLES)('lets the %s role read their own role document', async (role) => {
    const snap = await assertSucceeds(dbAs(env, role).doc(`users/${uidFor(role)}`).get());
    expect(snap.data().role).toBe(role);
  });

  it('returns a non-existent document rather than an error for a caller with no role doc', async () => {
    const snap = await assertSucceeds(dbAsStranger(env).doc('users/uid-no-role-doc').get());
    expect(snap.exists).toBe(false);
  });

  it('refuses an unauthenticated read of any user record', async () => {
    await assertFails(dbAnon(env).doc(`users/${uidFor('admin')}`).get());
  });
});

describe('users: nobody but an admin may read someone else', () => {
  it('lets an admin read another user’s record', async () => {
    const snap = await assertSucceeds(dbAs(env, 'admin').doc(`users/${uidFor('counter')}`).get());
    expect(snap.data().email).toBe(emailFor('counter'));
  });

  it('refuses the counter role reading another user’s record', async () => {
    await assertFails(dbAs(env, 'counter').doc(`users/${uidFor('admin')}`).get());
  });

  it.each(NON_ADMIN_ROLES)('refuses the %s role reading another user’s record', async (role) => {
    const other = role === 'user' ? 'counter' : 'user';
    await assertFails(dbAs(env, role).doc(`users/${uidFor(other)}`).get());
  });
});

describe('users: only an admin may list the accounts', () => {
  it('lets an admin list every sign-in account', async () => {
    const snap = await assertSucceeds(dbAs(env, 'admin').collection('users').get());
    expect(snap.size).toBe(ROLES.length + 1);
  });

  it('refuses the counter role listing the accounts', async () => {
    await assertFails(dbAs(env, 'counter').collection('users').get());
  });

  it.each(NON_ADMIN_ROLES)('refuses the %s role listing the accounts', async (role) => {
    await assertFails(dbAs(env, role).collection('users').get());
  });

  it('refuses an unauthenticated list', async () => {
    await assertFails(dbAnon(env).collection('users').get());
  });

  it('refuses a caller listing even when filtered to their own uid', async () => {
    // A query never binds {userId}, so narrowing it does not make it a get().
    await assertFails(
      dbAs(env, 'user').collection('users').where('__name__', '==', uidFor('user')).get()
    );
  });
});

describe('users: the test-account password document is admin-only', () => {
  // storage.saveTestAccountPassword() writes users/{email} — note the key is an
  // email, not a uid — holding `lastPassword` in plain text. Nothing can make
  // that a good idea, but the rules must at least keep the blast radius to
  // admins: no other role, and no unauthenticated caller, may read it.
  const PW_DOC = 'users/testaccount@test.local';

  beforeEach(async () => {
    await seedDocs(env, { [PW_DOC]: { lastPassword: 'hunter2', lastPasswordUpdated: 1756000000000 } });
  });

  it('lets an admin read the stored test-account password', async () => {
    const snap = await assertSucceeds(dbAs(env, 'admin').doc(PW_DOC).get());
    expect(snap.data().lastPassword).toBe('hunter2');
  });

  it.each(NON_ADMIN_ROLES)('refuses the %s role reading the stored test-account password', async (role) => {
    await assertFails(dbAs(env, role).doc(PW_DOC).get());
  });

  it('refuses an unauthenticated read of the stored test-account password', async () => {
    await assertFails(dbAnon(env).doc(PW_DOC).get());
  });

  it('refuses a non-admin overwriting the stored test-account password', async () => {
    await assertFails(dbAs(env, 'manager').doc(PW_DOC).update({ lastPassword: 'swapped' }));
  });
});

describe('users: creating and editing accounts', () => {
  it('lets an admin create a sign-in account', async () => {
    await assertSucceeds(dbAs(env, 'admin').doc('users/uid-fresh').set({ email: 'fresh@test.local', role: 'counter' }));
    expect(await readDocAsAdminSdk(env, 'users/uid-fresh')).toMatchObject({ role: 'counter' });
  });

  it('lets an admin change another user’s role', async () => {
    await assertSucceeds(dbAs(env, 'admin').doc(`users/${uidFor('user')}`).update({ role: 'counter' }));
    expect((await readDocAsAdminSdk(env, `users/${uidFor('user')}`)).role).toBe('counter');
  });

  it('lets an admin delete a sign-in account', async () => {
    await assertSucceeds(dbAs(env, 'admin').doc(`users/${uidFor('slides')}`).delete());
    expect(await readDocAsAdminSdk(env, `users/${uidFor('slides')}`)).toBeNull();
  });

  it.each(NON_ADMIN_ROLES)('refuses the %s role creating a sign-in account', async (role) => {
    await assertFails(dbAs(env, role).doc('users/uid-forged').set({ email: 'forged@test.local', role: 'admin' }));
  });

  it.each(NON_ADMIN_ROLES)('refuses the %s role promoting themselves to admin', async (role) => {
    await assertFails(dbAs(env, role).doc(`users/${uidFor(role)}`).update({ role: 'admin' }));
  });

  it.each(NON_ADMIN_ROLES)('refuses the %s role deleting their own account', async (role) => {
    await assertFails(dbAs(env, role).doc(`users/${uidFor(role)}`).delete());
  });

  it('refuses an unauthenticated create', async () => {
    await assertFails(dbAnon(env).doc('users/uid-forged').set({ email: 'x@test.local', role: 'admin' }));
  });

  it('refuses a signed-in caller with no role document creating an account', async () => {
    await assertFails(dbAsStranger(env).doc('users/uid-forged').set({ email: 'x@test.local', role: 'admin' }));
  });
});

describe('users: the owner account is protected from other admins', () => {
  it('refuses another admin changing the owner’s role', async () => {
    await assertFails(dbAs(env, 'admin').doc(`users/${OWNER_UID}`).update({ role: 'user' }));
  });

  it('refuses another admin deleting the owner’s account', async () => {
    await assertFails(dbAs(env, 'admin').doc(`users/${OWNER_UID}`).delete());
  });

  it('lets the owner update their own record', async () => {
    await assertSucceeds(dbAsOwner(env).doc(`users/${OWNER_UID}`).update({ lastLogin: 1756000000000 }));
    expect((await readDocAsAdminSdk(env, `users/${OWNER_UID}`)).lastLogin).toBe(1756000000000);
  });

  it('lets the owner delete their own record', async () => {
    await assertSucceeds(dbAsOwner(env).doc(`users/${OWNER_UID}`).delete());
    expect(await readDocAsAdminSdk(env, `users/${OWNER_UID}`)).toBeNull();
  });

  it('lets the owner edit any other account', async () => {
    await assertSucceeds(dbAsOwner(env).doc(`users/${uidFor('counter')}`).update({ role: 'snacks' }));
  });

  // The rule reads resource.data.email, so the guard follows the address even
  // if the owner's record is ever re-keyed under a different uid.
  it('refuses another admin editing an owner-emailed record stored under a different uid', async () => {
    await seedDocs(env, { 'users/uid-relocated': { email: OWNER_EMAIL, role: 'admin' } });
    await assertFails(dbAs(env, 'admin').doc('users/uid-relocated').update({ role: 'user' }));
  });

  it('lets the owner edit an owner-emailed record stored under a different uid', async () => {
    await seedDocs(env, { 'users/uid-relocated': { email: OWNER_EMAIL, role: 'admin' } });
    await assertSucceeds(dbAsOwner(env).doc('users/uid-relocated').update({ lastLogin: 1 }));
  });
});
