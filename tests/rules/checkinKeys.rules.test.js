import { describe, it, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs,
  dbAs, dbAnon, dbAsStranger, assertFails, assertSucceeds,
  ROSTER_WRITE_ROLES, NON_ROSTER_WRITE_ROLES, validMember,
} from './helpers.js';

// checkin_keys hold the hashes that authorise iPhone-automation check-ins.
// Only roster writers may issue, list or revoke them; the function reads them
// through the Admin SDK, so the public needs no access at all.

const HASH = 'a'.repeat(64);
const validKey = (over = {}) => ({ memberId: 'm1', createdAt: 1, createdBy: 'admin@test.local', ...over });

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, {
    'members/m1': validMember(),
    [`checkin_keys/${'b'.repeat(64)}`]: validKey(),
  });
});

describe('checkin_keys: who may access', () => {
  it.each(ROSTER_WRITE_ROLES)('lets %s issue, list and revoke keys', async (role) => {
    const db = dbAs(env, role);
    await assertSucceeds(db.doc(`checkin_keys/${HASH}`).set(validKey()));
    await assertSucceeds(db.collection('checkin_keys').where('memberId', '==', 'm1').get());
    await assertSucceeds(db.doc(`checkin_keys/${HASH}`).delete());
  });

  it.each(NON_ROSTER_WRITE_ROLES)('refuses %s', async (role) => {
    const db = dbAs(env, role);
    await assertFails(db.doc(`checkin_keys/${HASH}`).set(validKey()));
    await assertFails(db.collection('checkin_keys').get());
    await assertFails(db.doc(`checkin_keys/${'b'.repeat(64)}`).delete());
  });

  it('refuses the anonymous public and signed-in strangers entirely', async () => {
    for (const db of [dbAnon(env), dbAsStranger(env)]) {
      await assertFails(db.collection('checkin_keys').get());
      await assertFails(db.doc(`checkin_keys/${'b'.repeat(64)}`).get());
      await assertFails(db.doc(`checkin_keys/${HASH}`).set(validKey()));
    }
  });
});

describe('checkin_keys: shape', () => {
  const admin = () => dbAs(env, 'admin');

  it('requires the doc id to be a SHA-256 hex digest, so a plain key cannot be stored', async () => {
    await assertFails(admin().doc('checkin_keys/ABCD-EFGH-JKMN-PQRS-TVWX-YZ23').set(validKey()));
  });
  it('refuses extra fields, missing fields, and keys for members who do not exist', async () => {
    await assertFails(admin().doc(`checkin_keys/${HASH}`).set(validKey({ key: 'plain' })));
    await assertFails(admin().doc(`checkin_keys/${HASH}`).set({ memberId: 'm1' }));
    await assertFails(admin().doc(`checkin_keys/${HASH}`).set(validKey({ memberId: 'ghost' })));
  });
  it('never allows an issued key to be re-pointed at another member', async () => {
    await assertFails(admin().doc(`checkin_keys/${'b'.repeat(64)}`).update({ memberId: 'm2' }));
  });
});
