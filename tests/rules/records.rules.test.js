// firestore.rules → match /records/{recordId} and /icf_records/{recordId}
//
// This is the only collection an unauthenticated stranger may create, because
// check-in has no login. The rules are therefore the whole defence: they pin
// down which fields must be present and what type they are. The two programs'
// rules look alike and differ — records demands a numeric timestamp, ICF does
// not — so the difference is asserted rather than assumed.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs, readDocAsAdminSdk,
  dbAs, dbAnon, dbAsStranger, assertFails, assertSucceeds,
  ROLES, NON_ADMIN_ROLES, validRecord, validIcfRecord, stringOfLength,
} from './helpers.js';

const REQUIRED_RECORD_KEYS = ['sessionId', 'weekStart', 'firstName', 'lastName', 'email', 'timestamp'];
const REQUIRED_ICF_KEYS = ['sessionId', 'weekStart', 'firstName', 'lastName', 'email'];

const without = (obj, key) => {
  const copy = { ...obj };
  delete copy[key];
  return copy;
};

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
// A public attendance write is pinned to the live QR session: the seeded token
// carries the same weekStart the fixtures use ('2026-08-24') and an expiry far
// in the future, so an ordinary anonymous check-in passes and only a wrong-week
// or expired write is refused.
const FAR_FUTURE = 4102444800000; // year 2100
const TOKEN_WEEK = '2026-08-24';

beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, {
    'records/session-abc__test_dot_member_at_example_dot_com': validRecord(),
    'icf_records/icf-session-abc__grace_dot_kim_at_example_dot_com': validIcfRecord(),
    'tokens/current': { sessionId: 'session-abc', weekStart: TOKEN_WEEK, expires: FAR_FUTURE, program: 'sunday' },
    'tokens/icf_current': { sessionId: 'icf-session-abc', weekStart: TOKEN_WEEK, expires: FAR_FUTURE, program: 'icf' },
  });
});

describe('records: public read', () => {
  it('lets an unauthenticated check-in page read back a record for the duplicate check', async () => {
    const snap = await assertSucceeds(
      dbAnon(env).doc('records/session-abc__test_dot_member_at_example_dot_com').get()
    );
    expect(snap.data().weekStart).toBe('2026-08-24');
  });

  it('lets an unauthenticated caller query the records collection', async () => {
    const snap = await assertSucceeds(dbAnon(env).collection('records').get());
    expect(snap.size).toBe(1);
  });
});

describe('records: public create with a complete payload', () => {
  it('accepts a complete check-in record from an unauthenticated visitor', async () => {
    const rec = validRecord({ sessionId: 'session-xyz', email: 'new.person@example.com' });
    await assertSucceeds(dbAnon(env).doc('records/session-xyz__new_dot_person_at_example_dot_com').set(rec));
    const stored = await readDocAsAdminSdk(env, 'records/session-xyz__new_dot_person_at_example_dot_com');
    expect(stored.timestamp).toBe(1756000000000);
  });

  it('accepts the manualEntry flag the admin check-in paths add', async () => {
    await assertSucceeds(
      dbAnon(env).doc('records/session-xyz__manual').set(validRecord({ sessionId: 'session-xyz', manualEntry: true }))
    );
  });

  it('refuses an unexpected extra field — the key set is capped', async () => {
    await assertFails(
      dbAnon(env).doc('records/session-xyz__extra').set(validRecord({ sessionId: 'session-xyz', latitude: 34.05 }))
    );
  });

  it('refuses an oversized firstName', async () => {
    await assertFails(
      dbAnon(env).doc('records/session-xyz__big').set(validRecord({ sessionId: 'session-xyz', firstName: stringOfLength(101) }))
    );
  });

  it('refuses a non-string firstName', async () => {
    await assertFails(
      dbAnon(env).doc('records/session-xyz__objname').set(validRecord({ sessionId: 'session-xyz', firstName: { evil: true } }))
    );
  });

  it('refuses a non-boolean manualEntry', async () => {
    await assertFails(
      dbAnon(env).doc('records/session-xyz__mebad').set(validRecord({ sessionId: 'session-xyz', manualEntry: 'yes' }))
    );
  });

  it.each(REQUIRED_RECORD_KEYS)('refuses a create missing %s', async (key) => {
    await assertFails(dbAnon(env).doc('records/session-xyz__missing').set(without(validRecord({ sessionId: 'session-xyz' }), key)));
  });

  it('refuses a timestamp sent as a string', async () => {
    await assertFails(
      dbAnon(env).doc('records/session-xyz__str').set(validRecord({ sessionId: 'session-xyz', timestamp: '1756000000000' }))
    );
  });

  it('refuses a timestamp sent as a Firestore timestamp rather than a number', async () => {
    await assertFails(
      dbAnon(env).doc('records/session-xyz__date').set(validRecord({ sessionId: 'session-xyz', timestamp: new Date(1756000000000) }))
    );
  });

  it('refuses a non-string email', async () => {
    await assertFails(dbAnon(env).doc('records/session-xyz__num').set(validRecord({ sessionId: 'session-xyz', email: 42 })));
  });

  it('refuses a non-string sessionId', async () => {
    await assertFails(dbAnon(env).doc('records/session-xyz__sid').set(validRecord({ sessionId: 99 })));
  });

  it('refuses an entirely empty document', async () => {
    await assertFails(dbAnon(env).doc('records/session-xyz__empty').set({}));
  });
});

describe('records: a public write is pinned to the current QR session', () => {
  it('accepts an anonymous check-in for the live week', async () => {
    await assertSucceeds(
      dbAnon(env).doc('records/session-xyz__live').set(validRecord({ sessionId: 'session-xyz', weekStart: TOKEN_WEEK }))
    );
  });

  it('refuses an anonymous check-in for a different week — no backfilling history', async () => {
    await assertFails(
      dbAnon(env).doc('records/session-xyz__old').set(validRecord({ sessionId: 'session-xyz', weekStart: '2026-06-01' }))
    );
  });

  it('refuses an anonymous check-in once the token has expired', async () => {
    await seedDocs(env, {
      'tokens/current': { sessionId: 'session-abc', weekStart: TOKEN_WEEK, expires: 1000, program: 'sunday' },
    });
    await assertFails(
      dbAnon(env).doc('records/session-xyz__expired').set(validRecord({ sessionId: 'session-xyz', weekStart: TOKEN_WEEK }))
    );
  });

  it('refuses an anonymous check-in when no live token exists at all', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('tokens/current').delete();
    });
    await assertFails(
      dbAnon(env).doc('records/session-xyz__notoken').set(validRecord({ sessionId: 'session-xyz', weekStart: TOKEN_WEEK }))
    );
  });

  it('lets an admin backfill attendance for an arbitrary past week', async () => {
    await assertSucceeds(
      dbAs(env, 'admin').doc('records/hist__1').set(
        validRecord({ sessionId: 'historical-import', weekStart: '2026-06-01', manualEntry: true })
      )
    );
  });

  it('pins the public ICF check-in to the ICF session, not the Sunday one', async () => {
    await assertSucceeds(
      dbAnon(env).doc('icf_records/icf-live__1').set(validIcfRecord({ sessionId: 'icf-live', weekStart: TOKEN_WEEK }))
    );
    await assertFails(
      dbAnon(env).doc('icf_records/icf-old__1').set(validIcfRecord({ sessionId: 'icf-live', weekStart: '2026-06-01' }))
    );
  });
});

describe('records: only an admin may change history', () => {
  const path = 'records/session-abc__test_dot_member_at_example_dot_com';

  it('refuses an unauthenticated update — a record is immutable to the public', async () => {
    await assertFails(dbAnon(env).doc(path).update({ firstName: 'Hijacked' }));
  });

  it('refuses an unauthenticated delete', async () => {
    await assertFails(dbAnon(env).doc(path).delete());
  });

  it('lets an admin correct a record', async () => {
    await assertSucceeds(dbAs(env, 'admin').doc(path).update({ firstName: 'Corrected' }));
    expect((await readDocAsAdminSdk(env, path)).firstName).toBe('Corrected');
  });

  it('lets an admin delete a record', async () => {
    await assertSucceeds(dbAs(env, 'admin').doc(path).delete());
    expect(await readDocAsAdminSdk(env, path)).toBeNull();
  });

  it.each(NON_ADMIN_ROLES)('refuses the %s role updating a record', async (role) => {
    await assertFails(dbAs(env, role).doc(path).update({ firstName: 'Changed' }));
  });

  it.each(NON_ADMIN_ROLES)('refuses the %s role deleting a record', async (role) => {
    await assertFails(dbAs(env, role).doc(path).delete());
  });

  it('refuses a signed-in caller with no role document', async () => {
    await assertFails(dbAsStranger(env).doc(path).delete());
  });
});

describe('icf_records: public read and public create', () => {
  it('lets an unauthenticated ICF check-in page read a record', async () => {
    const snap = await assertSucceeds(
      dbAnon(env).doc('icf_records/icf-session-abc__grace_dot_kim_at_example_dot_com').get()
    );
    expect(snap.data().school).toBe('UCLA');
  });

  it('accepts a complete ICF record from an unauthenticated visitor', async () => {
    await assertSucceeds(dbAnon(env).doc('icf_records/icf-s2__new').set(validIcfRecord({ sessionId: 'icf-s2' })));
    expect(await readDocAsAdminSdk(env, 'icf_records/icf-s2__new')).toMatchObject({ school: 'UCLA' });
  });

  it.each(REQUIRED_ICF_KEYS)('refuses an unauthenticated ICF create missing %s', async (key) => {
    await assertFails(dbAnon(env).doc('icf_records/icf-s2__missing').set(without(validIcfRecord({ sessionId: 'icf-s2' }), key)));
  });

  it('refuses a non-string ICF email', async () => {
    await assertFails(dbAnon(env).doc('icf_records/icf-s2__num').set(validIcfRecord({ sessionId: 'icf-s2', email: 7 })));
  });

  it('refuses a non-string ICF sessionId', async () => {
    await assertFails(dbAnon(env).doc('icf_records/icf-s2__sid').set(validIcfRecord({ sessionId: 7 })));
  });

  it('refuses an oversized ICF firstName', async () => {
    await assertFails(dbAnon(env).doc('icf_records/icf-s2__big').set(validIcfRecord({ sessionId: 'icf-s2', firstName: stringOfLength(101) })));
  });

  it('still accepts the variable ICF payload (phone, school, isMember)', async () => {
    await assertSucceeds(
      dbAnon(env).doc('icf_records/icf-s2__full').set(
        validIcfRecord({ sessionId: 'icf-s2', phone: '555-0100', timestamp: 1756000000000, manualEntry: false })
      )
    );
  });
});

describe('icf_records vs records: the timestamp requirement differs', () => {
  it('accepts an ICF record with no timestamp field', async () => {
    await assertSucceeds(
      dbAnon(env).doc('icf_records/icf-s3__nots').set(without(validIcfRecord({ sessionId: 'icf-s3' }), 'timestamp'))
    );
  });

  it('refuses a Sunday record with no timestamp field', async () => {
    await assertFails(
      dbAnon(env).doc('records/session-s3__nots').set(without(validRecord({ sessionId: 'session-s3' }), 'timestamp'))
    );
  });
});

describe('icf_records: staff bypass and staff-only mutation', () => {
  it('lets the icf role create a record that would fail public validation (manual add / import)', async () => {
    await assertSucceeds(dbAs(env, 'icf').doc('icf_records/manual__1').set({ firstName: 'Walk', lastName: 'In' }));
    expect(await readDocAsAdminSdk(env, 'icf_records/manual__1')).toMatchObject({ firstName: 'Walk' });
  });

  it('lets an admin create a record that would fail public validation', async () => {
    await assertSucceeds(dbAs(env, 'admin').doc('icf_records/manual__2').set({ firstName: 'Walk', lastName: 'In' }));
  });

  it.each(ROLES.filter((r) => r !== 'admin' && r !== 'icf'))(
    'refuses the %s role creating an ICF record that fails public validation',
    async (role) => {
      await assertFails(dbAs(env, role).doc('icf_records/manual__x').set({ firstName: 'Walk', lastName: 'In' }));
    }
  );

  it('lets an admin update an ICF record', async () => {
    await assertSucceeds(
      dbAs(env, 'admin').doc('icf_records/icf-session-abc__grace_dot_kim_at_example_dot_com').update({ school: 'UCI' })
    );
  });

  it('refuses the icf role updating an existing ICF record', async () => {
    await assertFails(
      dbAs(env, 'icf').doc('icf_records/icf-session-abc__grace_dot_kim_at_example_dot_com').update({ school: 'UCI' })
    );
  });

  it('refuses the icf role deleting an ICF record', async () => {
    await assertFails(dbAs(env, 'icf').doc('icf_records/icf-session-abc__grace_dot_kim_at_example_dot_com').delete());
  });

  it('lets an admin delete an ICF record', async () => {
    await assertSucceeds(dbAs(env, 'admin').doc('icf_records/icf-session-abc__grace_dot_kim_at_example_dot_com').delete());
  });

  it('refuses an unauthenticated update of an ICF record', async () => {
    await assertFails(
      dbAnon(env).doc('icf_records/icf-session-abc__grace_dot_kim_at_example_dot_com').update({ school: 'UCI' })
    );
  });

  it('refuses an unauthenticated delete of an ICF record', async () => {
    await assertFails(dbAnon(env).doc('icf_records/icf-session-abc__grace_dot_kim_at_example_dot_com').delete());
  });
});
