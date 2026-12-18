// firestore.rules → match /config/{configId}
//
// config/geofence is the one document that decides whether a check-in is
// location-checked at all, and whether the Sunday window applies. Anyone who
// can write it can switch both off, so write access is admin-only — with a
// single documented carve-out for the ICF role on config/icfSchools, which the
// ICF Schools tab edits.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs, readDocAsAdminSdk,
  dbAs, dbAnon, dbAsStranger, assertFails, assertSucceeds,
  ROLES, NON_ADMIN_ROLES,
} from './helpers.js';

const geofence = (over = {}) => ({
  enabled: true,
  latitude: 34.0522,
  longitude: -118.2437,
  radiusMiles: 0.25,
  sundayOnly: true,
  ...over,
});

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, {
    'config/geofence': geofence(),
    'config/icfSchools': { schools: ['UCLA', 'USC'] },
  });
});

describe('config: public read', () => {
  it('lets an unauthenticated check-in page read the geofence radius', async () => {
    const snap = await assertSucceeds(dbAnon(env).doc('config/geofence').get());
    expect(snap.data().radiusMiles).toBe(0.25);
  });

  it('lets an unauthenticated ICF check-in page read the school list', async () => {
    const snap = await assertSucceeds(dbAnon(env).doc('config/icfSchools').get());
    expect(snap.data().schools).toEqual(['UCLA', 'USC']);
  });

  it.each(ROLES)('lets the %s role read config/geofence', async (role) => {
    await assertSucceeds(dbAs(env, role).doc('config/geofence').get());
  });
});

describe('config: only an admin may change the geofence', () => {
  it('lets an admin disable the geofence', async () => {
    await assertSucceeds(dbAs(env, 'admin').doc('config/geofence').set(geofence({ enabled: false })));
    expect((await readDocAsAdminSdk(env, 'config/geofence')).enabled).toBe(false);
  });

  it('lets an admin create a config document that did not exist', async () => {
    await assertSucceeds(dbAs(env, 'admin').doc('config/announcements').set({ slides: [] }));
  });

  it('lets an admin delete a config document', async () => {
    await assertSucceeds(dbAs(env, 'admin').doc('config/icfSchools').delete());
  });

  it.each(NON_ADMIN_ROLES)('refuses the %s role widening the geofence radius', async (role) => {
    await assertFails(dbAs(env, role).doc('config/geofence').update({ radiusMiles: 9999 }));
  });

  it.each(NON_ADMIN_ROLES)('refuses the %s role deleting config/geofence', async (role) => {
    await assertFails(dbAs(env, role).doc('config/geofence').delete());
  });

  it('refuses an unauthenticated write to config/geofence', async () => {
    await assertFails(dbAnon(env).doc('config/geofence').update({ enabled: false }));
  });

  it('refuses a signed-in caller with no role document', async () => {
    await assertFails(dbAsStranger(env).doc('config/geofence').update({ enabled: false }));
  });
});

describe('config: the slides role can edit the two slide documents it owns', () => {
  // TABS_BY_ROLE gives the slides role exactly ['qr', 'announcements'], and the
  // Announcements tab renders two editors whose Save buttons call
  // saveSlideContent() -> config/slideContent and
  // saveAnnouncementsSlideContent() -> config/announcementsSlide. Without a
  // carve-out the role's only writable surface is denied and both editors fail.
  it('lets the slides role save the announcement slide content', async () => {
    await assertSucceeds(
      dbAs(env, 'slides').doc('config/slideContent').set({ title: 'Welcome', entries: [] })
    );
    expect((await readDocAsAdminSdk(env, 'config/slideContent')).title).toBe('Welcome');
  });

  it('lets the slides role save the announcements slide content', async () => {
    await assertSucceeds(
      dbAs(env, 'slides').doc('config/announcementsSlide').set({ title: 'Announcements', entries: [] })
    );
    expect((await readDocAsAdminSdk(env, 'config/announcementsSlide')).title).toBe('Announcements');
  });

  it('refuses the slides role touching config/geofence', async () => {
    await assertFails(dbAs(env, 'slides').doc('config/geofence').update({ enabled: false }));
  });

  it('refuses the slides role editing the ICF school list', async () => {
    await assertFails(dbAs(env, 'slides').doc('config/icfSchools').set({ schools: ['UCLA'] }));
  });

  it('refuses the slides role creating an unrelated config document', async () => {
    await assertFails(dbAs(env, 'slides').doc('config/somethingElse').set({ x: 1 }));
  });

  it('refuses the icf role editing the announcement slide content', async () => {
    await assertFails(dbAs(env, 'icf').doc('config/slideContent').set({ title: 'Hijacked', entries: [] }));
  });

  it('refuses the manager role editing the announcement slide content', async () => {
    await assertFails(dbAs(env, 'manager').doc('config/slideContent').set({ title: 'Nope', entries: [] }));
  });

  it('refuses an unauthenticated write to the announcement slide content', async () => {
    await assertFails(dbAnon(env).doc('config/slideContent').set({ title: 'Nope', entries: [] }));
  });
});

describe('config: the ICF carve-out is scoped to icfSchools', () => {
  it('lets the icf role rewrite the school list', async () => {
    await assertSucceeds(dbAs(env, 'icf').doc('config/icfSchools').set({ schools: ['UCLA', 'UCI'] }));
    expect((await readDocAsAdminSdk(env, 'config/icfSchools')).schools).toEqual(['UCLA', 'UCI']);
  });

  it('refuses the icf role touching config/geofence', async () => {
    await assertFails(dbAs(env, 'icf').doc('config/geofence').update({ enabled: false }));
  });

  it('refuses the icf role creating an unrelated config document', async () => {
    await assertFails(dbAs(env, 'icf').doc('config/announcements').set({ slides: [] }));
  });

  it('refuses the manager role editing the school list', async () => {
    await assertFails(dbAs(env, 'manager').doc('config/icfSchools').set({ schools: ['UCLA'] }));
  });

  it('refuses an unauthenticated write to the school list', async () => {
    await assertFails(dbAnon(env).doc('config/icfSchools').set({ schools: ['UCLA'] }));
  });
});
