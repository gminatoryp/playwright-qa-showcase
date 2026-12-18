// firestore.rules → match /icf_photos, /icf_archived, /icf_contacts
//
// These three are the ICF-staff collections. icf_photos is the odd one out: it
// is written from the unauthenticated check-in page, so it carries the tightest
// payload validation in the whole ruleset (exactly two fields, a JPEG data URL,
// and a size ceiling that mirrors PHOTO_MAX_CHARS). Reads are staff-only in all
// three — these are pictures of, and contact details for, real students.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs, readDocAsAdminSdk,
  dbAs, dbAnon, dbAsStranger, assertFails, assertSucceeds,
  ICF_STAFF_ROLES, NON_ICF_STAFF_ROLES, validPhoto, jpegOfLength, TINY_JPEG,
} from './helpers.js';

const EMAIL_KEY = 'grace.kim@example.com';
const PHOTO = `icf_photos/${EMAIL_KEY}`;
const ARCHIVED = `icf_archived/${EMAIL_KEY}`;
const CONTACT = `icf_contacts/${EMAIL_KEY}`;

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, {
    [PHOTO]: validPhoto(),
    [ARCHIVED]: { archivedAt: 1756000000000, archivedBy: 'icf@test.local' },
    [CONTACT]: { phone: '555-0100', altEmail: 'grace.alt@example.com' },
  });
});

describe('icf_photos: reads are staff-only', () => {
  it.each(ICF_STAFF_ROLES)('lets the %s role read a stored photo', async (role) => {
    const snap = await assertSucceeds(dbAs(env, role).doc(PHOTO).get());
    expect(snap.data().photo.startsWith('data:image/jpeg;base64,')).toBe(true);
  });

  it.each(NON_ICF_STAFF_ROLES)('refuses the %s role reading a student photo', async (role) => {
    await assertFails(dbAs(env, role).doc(PHOTO).get());
  });

  it('refuses an unauthenticated read — check-in never reads a photo back', async () => {
    await assertFails(dbAnon(env).doc(PHOTO).get());
  });

  it('refuses a signed-in caller with no role document', async () => {
    await assertFails(dbAsStranger(env).doc(PHOTO).get());
  });
});

describe('icf_photos: the unauthenticated upload payload is pinned down', () => {
  const NEW = 'icf_photos/daniel.cho@example.com';

  it('accepts a well-formed JPEG upload from the check-in page', async () => {
    await assertSucceeds(dbAnon(env).doc(NEW).set(validPhoto()));
    expect((await readDocAsAdminSdk(env, NEW)).photo).toBe(TINY_JPEG);
  });

  it('accepts a photo of exactly the 150,000-character ceiling', async () => {
    await assertSucceeds(dbAnon(env).doc(NEW).set(validPhoto({ photo: jpegOfLength(150000) })));
    expect((await readDocAsAdminSdk(env, NEW)).photo).toHaveLength(150000);
  });

  it('refuses a photo one character over the ceiling', async () => {
    await assertFails(dbAnon(env).doc(NEW).set(validPhoto({ photo: jpegOfLength(150001) })));
  });

  it('refuses a PNG data URL — only JPEG is accepted', async () => {
    await assertFails(dbAnon(env).doc(NEW).set(validPhoto({ photo: 'data:image/png;base64,iVBORw0KGgo=' })));
  });

  it('refuses a bare string that is not a data URL', async () => {
    await assertFails(dbAnon(env).doc(NEW).set(validPhoto({ photo: 'https://example.com/evil.jpg' })));
  });

  it('refuses a non-string photo', async () => {
    await assertFails(dbAnon(env).doc(NEW).set(validPhoto({ photo: 12345 })));
  });

  it('refuses a non-numeric updatedAt', async () => {
    await assertFails(dbAnon(env).doc(NEW).set(validPhoto({ updatedAt: '1756000000000' })));
  });

  it('refuses a payload missing updatedAt', async () => {
    await assertFails(dbAnon(env).doc(NEW).set({ photo: TINY_JPEG }));
  });

  it('refuses a payload missing photo', async () => {
    await assertFails(dbAnon(env).doc(NEW).set({ updatedAt: 1756000000000 }));
  });

  it('refuses any extra field smuggled in alongside the photo', async () => {
    await assertFails(dbAnon(env).doc(NEW).set(validPhoto({ role: 'admin' })));
  });

  it('refuses an unauthenticated delete of a photo', async () => {
    await assertFails(dbAnon(env).doc(PHOTO).delete());
  });
});

describe('icf_photos: staff writes', () => {
  it.each(ICF_STAFF_ROLES)('lets the %s role replace a photo without the payload constraints', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(PHOTO).set({ photo: 'anything', note: 'replaced by staff' }));
  });

  it.each(ICF_STAFF_ROLES)('lets the %s role delete a photo', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(PHOTO).delete());
  });

  it.each(NON_ICF_STAFF_ROLES)('refuses the %s role deleting a photo', async (role) => {
    await assertFails(dbAs(env, role).doc(PHOTO).delete());
  });

  it.each(NON_ICF_STAFF_ROLES)('refuses the %s role writing an unconstrained photo payload', async (role) => {
    await assertFails(dbAs(env, role).doc(PHOTO).set({ photo: 'anything' }));
  });
});

describe('icf_archived: staff-only in both directions', () => {
  it.each(ICF_STAFF_ROLES)('lets the %s role read an archive tombstone', async (role) => {
    const snap = await assertSucceeds(dbAs(env, role).doc(ARCHIVED).get());
    expect(snap.data().archivedBy).toBe('icf@test.local');
  });

  it.each(ICF_STAFF_ROLES)('lets the %s role archive an attender', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(`icf_archived/new-${role}@example.com`).set({ archivedAt: 1 }));
  });

  it.each(ICF_STAFF_ROLES)('lets the %s role update an archive tombstone', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(ARCHIVED).update({ archivedAt: 2 }));
  });

  it.each(ICF_STAFF_ROLES)('lets the %s role restore an attender by deleting the tombstone', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(ARCHIVED).delete());
  });

  it.each(NON_ICF_STAFF_ROLES)('refuses the %s role reading an archive tombstone', async (role) => {
    await assertFails(dbAs(env, role).doc(ARCHIVED).get());
  });

  it.each(NON_ICF_STAFF_ROLES)('refuses the %s role archiving an attender', async (role) => {
    await assertFails(dbAs(env, role).doc('icf_archived/x@example.com').set({ archivedAt: 1 }));
  });

  it.each(NON_ICF_STAFF_ROLES)('refuses the %s role updating an archive tombstone', async (role) => {
    await assertFails(dbAs(env, role).doc(ARCHIVED).update({ archivedAt: 2 }));
  });

  it.each(NON_ICF_STAFF_ROLES)('refuses the %s role deleting an archive tombstone', async (role) => {
    await assertFails(dbAs(env, role).doc(ARCHIVED).delete());
  });

  it('refuses an unauthenticated read', async () => {
    await assertFails(dbAnon(env).doc(ARCHIVED).get());
  });

  it('refuses an unauthenticated create', async () => {
    await assertFails(dbAnon(env).doc('icf_archived/x@example.com').set({ archivedAt: 1 }));
  });

  it('refuses an unauthenticated update', async () => {
    await assertFails(dbAnon(env).doc(ARCHIVED).update({ archivedAt: 2 }));
  });

  it('refuses an unauthenticated delete', async () => {
    await assertFails(dbAnon(env).doc(ARCHIVED).delete());
  });
});

describe('icf_contacts: staff-only in both directions', () => {
  it.each(ICF_STAFF_ROLES)('lets the %s role read a phone number', async (role) => {
    const snap = await assertSucceeds(dbAs(env, role).doc(CONTACT).get());
    expect(snap.data().phone).toBe('555-0100');
  });

  it.each(ICF_STAFF_ROLES)('lets the %s role add a contact', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(`icf_contacts/new-${role}@example.com`).set({ phone: '555-0199' }));
  });

  it.each(ICF_STAFF_ROLES)('lets the %s role update a contact', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(CONTACT).update({ phone: '555-0111' }));
  });

  it.each(ICF_STAFF_ROLES)('lets the %s role delete a contact', async (role) => {
    await assertSucceeds(dbAs(env, role).doc(CONTACT).delete());
  });

  it.each(NON_ICF_STAFF_ROLES)('refuses the %s role reading a contact', async (role) => {
    await assertFails(dbAs(env, role).doc(CONTACT).get());
  });

  it.each(NON_ICF_STAFF_ROLES)('refuses the %s role creating a contact', async (role) => {
    await assertFails(dbAs(env, role).doc('icf_contacts/x@example.com').set({ phone: '555' }));
  });

  it.each(NON_ICF_STAFF_ROLES)('refuses the %s role updating a contact', async (role) => {
    await assertFails(dbAs(env, role).doc(CONTACT).update({ phone: '555' }));
  });

  it.each(NON_ICF_STAFF_ROLES)('refuses the %s role deleting a contact', async (role) => {
    await assertFails(dbAs(env, role).doc(CONTACT).delete());
  });

  it('refuses an unauthenticated read of a student phone number', async () => {
    await assertFails(dbAnon(env).doc(CONTACT).get());
  });

  it('refuses an unauthenticated create', async () => {
    await assertFails(dbAnon(env).doc('icf_contacts/x@example.com').set({ phone: '555' }));
  });

  it('refuses an unauthenticated update', async () => {
    await assertFails(dbAnon(env).doc(CONTACT).update({ phone: '555' }));
  });

  it('refuses an unauthenticated delete', async () => {
    await assertFails(dbAnon(env).doc(CONTACT).delete());
  });
});
