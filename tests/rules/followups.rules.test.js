// firestore.rules → match /followups/{followUpId}
//
// Elders record that they reached out to an at-risk member. The notes are
// pastoral, so only the isManager() roles (admin, manager, elder) may read or
// write them, a follow-up is pinned to its author, and only the author (or an
// admin) may change or remove it.
import { describe, it, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs,
  dbAs, dbAnon, dbAsStranger, assertFails, assertSucceeds,
  MANAGER_ROLES, NON_MANAGER_ROLES, uidFor, emailFor,
} from './helpers.js';

const followUp = (role, over = {}) => ({
  memberEmail: 'drifting@example.com',
  memberName: 'Member, Drifting',
  cycle: '2026-08-03',
  method: 'call',
  result: 'reached',
  note: 'Travelling for work; back next month.',
  byUid: uidFor(role),
  byEmail: emailFor(role),
  at: 1760000000000,
  ...over,
});

const EXISTING = 'followups/by-elder';

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, { [EXISTING]: followUp('elder') });
});

describe('followups: read', () => {
  it.each(MANAGER_ROLES)('lets the %s role read follow-ups', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(EXISTING).get());
  });
  it.each(NON_MANAGER_ROLES)('refuses the %s role', async (role) => {
    await assertFails(dbAs(env, role).doc(EXISTING).get());
  });
  it('refuses a stranger and an anonymous caller', async () => {
    await assertFails(dbAsStranger(env).doc(EXISTING).get());
    await assertFails(dbAnon(env).doc(EXISTING).get());
  });
});

describe('followups: create', () => {
  it.each(MANAGER_ROLES)('lets the %s role record a follow-up as themselves', async (role) => {
    await assertSucceeds(dbAs(env, role).collection('followups').add(followUp(role)));
  });
  it.each(NON_MANAGER_ROLES)('refuses the %s role', async (role) => {
    await assertFails(dbAs(env, role).collection('followups').add(followUp(role)));
  });
  it('refuses recording a follow-up in another elder’s name', async () => {
    await assertFails(dbAs(env, 'manager').collection('followups').add(followUp('manager', { byUid: uidFor('elder') })));
    await assertFails(dbAs(env, 'manager').collection('followups').add(followUp('manager', { byEmail: emailFor('elder') })));
  });
  it('refuses an unknown method, result or extra field, and an over-long note', async () => {
    const db = dbAs(env, 'elder');
    await assertFails(db.collection('followups').add(followUp('elder', { method: 'carrier pigeon' })));
    await assertFails(db.collection('followups').add(followUp('elder', { result: 'maybe' })));
    await assertFails(db.collection('followups').add(followUp('elder', { extra: true })));
    await assertFails(db.collection('followups').add(followUp('elder', { note: 'x'.repeat(1001) })));
  });
});

describe('followups: update and delete', () => {
  it('lets the author edit their own follow-up', async () => {
    await assertSucceeds(dbAs(env, 'elder').doc(EXISTING).update({ note: 'Called again, all well.' }));
  });
  it('refuses another manager-level role editing it, and changing its author', async () => {
    await assertFails(dbAs(env, 'manager').doc(EXISTING).update({ note: 'edited' }));
    await assertFails(dbAs(env, 'admin').doc(EXISTING).update({ note: 'edited' }));
    await assertFails(dbAs(env, 'elder').doc(EXISTING).update({ byEmail: emailFor('manager') }));
  });
  it('lets the author or an admin delete it, nobody else', async () => {
    await assertFails(dbAs(env, 'manager').doc(EXISTING).delete());
    await assertSucceeds(dbAs(env, 'elder').doc(EXISTING).delete());
    await seedDocs(env, { [EXISTING]: followUp('elder') });
    await assertSucceeds(dbAs(env, 'admin').doc(EXISTING).delete());
  });
});
