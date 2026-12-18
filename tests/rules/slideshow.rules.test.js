// firestore.rules → match /slideshow_images/{imageId} and config/slideshow
//
// Graphics uploaded for the downloaded slideshow. Only the roles that build
// the slideshow (admin, slides) may list or write them; anyone may get one by
// id, for the public #/slideshow page, and an upload must be
// a JPEG data URL under the 900k-character ceiling in storage.js.
import { describe, it, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs,
  dbAs, dbAnon, assertFails, assertSucceeds, ROLES,
} from './helpers.js';

const jpeg = (chars = 100) => 'data:image/jpeg;base64,' + 'A'.repeat(chars);
const image = (over = {}) => ({ name: 'Flyer', image: jpeg(), createdAt: 1, ...over });
const SLIDESHOW_ROLES = ['admin', 'slides'];
const OTHER_ROLES = ROLES.filter((r) => !SLIDESHOW_ROLES.includes(r));

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, { 'slideshow_images/existing': image() });
});

describe('slideshow_images', () => {
  for (const role of SLIDESHOW_ROLES) {
    it(`lets ${role} upload, read and delete a graphic`, async () => {
      const db = dbAs(env, role);
      await assertSucceeds(db.doc('slideshow_images/new').set(image()));
      await assertSucceeds(db.doc('slideshow_images/existing').get());
      await assertSucceeds(db.collection('slideshow_images').get());
      await assertSucceeds(db.doc('slideshow_images/existing').delete());
    });
  }

  for (const role of OTHER_ROLES) {
    it(`refuses the ${role} role`, async () => {
      const db = dbAs(env, role);
      // viewer may list the line-up (it sees the Announcements tab) but,
      // like every other role here, may not upload or delete.
      if (role === 'viewer') await assertSucceeds(db.collection('slideshow_images').get());
      else await assertFails(db.collection('slideshow_images').get());
      await assertFails(db.doc('slideshow_images/new').set(image()));
      await assertFails(db.doc('slideshow_images/existing').delete());
    });
  }

  // The hosted #/slideshow page (ProPresenter's web view) never signs in.
  it('lets anyone get one graphic by id, but not list or write them', async () => {
    const db = dbAnon(env);
    await assertSucceeds(db.doc('slideshow_images/existing').get());
    await assertFails(db.collection('slideshow_images').get());
    await assertFails(db.doc('slideshow_images/new').set(image()));
    await assertFails(db.doc('slideshow_images/existing').delete());
  });

  it('refuses a non-JPEG payload', async () => {
    await assertFails(dbAs(env, 'slides').doc('slideshow_images/new').set(image({ image: 'data:image/png;base64,AAAA' })));
  });

  it('refuses an image over the size ceiling', async () => {
    await assertFails(dbAs(env, 'slides').doc('slideshow_images/new').set(image({ image: jpeg(900000) })));
  });
});

describe('config/slideshow', () => {
  it('lets the slides role save the line-up', async () => {
    await assertSucceeds(dbAs(env, 'slides').doc('config/slideshow').set({ slides: [{ id: 'qr', enabled: true }] }));
  });

  it('refuses the manager role saving the line-up', async () => {
    await assertFails(dbAs(env, 'manager').doc('config/slideshow').set({ slides: [] }));
  });
});

// This Sunday's songs: anyone may read them (the check-in success screen and
// #/songs are public); only the roles that build the slides may publish them.
describe('config/songs', () => {
  const songs = { date: 'November 1, 2026', songs: [{ title: 'Be Thou My Vision', sections: [] }] };
  it('lets an anonymous visitor read the songs', async () => {
    await assertSucceeds(dbAnon(env).doc('config/songs').get());
  });
  for (const role of SLIDESHOW_ROLES) {
    it(`lets ${role} publish the songs`, async () => {
      await assertSucceeds(dbAs(env, role).doc('config/songs').set(songs));
    });
  }
  for (const role of OTHER_ROLES) {
    it(`refuses ${role} publishing the songs`, async () => {
      await assertFails(dbAs(env, role).doc('config/songs').set(songs));
    });
  }
  it('refuses an anonymous write', async () => {
    await assertFails(dbAnon(env).doc('config/songs').set(songs));
  });
});

// The sermon outline typed on the Announcements tab: public read (members'
// pages lay it over the songs), written by the same roles as the songs.
describe('config/sermonOutline', () => {
  const outline = { sunday: '2026-11-29', title: 'Grace Alone', outline: '1. Dead in sin' };
  it('lets an anonymous visitor read the outline', async () => {
    await assertSucceeds(dbAnon(env).doc('config/sermonOutline').get());
  });
  for (const role of SLIDESHOW_ROLES) {
    it(`lets ${role} save the outline`, async () => {
      await assertSucceeds(dbAs(env, role).doc('config/sermonOutline').set(outline));
    });
  }
  for (const role of OTHER_ROLES) {
    it(`refuses ${role} saving the outline`, async () => {
      await assertFails(dbAs(env, role).doc('config/sermonOutline').set(outline));
    });
  }
  it('refuses an anonymous write', async () => {
    await assertFails(dbAnon(env).doc('config/sermonOutline').set(outline));
  });
});
