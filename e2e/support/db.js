// Direct Firestore access for the emulator specs.
//
// A test that only reads the DOM cannot tell "the success screen appeared"
// from "a record was written" — the check-in page shows success on some
// failure paths by design. These helpers let a spec assert the document: its
// id, its field values, and how many of them exist.
//
// Everything here talks to the emulator through firebase-admin, which bypasses
// security rules. That is deliberate: rules are covered by tests/rules, and a
// spec asserting what the app stored should not also be re-testing whether it
// was allowed to.
import admin from 'firebase-admin';
import { recordId } from './fixture-data.js';

const PROJECT = process.env.GCLOUD_PROJECT || 'demo-ibc-test';


// The same guard the seeder carries, for the same reason: these helpers delete
// documents. Neither condition can be true outside the emulator runner.
if (!process.env.FIRESTORE_EMULATOR_HOST || !PROJECT.startsWith('demo-')) {
  throw new Error(
    'e2e/support/db.js may only run against the Firestore emulator. '
    + `FIRESTORE_EMULATOR_HOST=${process.env.FIRESTORE_EMULATOR_HOST ?? '(unset)'} GCLOUD_PROJECT=${PROJECT}. `
    + 'Run the suite through scripts/run-e2e-emulator.sh.',
  );
}

const app = admin.apps.length ? admin.apps[0] : admin.initializeApp({ projectId: PROJECT });
export const db = admin.firestore(app);
export const auth = admin.auth(app);

/** All documents in a collection, as `{ id, ...data }`. */
export async function all(collection) {
  const snap = await db.collection(collection).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** Documents matching a single equality filter. */
export async function where(collection, field, value) {
  const snap = await db.collection(collection).where(field, '==', value).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** One document, or null. */
export async function getDoc(path) {
  const snap = await db.doc(path).get();
  return snap.exists ? { id: snap.id, ...snap.data() } : null;
}

export async function setDoc(path, data) {
  await db.doc(path).set(data);
}

export async function mergeDoc(path, data) {
  await db.doc(path).set(data, { merge: true });
}

export async function deleteDoc(path) {
  await db.doc(path).delete();
}

/** Delete every document in a collection. Used to isolate a spec's own writes. */
export async function clearCollection(name) {
  const snap = await db.collection(name).get();
  const docs = [...snap.docs];
  while (docs.length) {
    const batch = db.batch();
    docs.splice(0, 400).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
}

/** The check-in record the app would write for this session + email, or null. */
export async function recordFor(sessionId, email) {
  return getDoc(`records/${recordId(sessionId, email)}`);
}

/** How many check-in records exist for a session. */
export async function recordCountForSession(sessionId) {
  return (await where('records', 'sessionId', sessionId)).length;
}

/** Activity-log entries for one action, newest first. */
export async function logEntries(action) {
  const snap = await db.collection('activityLog').where('action', '==', action).get();
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
}

// ── Config helpers ────────────────────────────────────────────
// config/geofence is a single document that several rules read (the geofence
// itself and the Sunday-only window). Specs that change it must put it back,
// or they leak into whatever runs next — hence withConfig below.

export const PERMISSIVE_GEOFENCE = {
  enabled: false, sundayOnly: false, lat: null, lon: null, radiusMiles: null,
};

export async function setGeofence(config) {
  await db.doc('config/geofence').set({ ...PERMISSIVE_GEOFENCE, ...config });
}

export async function resetGeofence() {
  await db.doc('config/geofence').set(PERMISSIVE_GEOFENCE);
}

/**
 * Run `fn` with config/geofence set to `config`, then restore the permissive
 * baseline — even if `fn` throws, so one failing test cannot fail the next.
 */
export async function withGeofence(config, fn) {
  await setGeofence(config);
  try {
    return await fn();
  } finally {
    await resetGeofence();
  }
}

/**
 * Delete everything the specs created, leaving the seeded fixtures alone.
 *
 * Seeded documents all carry a sessionId beginning "seed-", so anything else in
 * records/icf_records was written by a test. Without this the ICF attendance
 * table accumulates every attendee every spec has ever checked in, and a later
 * spec that counts rows measures the history of the suite instead of its own
 * fixture. Call it from test.afterAll in any file that writes.
 */
export async function clearTestData() {
  for (const name of ['records', 'icf_records']) {
    const snap = await db.collection(name).get();
    const stray = snap.docs.filter((d) => !String(d.data().sessionId ?? '').startsWith('seed-'));
    while (stray.length) {
      const batch = db.batch();
      stray.splice(0, 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }

  // icf_photos is deliberately NOT swept here. It is keyed by email with
  // nothing to say who wrote it, and the older emulator.spec.js photo tests
  // add a photo in one test and read it back in the next — a blanket sweep
  // deletes their fixture out from under them. A spec that stores photos
  // removes its own, by email (see deletePhotos below).

  // The activity log is append-only and entirely test-generated here.
  await clearCollection('activityLog');
}

/** Remove the check-in photos a spec stored, by attendee email. */
export async function deletePhotos(emails) {
  for (const email of emails) {
    await db.doc(`icf_photos/${email.toLowerCase()}`).delete().catch(() => {});
  }
}

/** Create an auth user + role document, returning credentials to log in with. */
export async function createUser({ uid, email, password, role }) {
  try { await auth.deleteUser(uid); } catch { /* not there yet */ }
  await auth.createUser({ uid, email, password });
  await db.doc(`users/${uid}`).set({ email, role, createdAt: Date.now(), createdBy: 'spec' });
  return { email, password };
}

export async function deleteUser(uid) {
  try { await auth.deleteUser(uid); } catch { /* already gone */ }
  await db.doc(`users/${uid}`).delete().catch(() => {});
}
