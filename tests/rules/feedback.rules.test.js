// firestore.rules → feedback_requests, feedback_invites, feedback_responses,
// feedback_optouts
//
// A member answers from a public page with no account: the random token in
// their emailed link is the only credential. These tests pin down that the
// token authorises exactly one response, for that invite's person, and that
// staff can change its tracking status but never its text.
import { describe, it, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs,
  dbAs, dbAnon, assertFails, assertSucceeds,
} from './helpers.js';

const TOKEN = 'a'.repeat(32);
const invite = { requestId: 'req1', email: 'jane@example.org', name: 'Jane', subject: 'Retreat', question: 'How was it?', createdAt: 1 };
const response = (over = {}) => ({
  requestId: 'req1', email: 'jane@example.org', name: 'Jane', message: 'Loved it', status: 'pending', createdAt: 2, ...over,
});

let env;
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, {
    'feedback_requests/req1': { subject: 'Retreat', question: 'How was it?', createdAt: 1 },
    [`feedback_invites/${TOKEN}`]: invite,
    'feedback_responses/existing': response(),
  });
});

describe('feedback_invites', () => {
  it('can be fetched by its token without signing in', async () => {
    await assertSucceeds(dbAnon(env).doc(`feedback_invites/${TOKEN}`).get());
  });
  it('cannot be listed, so tokens cannot be enumerated', async () => {
    await assertFails(dbAnon(env).collection('feedback_invites').get());
    await assertFails(dbAs(env, 'admin').collection('feedback_invites').get());
  });
  it('cannot be written by any client', async () => {
    await assertFails(dbAs(env, 'admin').doc('feedback_invites/x').set(invite));
  });
});

describe('feedback_requests', () => {
  it('is readable by manager-level roles only', async () => {
    await assertSucceeds(dbAs(env, 'elder').collection('feedback_requests').get());
    await assertFails(dbAs(env, 'counter').collection('feedback_requests').get());
    await assertFails(dbAnon(env).collection('feedback_requests').get());
  });
  it('cannot be written by a client', async () => {
    await assertFails(dbAs(env, 'admin').doc('feedback_requests/x').set({ subject: 'x' }));
  });
});

describe('feedback_responses: submitting', () => {
  it('accepts one response under a valid token', async () => {
    await assertSucceeds(dbAnon(env).doc(`feedback_responses/${TOKEN}`).set(response()));
  });
  it('refuses a second write to the same token', async () => {
    await seedDocs(env, { [`feedback_responses/${TOKEN}`]: response() });
    await assertFails(dbAnon(env).doc(`feedback_responses/${TOKEN}`).set(response({ message: 'Changed' })));
  });
  it('refuses a made-up token', async () => {
    await assertFails(dbAnon(env).doc(`feedback_responses/${'b'.repeat(32)}`).set(response()));
  });
  it('refuses a response claiming to be someone else', async () => {
    await assertFails(dbAnon(env).doc(`feedback_responses/${TOKEN}`).set(response({ email: 'other@example.org' })));
  });
  it('refuses a response that arrives already marked done', async () => {
    await assertFails(dbAnon(env).doc(`feedback_responses/${TOKEN}`).set(response({ status: 'done' })));
  });
  it('refuses an empty or over-long response', async () => {
    await assertFails(dbAnon(env).doc(`feedback_responses/${TOKEN}`).set(response({ message: '' })));
    await assertFails(dbAnon(env).doc(`feedback_responses/${TOKEN}`).set(response({ message: 'x'.repeat(2001) })));
  });
  it('accepts a response of exactly the limit', async () => {
    await assertSucceeds(dbAnon(env).doc(`feedback_responses/${TOKEN}`).set(response({ message: 'x'.repeat(2000) })));
  });
});

describe('feedback_responses: tracking', () => {
  it('lets manager-level roles list responses', async () => {
    await assertSucceeds(dbAs(env, 'manager').collection('feedback_responses').get());
    await assertFails(dbAs(env, 'counter').collection('feedback_responses').get());
    await assertFails(dbAnon(env).collection('feedback_responses').get());
  });
  it('lets an elder mark a response done', async () => {
    await assertSucceeds(dbAs(env, 'elder').doc('feedback_responses/existing').update({
      status: 'done', statusUpdatedBy: 'elder@test.local', statusUpdatedAt: 3,
    }));
  });
  it('refuses an unknown status', async () => {
    await assertFails(dbAs(env, 'admin').doc('feedback_responses/existing').update({ status: 'archived' }));
  });
  it('refuses staff editing what the member wrote', async () => {
    await assertFails(dbAs(env, 'admin').doc('feedback_responses/existing').update({ message: 'Edited' }));
  });
  it('refuses a non-staff role changing status', async () => {
    await assertFails(dbAs(env, 'counter').doc('feedback_responses/existing').update({ status: 'done' }));
  });
});

describe('feedback_optouts', () => {
  it('lets the invite holder opt out their own address', async () => {
    await assertSucceeds(dbAnon(env).doc('feedback_optouts/jane@example.org').set({ token: TOKEN, createdAt: 1 }));
  });
  it("refuses opting out an address that isn't on the invite", async () => {
    await assertFails(dbAnon(env).doc('feedback_optouts/someone@example.org').set({ token: TOKEN, createdAt: 1 }));
  });
  it('refuses an opt-out with a made-up token', async () => {
    await assertFails(dbAnon(env).doc('feedback_optouts/jane@example.org').set({ token: 'nope', createdAt: 1 }));
  });
});
