// firestore.rules → match /icf_activityLog/{logId}
//
// ICF's own log, split out of activityLog because ICF is a separate check-in.
// The public ICF check-in page writes without auth, so only its two actions
// are accepted anonymously; everything else must be attributed to the
// signed-in caller. Reads are admin-only and the log is append-only.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs, readDocAsAdminSdk,
  dbAs, dbAnon, dbAsStranger, assertFails, assertSucceeds,
  ROLES, validLogEntry, stringOfLength, emailFor,
} from './helpers.js';

const EXISTING = 'icf_activityLog/entry-1';
const icfEntry = (over = {}) => validLogEntry({ action: 'icf_checkin', ...over });

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, { [EXISTING]: icfEntry() });
});

describe('icf_activityLog: public create from the ICF check-in page', () => {
  it.each(['icf_checkin', 'icf_checkin_error'])('accepts an anonymous %s entry', async (action) => {
    await assertSucceeds(dbAnon(env).doc(`icf_activityLog/pub-${action}`).set(icfEntry({ action })));
    expect((await readDocAsAdminSdk(env, `icf_activityLog/pub-${action}`)).action).toBe(action);
  });

  it('refuses details longer than 500 characters', async () => {
    await assertFails(dbAnon(env).doc('icf_activityLog/new').set(icfEntry({ details: stringOfLength(501) })));
  });

  it('refuses a non-numeric timestamp', async () => {
    await assertFails(dbAnon(env).doc('icf_activityLog/new').set(icfEntry({ timestamp: '1756000000000' })));
  });

  it.each(['action', 'details', 'performedBy', 'timestamp'])('refuses an entry missing %s', async (key) => {
    const entry = icfEntry();
    delete entry[key];
    await assertFails(dbAnon(env).doc('icf_activityLog/new').set(entry));
  });

  // The main church's public actions belong in activityLog, not here.
  it.each(['check_in', 'checkin_error', 'icf_photo_removed', 'icf_attender_removed'])(
    'refuses an anonymous %s entry',
    async (action) => {
      await assertFails(dbAnon(env).doc('icf_activityLog/forge').set(icfEntry({ action, performedBy: 'admin@church.org' })));
    }
  );
});

describe('icf_activityLog: signed-in staff actions are pinned to the caller identity', () => {
  it('lets an admin log an ICF action attributed to their own auth email', async () => {
    await assertSucceeds(
      dbAs(env, 'admin').doc('icf_activityLog/real').set(icfEntry({ action: 'icf_photo_removed', performedBy: emailFor('admin') }))
    );
  });

  it('lets the icf role log an ICF action attributed to their own auth email', async () => {
    await assertSucceeds(
      dbAs(env, 'icf').doc('icf_activityLog/icf').set(icfEntry({ action: 'icf_schools_updated', performedBy: emailFor('icf') }))
    );
  });

  it('refuses a signed-in caller attributing an ICF action to someone else', async () => {
    await assertFails(
      dbAs(env, 'admin').doc('icf_activityLog/spoof').set(icfEntry({ action: 'icf_photo_removed', performedBy: 'someone.else@church.org' }))
    );
  });
});

describe('icf_activityLog: reads are admin-only', () => {
  it('lets the admin role list the log', async () => {
    const snap = await assertSucceeds(dbAs(env, 'admin').collection('icf_activityLog').get());
    expect(snap.size).toBe(1);
  });

  it.each(ROLES.filter((r) => r !== 'admin'))('refuses the %s role listing the log', async (role) => {
    await assertFails(dbAs(env, role).collection('icf_activityLog').get());
  });

  it('refuses an unauthenticated read even though create is public', async () => {
    await assertFails(dbAnon(env).doc(EXISTING).get());
  });

  it('refuses a signed-in caller with no role document', async () => {
    await assertFails(dbAsStranger(env).doc(EXISTING).get());
  });
});

describe('icf_activityLog: the log is append-only for everyone', () => {
  it.each(ROLES)('refuses the %s role editing an existing entry', async (role) => {
    await assertFails(dbAs(env, role).doc(EXISTING).update({ details: 'rewritten' }));
  });

  it.each(ROLES)('refuses the %s role deleting an existing entry', async (role) => {
    await assertFails(dbAs(env, role).doc(EXISTING).delete());
  });
});
