// Sunday check-in — the single submit path that carries membership validation,
// duplicate detection, the alternative-email branch and the request forms.
//
// These assert the record, not the screen. The check-in page shows the success
// screen on several failure paths by design (a dropped connection must not tell
// a member they were turned away), so "You’re Checked In" on its own proves
// nothing about whether anything was stored.
import { test, expect, fx, newCheckinContext } from '../support/test.js';
import * as db from '../support/db.js';
import { sundayToken, checkinUrl } from '../support/tokens.js';
import { MEMBERS, NON_MEMBER, ALT_EMAIL_MEMBER, ALT_EMAIL_TYPED, recordId } from '../support/fixture-data.js';

const MEMBER = MEMBERS[0];

test.describe('Sunday check-in', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  // Leave the database as the seeder left it, so the next spec measures its own
  // fixture rather than everything this one checked in.
  test.afterAll(async () => { await db.clearTestData(); });

  test('writes one record with the roster\'s own name and email', async ({ checkinPage }) => {
    const token = sundayToken();
    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn(MEMBER);

    await expect(checkinPage.success).toBeVisible();

    const record = await db.recordFor(token.sessionId, MEMBER.email);
    expect(record, 'no record was written for a valid check-in').not.toBeNull();
    expect(record.firstName).toBe(MEMBER.firstName);
    expect(record.lastName).toBe(MEMBER.lastName);
    expect(record.email).toBe(MEMBER.email);
    expect(record.weekStart).toBe(token.weekStart);
    expect(record.sessionId).toBe(token.sessionId);
    expect(typeof record.timestamp).toBe('number');
  });

  test('matches a member regardless of case and surrounding whitespace', async ({ checkinPage }) => {
    const token = sundayToken();
    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn({
      firstName: `  ${MEMBER.firstName.toUpperCase()}  `,
      lastName: MEMBER.lastName.toLowerCase(),
      email: `  ${MEMBER.email.toUpperCase()}  `,
    });

    await expect(checkinPage.success).toBeVisible();

    // The stored record must carry the roster's canonical spelling, not what
    // was typed — otherwise the same person accumulates several spellings and
    // the reports count them separately.
    const record = await db.recordFor(token.sessionId, MEMBER.email);
    expect(record).not.toBeNull();
    expect(record.firstName).toBe(MEMBER.firstName);
    expect(record.email).toBe(MEMBER.email);
  });

  test('refuses someone who is not on the roster, and writes no record', async ({ checkinPage }) => {
    const token = sundayToken();
    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn(NON_MEMBER);

    await expect(checkinPage.error).toContainText('find you on our member list');
    await expect(checkinPage.success).toHaveCount(0);
    expect(await db.recordCountForSession(token.sessionId)).toBe(0);
  });

  test('refuses a submit with any field empty', async ({ checkinPage }) => {
    const token = sundayToken();
    await checkinPage.open(checkinUrl(token));
    await checkinPage.waitForForm();

    // Only the email is left blank. The browser's own required-field handling
    // stops the submit before the app sees it, which is the behaviour that
    // matters: nothing is written and the form stays put.
    await checkinPage.firstName.fill(MEMBER.firstName);
    await checkinPage.lastName.fill(MEMBER.lastName);
    await checkinPage.submit.click();

    await expect(checkinPage.firstName).toBeVisible();
    await expect(checkinPage.success).toHaveCount(0);
    expect(await db.recordCountForSession(token.sessionId)).toBe(0);
  });

  test('refuses an email with no @ in it', async ({ checkinPage }) => {
    const token = sundayToken();
    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn({ ...MEMBER, email: 'not-an-email' });

    await expect(checkinPage.success).toHaveCount(0);
    expect(await db.recordCountForSession(token.sessionId)).toBe(0);
  });

  test('caps a pasted over-long name at 100 characters', async ({ checkinPage }) => {
    await checkinPage.open(checkinUrl(sundayToken()));
    await checkinPage.waitForForm();
    await checkinPage.firstName.fill('x'.repeat(150));
    expect(await checkinPage.firstName.inputValue()).toHaveLength(100);
  });

  test('caps a pasted over-long email at 254 characters', async ({ checkinPage }) => {
    await checkinPage.open(checkinUrl(sundayToken()));
    await checkinPage.waitForForm();
    await checkinPage.email.fill(`${'x'.repeat(300)}@example.com`);
    expect(await checkinPage.email.inputValue()).toHaveLength(254);
  });

  test('one member checking in twice on a QR session leaves exactly one record', async ({ checkinPage, browser }) => {
    const token = sundayToken();
    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn(MEMBER);
    await expect(checkinPage.success).toBeVisible();

    // The same person, the same code, on a second device — so this measures
    // the deterministic document id rather than the browser's memory of them.
    const second = await newCheckinContext(browser);
    try {
      await second.checkinPage.open(checkinUrl(token));
      await second.checkinPage.checkIn(MEMBER);
      await expect(second.checkinPage.success).toBeVisible();
    } finally {
      await second.context.close();
    }

    expect(await db.recordCountForSession(token.sessionId)).toBe(1);
  });

  test('a returning member is checked in automatically on their next visit', async ({ checkinPage }) => {
    // First visit teaches this browser who they are...
    const first = sundayToken();
    await checkinPage.open(checkinUrl(first));
    await checkinPage.checkIn(MEMBER);
    await expect(checkinPage.success).toBeVisible();

    // ...and the next QR session signs them in without a form.
    const second = sundayToken();
    await checkinPage.open(checkinUrl(second));
    await expect(checkinPage.success).toBeVisible();
    await expect(checkinPage.successName).toContainText(MEMBER.firstName);

    const record = await db.recordFor(second.sessionId, MEMBER.email);
    expect(record, 'the automatic check-in wrote no record').not.toBeNull();
    expect(record.weekStart).toBe(second.weekStart);
  });

  test('a session is auto-submitted only once, then shows the pre-filled form', async ({ checkinPage }) => {
    const token = sundayToken();

    // A manual check-in teaches the browser the identity but does not mark the
    // session attempted — only the automatic path does that.
    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn(MEMBER);
    await expect(checkinPage.success).toBeVisible();

    // So re-opening it submits automatically, and marks it.
    await checkinPage.open(checkinUrl(token));
    await expect(checkinPage.success).toBeVisible();

    // Once marked, the same session stops auto-submitting and offers the
    // pre-filled form instead — the guard that stops a reopened tab from
    // re-submitting on every load.
    await checkinPage.open(checkinUrl(token));
    await expect(checkinPage.rememberedBar).toBeVisible();
    expect(await checkinPage.firstName.inputValue()).toBe(MEMBER.firstName);
    expect(await checkinPage.email.inputValue()).toBe(MEMBER.email);

    // All of that is still one record.
    expect(await db.recordCountForSession(token.sessionId)).toBe(1);
  });

  test('"Not you?" clears the remembered identity and empties the form', async ({ checkinPage }) => {
    const token = sundayToken();
    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn(MEMBER);
    await expect(checkinPage.success).toBeVisible();
    // Second load auto-submits and marks the session; third shows the form.
    await checkinPage.open(checkinUrl(token));
    await expect(checkinPage.success).toBeVisible();
    await checkinPage.open(checkinUrl(token));
    await expect(checkinPage.rememberedBar).toBeVisible();

    await checkinPage.notYou.click();

    await expect(checkinPage.rememberedBar).toHaveCount(0);
    expect(await checkinPage.firstName.inputValue()).toBe('');
    expect(await checkinPage.lastName.inputValue()).toBe('');
    expect(await checkinPage.email.inputValue()).toBe('');
  });

  test('two members on one QR session each get their own record', async ({ checkinPage, browser }) => {
    // addRecord builds its document id by replacing @ and . in the email. Two
    // different addresses must still produce two different ids, or one member
    // silently overwrites the other's attendance.
    const token = sundayToken();
    const [a, b] = [MEMBERS[1], MEMBERS[2]];

    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn(a);
    await expect(checkinPage.success).toBeVisible();

    // Their own phone — otherwise this browser signs b in as a.
    const second = await newCheckinContext(browser);
    try {
      await second.checkinPage.open(checkinUrl(token));
      await second.checkinPage.checkIn(b);
      await expect(second.checkinPage.success).toBeVisible();
    } finally {
      await second.context.close();
    }

    expect(await db.recordCountForSession(token.sessionId)).toBe(2);
    expect(await db.recordFor(token.sessionId, a.email)).not.toBeNull();
    expect(await db.recordFor(token.sessionId, b.email)).not.toBeNull();
    expect(recordId(token.sessionId, a.email)).not.toBe(recordId(token.sessionId, b.email));
  });

  test('offers the alternative-email confirmation when the name matches but the email does not', async ({ checkinPage }) => {
    const token = sundayToken();
    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn({
      firstName: ALT_EMAIL_MEMBER.firstName,
      lastName: ALT_EMAIL_MEMBER.lastName,
      email: ALT_EMAIL_TYPED,
    });

    await expect(checkinPage.altEmailForm).toBeVisible();
    await expect(checkinPage.altEmailForm).toContainText(ALT_EMAIL_MEMBER.email);
    // Nothing is written until they confirm.
    expect(await db.recordCountForSession(token.sessionId)).toBe(0);
  });

  test('confirming the alternative email records the check-in under the roster email', async ({ checkinPage }) => {
    const token = sundayToken();
    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn({
      firstName: ALT_EMAIL_MEMBER.firstName,
      lastName: ALT_EMAIL_MEMBER.lastName,
      email: ALT_EMAIL_TYPED,
    });
    await expect(checkinPage.altEmailForm).toBeVisible();
    await checkinPage.altEmailConfirm.click();

    await expect(checkinPage.success).toBeVisible();

    // The record is keyed to the roster's email, not the one that was typed.
    expect(await db.recordFor(token.sessionId, ALT_EMAIL_MEMBER.email)).not.toBeNull();
    expect(await db.recordFor(token.sessionId, ALT_EMAIL_TYPED)).toBeNull();

    // And the request is logged, so an admin can reconcile the two addresses.
    const logs = await db.logEntries('alternative_email_request');
    expect(logs.some((l) => (l.details ?? '').includes(ALT_EMAIL_TYPED))).toBe(true);
  });

  test('declining the alternative email writes nothing and returns to the form', async ({ checkinPage }) => {
    const token = sundayToken();
    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn({
      firstName: ALT_EMAIL_MEMBER.firstName,
      lastName: ALT_EMAIL_MEMBER.lastName,
      email: ALT_EMAIL_TYPED,
    });
    await expect(checkinPage.altEmailForm).toBeVisible();
    await checkinPage.altEmailDeny.click();

    await expect(checkinPage.firstName).toBeVisible();
    expect(await db.recordCountForSession(token.sessionId)).toBe(0);
  });

  test('a non-member can file a request to be added to the roster', async ({ checkinPage }) => {
    const token = sundayToken();
    const applicant = { firstName: 'Pat', lastName: 'Applicant', email: `pat.${Date.now()}@example.com` };

    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn(applicant);
    await expect(checkinPage.error).toContainText('find you on our member list');

    await checkinPage.addToListButton.click();
    await expect(checkinPage.addToListForm).toBeVisible();
    await checkinPage.addToListSubmit.click();
    await expect(checkinPage.requestSent).toBeVisible();

    // The request is a log entry for the admin — not a member, and not a record.
    const logs = await db.logEntries('member_add_request');
    expect(logs.some((l) => (l.details ?? '').includes(applicant.email))).toBe(true);
    expect(await db.recordCountForSession(token.sessionId)).toBe(0);
    expect(await db.where('members', 'email', applicant.email)).toHaveLength(0);
  });

  test('a member whose details are wrong can file a correction request', async ({ checkinPage }) => {
    const token = sundayToken();
    const typed = { firstName: 'Wrong', lastName: 'Spelling', email: `wrong.${Date.now()}@example.com` };

    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn(typed);
    await expect(checkinPage.error).toContainText('find you on our member list');

    await checkinPage.correctionButton.click();
    await expect(checkinPage.correctionForm).toBeVisible();
    await checkinPage.correctionSubmit.click();
    await expect(checkinPage.requestSent).toBeVisible();

    const logs = await db.logEntries('correction_request');
    expect(logs.some((l) => (l.details ?? '').includes(typed.email))).toBe(true);
  });

  test('a failed lookup is logged so an admin can back-fill it', async ({ checkinPage }) => {
    const token = sundayToken();
    const stranger = { firstName: 'Un', lastName: 'Known', email: `unknown.${Date.now()}@example.com` };

    await checkinPage.open(checkinUrl(token));
    await checkinPage.checkIn(stranger);
    await expect(checkinPage.error).toContainText('find you on our member list');

    // The entered identity has to survive into the log, or a rejected check-in
    // leaves no trace of who was turned away.
    await expect.poll(async () => {
      const logs = await db.logEntries('checkin_error');
      return logs.some((l) => (l.details ?? '').includes(stranger.email));
    }, { message: 'no checkin_error log entry for the rejected attempt' }).toBe(true);
  });
});
