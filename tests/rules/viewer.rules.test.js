// firestore.rules → the read-only `viewer` role (isViewer / canStaffRead)
//
// viewer exists to show the app to someone outside the church: it reads what
// the non-ICF staff tabs read and writes nothing. These tests pin both halves,
// and the two things it must never reach even read-only: the ICF collections
// and the pastoral follow-up notes.
import { describe, it, beforeAll, beforeEach, afterAll } from 'vitest';
import {
  getTestEnv, teardownTestEnv, resetAndSeedRoles, seedDocs,
  dbAs, assertFails, assertSucceeds, validMember, validRecord, validPhoto,
} from './helpers.js';

let env;
const db = () => dbAs(env, 'viewer');
beforeAll(async () => { env = await getTestEnv(); });
afterAll(async () => { await teardownTestEnv(); });
beforeEach(async () => {
  await resetAndSeedRoles(env);
  await seedDocs(env, {
    'members/m1': validMember(),
    'former_members/f1': validMember({ email: 'gone@example.com' }),
    'records/r1': validRecord(),
    'headcount/2026-12-06': { count: 120 },
    'automation_reports/latest': { passed: 1 },
    'feedback_requests/q1': { subject: 'x' },
    'feedback_responses/t1': { message: 'hi' },
    'slideshow_images/i1': { image: 'data:image/jpeg;base64,AA' },
    'config/geofence': { radius: 100 },
    'followups/fu1': { memberEmail: 'a@example.com' },
    'icf_contacts/a@example.com': { phone: '1' },
    'icf_photos/a@example.com': validPhoto(),
    'icf_archived/a@example.com': { at: 1 },
    'activityLog/l1': { action: 'check_in' },
    'users/uid-admin': { role: 'admin', email: 'admin@test.local' },
  });
});

describe('viewer: reads the non-ICF staff tabs', () => {
  it.each([
    'members', 'former_members', 'records', 'headcount', 'automation_reports',
    'feedback_requests', 'feedback_responses', 'slideshow_images',
  ])('lists %s', async (col) => {
    await assertSucceeds(db().collection(col).get());
  });
});

describe('viewer: never reaches ICF, pastoral notes, logs or accounts', () => {
  it.each([
    'followups', 'icf_contacts', 'icf_photos', 'icf_archived', 'activityLog', 'users', 'checkin_keys',
  ])('refuses listing %s', async (col) => {
    await assertFails(db().collection(col).get());
  });
});

describe('viewer: writes nothing', () => {
  it.each([
    ['members/m1', { firstName: 'Changed' }],
    ['former_members/f1', { firstName: 'Changed' }],
    ['records/r1', { firstName: 'Changed' }],
    ['headcount/2026-12-06', { count: 1 }],
    ['config/geofence', { radius: 1 }],
    ['feedback_responses/t1', { status: 'done' }],
    ['slideshow_images/i1', { image: 'data:image/jpeg;base64,BB' }],
  ])('refuses updating %s', async (path, data) => {
    await assertFails(db().doc(path).update(data));
  });
  it('refuses adding a member', async () => {
    await assertFails(db().doc('members/new').set(validMember({ email: 'new@example.com' })));
  });
  it('refuses deleting a member or a slideshow image', async () => {
    await assertFails(db().doc('members/m1').delete());
    await assertFails(db().doc('slideshow_images/i1').delete());
  });
  it('refuses rotating the QR token', async () => {
    await assertFails(db().doc('tokens/current').set({ weekStart: 'x', expires: 1 }));
  });
});
