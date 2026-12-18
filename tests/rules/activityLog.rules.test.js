// firestore.rules → match /activityLog/{logId}
//
// The check-in page writes log entries without auth, so create stays public —
// but only for the seven actions the public pages emit. Any other action needs
// a signed-in caller whose performedBy is their own auth email, so a stranger
// cannot forge a "member_removed by admin" line and a signed-in user cannot
// attribute one to somebody else. Reading is manager+ because entries carry
// attenders' email addresses, and the log is append-only: no one, admin
// included, may edit or erase an entry.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs, readDocAsAdminSdk,
  dbAs, dbAnon, dbAsStranger, assertFails, assertSucceeds,
  ROLES, validLogEntry, stringOfLength, emailFor,
} from './helpers.js';

const EXISTING = 'activityLog/entry-1';

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, { [EXISTING]: validLogEntry() });
});

describe('activityLog: public create from the check-in page', () => {
  it('accepts a well-formed entry from an unauthenticated visitor', async () => {
    await assertSucceeds(dbAnon(env).doc('activityLog/new').set(validLogEntry({ action: 'checkin_error' })));
    expect((await readDocAsAdminSdk(env, 'activityLog/new')).action).toBe('checkin_error');
  });

  it('accepts details of exactly 500 characters', async () => {
    await assertSucceeds(dbAnon(env).doc('activityLog/edge').set(validLogEntry({ details: stringOfLength(500) })));
    expect((await readDocAsAdminSdk(env, 'activityLog/edge')).details).toHaveLength(500);
  });

  it('refuses details longer than 500 characters', async () => {
    await assertFails(dbAnon(env).doc('activityLog/new').set(validLogEntry({ details: stringOfLength(501) })));
  });

  it('refuses an action longer than 64 characters', async () => {
    await assertFails(dbAnon(env).doc('activityLog/new').set(validLogEntry({ action: stringOfLength(65) })));
  });

  it('refuses a performedBy longer than 254 characters', async () => {
    await assertFails(dbAnon(env).doc('activityLog/new').set(validLogEntry({ performedBy: stringOfLength(255) })));
  });

  it('refuses a non-numeric timestamp', async () => {
    await assertFails(dbAnon(env).doc('activityLog/new').set(validLogEntry({ timestamp: '1756000000000' })));
  });

  it('refuses a non-string details field', async () => {
    await assertFails(dbAnon(env).doc('activityLog/new').set(validLogEntry({ details: { note: 'x' } })));
  });

  it.each(['action', 'details', 'performedBy', 'timestamp'])('refuses an entry missing %s', async (key) => {
    const entry = validLogEntry();
    delete entry[key];
    await assertFails(dbAnon(env).doc('activityLog/new').set(entry));
  });

  it.each([
    'check_in', 'icf_checkin', 'checkin_blocked', 'checkin_error', 'icf_checkin_error',
    'correction_request', 'alternative_email_request', 'member_add_request',
  ])('accepts the public check-in action %s from an anonymous visitor', async (action) => {
    await assertSucceeds(dbAnon(env).doc(`activityLog/pub-${action}`).set(validLogEntry({ action })));
  });
});

describe('activityLog: an anonymous caller cannot forge a staff-action entry', () => {
  // The whole point of #6: a stranger must not be able to write a
  // "member_removed by admin@church" line into the audit trail.
  it.each(['member_removed', 'user_role_changed', 'members_cleared', 'qr_regenerated'])(
    'refuses an anonymous %s entry even with a valid payload',
    async (action) => {
      await assertFails(
        dbAnon(env).doc('activityLog/forge').set(validLogEntry({ action, performedBy: 'admin@church.org' }))
      );
    }
  );

  it('refuses an anonymous entry attributing a staff action to a real admin address', async () => {
    await assertFails(
      dbAnon(env).doc('activityLog/frame').set(
        validLogEntry({ action: 'member_removed', performedBy: emailFor('admin') })
      )
    );
  });
});

describe('activityLog: signed-in staff actions are pinned to the caller identity', () => {
  it('lets an admin log a staff action attributed to their own auth email', async () => {
    await assertSucceeds(
      dbAs(env, 'admin').doc('activityLog/real').set(
        validLogEntry({ action: 'member_removed', performedBy: emailFor('admin') })
      )
    );
    expect((await readDocAsAdminSdk(env, 'activityLog/real')).action).toBe('member_removed');
  });

  it('refuses a signed-in caller attributing a staff action to someone else', async () => {
    await assertFails(
      dbAs(env, 'admin').doc('activityLog/spoof').set(
        validLogEntry({ action: 'member_removed', performedBy: 'someone.else@church.org' })
      )
    );
  });

  it('lets a signed-in admin still log a public check-in action for any attender', async () => {
    // An admin standing at the check-in kiosk logs the attender, not themselves.
    await assertSucceeds(
      dbAs(env, 'admin').doc('activityLog/kiosk').set(
        validLogEntry({ action: 'check_in', performedBy: 'attender@example.com' })
      )
    );
  });
});

describe('activityLog: reads are admin-only', () => {
  it.each(['admin'])('lets the %s role read a log entry', async (role) => {
    const snap = await assertSucceeds(dbAs(env, role).doc(EXISTING).get());
    expect(snap.data().action).toBe('checkin_blocked');
  });

  it.each(['admin'])('lets the %s role page through the log', async (role) => {
    const snap = await assertSucceeds(dbAs(env, role).collection('activityLog').get());
    expect(snap.size).toBe(1);
  });

  it.each(ROLES.filter((r) => r !== 'admin'))('refuses the %s role reading a log entry', async (role) => {
    await assertFails(dbAs(env, role).doc(EXISTING).get());
  });

  it.each(ROLES.filter((r) => r !== 'admin'))('refuses the %s role listing the log', async (role) => {
    await assertFails(dbAs(env, role).collection('activityLog').get());
  });

  it('refuses an unauthenticated read even though create is public', async () => {
    await assertFails(dbAnon(env).doc(EXISTING).get());
  });

  it('refuses a signed-in caller with no role document', async () => {
    await assertFails(dbAsStranger(env).doc(EXISTING).get());
  });
});

describe('activityLog: the log is append-only for everyone', () => {
  it.each(ROLES)('refuses the %s role editing an existing entry', async (role) => {
    await assertFails(dbAs(env, role).doc(EXISTING).update({ details: 'rewritten' }));
  });

  it.each(ROLES)('refuses the %s role deleting an existing entry', async (role) => {
    await assertFails(dbAs(env, role).doc(EXISTING).delete());
  });

  it('refuses an unauthenticated edit', async () => {
    await assertFails(dbAnon(env).doc(EXISTING).update({ details: 'rewritten' }));
  });

  it('refuses an unauthenticated delete', async () => {
    await assertFails(dbAnon(env).doc(EXISTING).delete());
  });

  it('refuses an admin overwriting an entry with an otherwise valid payload', async () => {
    await assertFails(dbAs(env, 'admin').doc(EXISTING).set(validLogEntry({ details: 'rewritten' })));
  });
});
