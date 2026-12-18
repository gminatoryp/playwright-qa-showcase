// firestore.rules → match /members/{memberId} and /former_members/{memberId}
//
// The roster is publicly readable because check-in resolves a name and email
// against it before anyone signs in. Writes are admin/manager only
// (canWriteRoster) and carry field validation: a malformed email or an
// over-long name is refused at the rules layer, not just in the UI. elder is
// deliberately excluded from writes — it reads the roster (its Reports and
// Member Status tabs need that) but has no Members tab, so it may not mutate it.
//
// former_members is the same shape minus the public read — those people asked
// to be taken off the roster, so the check-in page has no business reading them.
// Its reads stay manager+ (elder included); its writes are the roster-write set.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs, readDocAsAdminSdk,
  dbAs, dbAnon, dbAsStranger, assertFails, assertSucceeds,
  ROLES, STAFF_READ_ROLES, NON_STAFF_READ_ROLES, ROSTER_WRITE_ROLES, NON_ROSTER_WRITE_ROLES,
  validMember, stringOfLength,
} from './helpers.js';

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, {
    'members/existing': validMember(),
    'former_members/gone': validMember({ email: 'gone@example.com' }),
  });
});

describe('members: public read', () => {
  it('lets an unauthenticated check-in page read a member and see their email', async () => {
    const snap = await assertSucceeds(dbAnon(env).doc('members/existing').get());
    expect(snap.data().email).toBe('test.member@example.com');
  });

  it('lets an unauthenticated check-in page list the roster', async () => {
    const snap = await assertSucceeds(dbAnon(env).collection('members').get());
    expect(snap.size).toBe(1);
  });

  it.each(ROLES)('lets the %s role read the roster', async (role) => {
    await assertSucceeds(dbAs(env, role).collection('members').get());
  });
});

describe('members: who may write', () => {
  it.each(ROSTER_WRITE_ROLES)('lets the %s role add a member', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(`members/new-${role}`).set(validMember({ email: `${role}@example.com` })));
    expect(await readDocAsAdminSdk(env, `members/new-${role}`)).toMatchObject({ email: `${role}@example.com` });
  });

  it.each(ROSTER_WRITE_ROLES)('lets the %s role delete a member', async (role) => {
    await assertSucceeds(dbAs(env, role).doc('members/existing').delete());
  });

  it.each(NON_ROSTER_WRITE_ROLES)('refuses the %s role adding a member', async (role) => {
    await assertFails(dbAs(env, role).doc('members/new').set(validMember()));
  });

  it.each(NON_ROSTER_WRITE_ROLES)('refuses the %s role editing a member', async (role) => {
    await assertFails(dbAs(env, role).doc('members/existing').update({ lastName: 'Changed' }));
  });

  it.each(NON_ROSTER_WRITE_ROLES)('refuses the %s role deleting a member', async (role) => {
    await assertFails(dbAs(env, role).doc('members/existing').delete());
  });

  // elder is the reason canWriteRoster exists: it reads the roster like a
  // manager but must not write it. Pinned explicitly so a future widening of
  // the role can't pass unnoticed.
  it('lets elder read the roster but refuses every roster write', async () => {
    await assertSucceeds(dbAs(env, 'elder').collection('members').get());
    await assertFails(dbAs(env, 'elder').doc('members/new').set(validMember({ email: 'e@example.com' })));
    await assertFails(dbAs(env, 'elder').doc('members/existing').update({ lastName: 'Changed' }));
    await assertFails(dbAs(env, 'elder').doc('members/existing').delete());
  });

  it('refuses an unauthenticated create', async () => {
    await assertFails(dbAnon(env).doc('members/new').set(validMember()));
  });

  it('refuses an unauthenticated update — the roster is read-only to the public', async () => {
    await assertFails(dbAnon(env).doc('members/existing').update({ lastName: 'Hijacked' }));
  });

  it('refuses an unauthenticated delete', async () => {
    await assertFails(dbAnon(env).doc('members/existing').delete());
  });

  it('refuses a signed-in caller with no role document', async () => {
    await assertFails(dbAsStranger(env).doc('members/new').set(validMember()));
  });
});

describe('members: create validation', () => {
  it('refuses a create with no email field at all', async () => {
    const { email, ...noEmail } = validMember();
    await assertFails(dbAs(env, 'manager').doc('members/new').set(noEmail));
  });

  it('refuses a create with no firstName field', async () => {
    const { firstName, ...noFirst } = validMember();
    await assertFails(dbAs(env, 'manager').doc('members/new').set(noFirst));
  });

  it('refuses a create with no lastName field', async () => {
    const { lastName, ...noLast } = validMember();
    await assertFails(dbAs(env, 'manager').doc('members/new').set(noLast));
  });

  it('refuses a malformed email with no domain', async () => {
    await assertFails(dbAs(env, 'manager').doc('members/new').set(validMember({ email: 'not-an-email' })));
  });

  it('refuses an email with no dot in the domain', async () => {
    await assertFails(dbAs(env, 'manager').doc('members/new').set(validMember({ email: 'someone@localhost' })));
  });

  it('refuses a non-string email', async () => {
    await assertFails(dbAs(env, 'manager').doc('members/new').set(validMember({ email: 12345 })));
  });

  it('refuses a firstName longer than 100 characters', async () => {
    await assertFails(dbAs(env, 'manager').doc('members/new').set(validMember({ firstName: stringOfLength(101) })));
  });

  it('refuses a lastName longer than 100 characters', async () => {
    await assertFails(dbAs(env, 'manager').doc('members/new').set(validMember({ lastName: stringOfLength(101) })));
  });

  it('accepts a firstName of exactly 100 characters', async () => {
    const name = stringOfLength(100);
    await assertSucceeds(dbAs(env, 'manager').doc('members/edge').set(validMember({ firstName: name })));
    expect((await readDocAsAdminSdk(env, 'members/edge')).firstName).toHaveLength(100);
  });

  it('refuses a non-string firstName', async () => {
    await assertFails(dbAs(env, 'manager').doc('members/new').set(validMember({ firstName: 42 })));
  });
});

describe('members: update validation', () => {
  it('lets a manager fix a typo in a last name', async () => {
    await assertSucceeds(dbAs(env, 'manager').doc('members/existing').update({ lastName: 'Membre' }));
    expect((await readDocAsAdminSdk(env, 'members/existing')).lastName).toBe('Membre');
  });

  it('allows an update that touches no validated field', async () => {
    await assertSucceeds(dbAs(env, 'manager').doc('members/existing').update({ note: 'usher' }));
  });

  it('refuses an update that sets a malformed email', async () => {
    await assertFails(dbAs(env, 'manager').doc('members/existing').update({ email: 'broken' }));
  });

  it('refuses an update that sets an over-long firstName', async () => {
    await assertFails(dbAs(env, 'manager').doc('members/existing').update({ firstName: stringOfLength(101) }));
  });
});

describe('former_members: staff-only in both directions', () => {
  it.each(STAFF_READ_ROLES)('lets the %s role read the former-members list', async (role) => {
    const snap = await assertSucceeds(dbAs(env, role).doc('former_members/gone').get());
    expect(snap.data().email).toBe('gone@example.com');
  });

  it.each(ROSTER_WRITE_ROLES)('lets the %s role move someone to former members', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(`former_members/f-${role}`).set(validMember({ email: `f-${role}@example.com` })));
  });

  it.each(ROSTER_WRITE_ROLES)('lets the %s role update a former member', async (role) => {
    await assertSucceeds(dbAs(env, role).doc('former_members/gone').update({ restoredAt: 1756000000000 }));
  });

  it.each(ROSTER_WRITE_ROLES)('lets the %s role permanently delete a former member', async (role) => {
    await assertSucceeds(dbAs(env, role).doc('former_members/gone').delete());
  });

  it('lets elder read former members but refuses every former-member write', async () => {
    await assertSucceeds(dbAs(env, 'elder').doc('former_members/gone').get());
    await assertFails(dbAs(env, 'elder').doc('former_members/new').set(validMember({ email: 'e@example.com' })));
    await assertFails(dbAs(env, 'elder').doc('former_members/gone').update({ lastName: 'Changed' }));
    await assertFails(dbAs(env, 'elder').doc('former_members/gone').delete());
  });

  it('refuses an unauthenticated read — check-in must not see removed people', async () => {
    await assertFails(dbAnon(env).doc('former_members/gone').get());
  });

  it.each(NON_STAFF_READ_ROLES)('refuses the %s role reading former members', async (role) => {
    await assertFails(dbAs(env, role).doc('former_members/gone').get());
  });

  it.each(NON_ROSTER_WRITE_ROLES)('refuses the %s role creating a former member', async (role) => {
    await assertFails(dbAs(env, role).doc('former_members/new').set(validMember()));
  });

  it.each(NON_ROSTER_WRITE_ROLES)('refuses the %s role updating a former member', async (role) => {
    await assertFails(dbAs(env, role).doc('former_members/gone').update({ lastName: 'Changed' }));
  });

  it.each(NON_ROSTER_WRITE_ROLES)('refuses the %s role deleting a former member', async (role) => {
    await assertFails(dbAs(env, role).doc('former_members/gone').delete());
  });

  it('refuses an unauthenticated create of a former member', async () => {
    await assertFails(dbAnon(env).doc('former_members/new').set(validMember()));
  });

  it('refuses an unauthenticated update of a former member', async () => {
    await assertFails(dbAnon(env).doc('former_members/gone').update({ lastName: 'X' }));
  });

  it('refuses an unauthenticated delete of a former member', async () => {
    await assertFails(dbAnon(env).doc('former_members/gone').delete());
  });

  it('refuses a former-member create with a malformed email', async () => {
    await assertFails(dbAs(env, 'manager').doc('former_members/new').set(validMember({ email: 'nope' })));
  });

  it('refuses a former-member create with an over-long firstName', async () => {
    await assertFails(dbAs(env, 'manager').doc('former_members/new').set(validMember({ firstName: stringOfLength(101) })));
  });
});
