// Head count entry, and the two projector views.
//
// The head count is a single number per week keyed by the Monday of that week,
// so the thing worth asserting is the document it lands in — a count filed
// under the wrong key is invisible to every report that looks for it.
import { test, expect, fx } from '../support/test.js';
import * as db from '../support/db.js';
import { SEED_PASSWORD, weekStartOf, weekStartBack } from '../support/fixture-data.js';

test.describe('head count', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  const thisWeek = weekStartOf();

  // The Head Count tab always works on the CURRENT calendar week, which is not
  // where the seeded attendance fixtures live — those hang off the most recent
  // past Sunday so the reports can assert them. So these tests own this week's
  // document outright: set it up, and put the emulator back as it was.
  async function withThisWeek(existing, fn) {
    const original = await db.getDoc(`headcount/${thisWeek}`);
    if (existing) {
      await db.setDoc(`headcount/${thisWeek}`, existing);
    } else {
      await db.deleteDoc(`headcount/${thisWeek}`).catch(() => {});
    }
    try {
      await fn();
    } finally {
      if (original) {
        const { id, ...data } = original;
        await db.setDoc(`headcount/${thisWeek}`, data);
      } else {
        await db.deleteDoc(`headcount/${thisWeek}`).catch(() => {});
      }
    }
  }

  const withNoCountThisWeek = (fn) => withThisWeek(null, fn);

  test('a counter saves the week\'s count against this week\'s key', async ({ page, loginPage, dashboard }) => {
    await withNoCountThisWeek(async () => {
      await loginPage.signIn('counter@test.local', SEED_PASSWORD);
      await dashboard.waitForLoad();
      await dashboard.openTab('counter');

      await page.getByTestId('headcount-input').fill('137');
      await page.getByTestId('headcount-save').click();
      await page.getByTestId('headcount-confirm').click();

      await expect.poll(async () => (await db.getDoc(`headcount/${thisWeek}`))?.count,
        { message: 'the head count was not written to this week' }).toBe(137);

      const stored = await db.getDoc(`headcount/${thisWeek}`);
      expect(stored.recordedBy).toBe('counter@test.local');
      // Filed under the Monday key, not some other day — a count under the
      // wrong key is invisible to every report that looks for it.
      expect(stored.weekStart ?? thisWeek).toBe(thisWeek);
    });
  });

  test('refuses an empty count', async ({ page, loginPage, dashboard }) => {
    await withNoCountThisWeek(async () => {
      await loginPage.signIn('counter@test.local', SEED_PASSWORD);
      await dashboard.waitForLoad();
      await dashboard.openTab('counter');

      await page.getByTestId('headcount-save').click();

      // A note alone is now a valid save, so an empty form is refused for
      // being empty rather than for the count specifically.
      await expect(page.getByTestId('headcount-error')).toHaveText('Enter a count, a note, or both.');
      expect(await db.getDoc(`headcount/${thisWeek}`)).toBeNull();
    });
  });

  test('refuses letters typed into the count', async ({ page, loginPage, dashboard }) => {
    await withNoCountThisWeek(async () => {
      await loginPage.signIn('counter@test.local', SEED_PASSWORD);
      await dashboard.waitForLoad();
      await dashboard.openTab('counter');

      // type=number discards non-numeric keystrokes, so the field stays empty
      // and the app's own guard is what refuses the submit. Typed rather than
      // filled, because fill() rejects letters on a number input outright.
      await page.getByTestId('headcount-input').pressSequentially('abc');
      expect(await page.getByTestId('headcount-input').inputValue()).toBe('');

      await page.getByTestId('headcount-save').click();
      await expect(page.getByTestId('headcount-error')).toHaveText('Enter a count, a note, or both.');
      expect(await db.getDoc(`headcount/${thisWeek}`)).toBeNull();
    });
  });

  test('refuses a negative count', async ({ page, loginPage, dashboard }) => {
    await withNoCountThisWeek(async () => {
      await loginPage.signIn('counter@test.local', SEED_PASSWORD);
      await dashboard.waitForLoad();
      await dashboard.openTab('counter');

      await page.getByTestId('headcount-input').fill('-5');
      await page.getByTestId('headcount-save').click();

      // min="0" means the browser blocks the submit before the app sees it, so
      // there is no app error to read — what matters is that nothing is saved
      // and the form is still waiting.
      await expect(page.getByTestId('headcount-input')).toBeVisible();
      await expect(page.getByTestId('headcount-confirm')).toHaveCount(0);
      expect(await db.getDoc(`headcount/${thisWeek}`)).toBeNull();
    });
  });

  test('shows the count already recorded for this week rather than an empty form', async ({ page, loginPage, dashboard }) => {
    await withThisWeek({ weekStart: thisWeek, count: 163, recordedBy: 'seed@test.local', updatedAt: Date.now() }, async () => {
      await loginPage.signIn('counter@test.local', SEED_PASSWORD);
      await dashboard.waitForLoad();
      await dashboard.openTab('counter');

      await expect(page.getByTestId('headcount-value')).toHaveText('163');
      await expect(page.getByTestId('headcount-recorded-by')).toContainText('seed@test.local');
      await expect(page.getByTestId('headcount-edit')).toBeVisible();
    });
  });

  test('an edit replaces this week\'s count and leaves last week\'s alone', async ({ page, loginPage, dashboard }) => {
    // Far enough back that it cannot be one of the weeks the reports fixtures
    // own — weekStartBack(1) is reportWeek(0) on most days, and borrowing it
    // deleted a head count the reports spec asserts.
    const otherWeek = weekStartBack(30);
    await db.setDoc(`headcount/${otherWeek}`, {
      weekStart: otherWeek, count: 99, recordedBy: 'spec', updatedAt: Date.now(),
    });

    await withThisWeek({ weekStart: thisWeek, count: 111, recordedBy: 'spec', updatedAt: Date.now() }, async () => {
      await loginPage.signIn('counter@test.local', SEED_PASSWORD);
      await dashboard.waitForLoad();
      await dashboard.openTab('counter');

      await page.getByTestId('headcount-edit').click();
      await page.getByTestId('headcount-input').fill('200');
      await page.getByTestId('headcount-save').click();
      await page.getByTestId('headcount-confirm').click();

      await expect.poll(async () => (await db.getDoc(`headcount/${thisWeek}`)).count).toBe(200);
      expect((await db.getDoc(`headcount/${otherWeek}`)).count,
        'editing this week overwrote another week').toBe(99);
    });

    await db.deleteDoc(`headcount/${otherWeek}`);
  });

  test('a role without the Head Count tab cannot reach it', async ({ loginPage, dashboard }) => {
    await loginPage.signIn('snacks@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();
    await expect(dashboard.tab('counter')).toHaveCount(0);
  });
});

test.describe('display pages', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  test('the Sunday display renders unauthenticated, showing a QR', async ({ displayPage, consoleErrors }) => {
    await displayPage.open('checkin');

    await expect(displayPage.title).toHaveText('IBC Member Sign-In');
    await expect(displayPage.qr).toBeVisible();
    await expect(displayPage.date).not.toBeEmpty();
    // No sign-in was performed: this page has to work on a TV nobody logs in on.
    expect(consoleErrors).toEqual([]);
  });

  test('the ICF display shows a different QR from the Sunday one', async ({ displayPage, page, browser }) => {
    // The two programs run different tokens in the same week, and the two
    // display routes have been crossed before. Same week, different code.
    await displayPage.open('checkin');
    await expect(displayPage.qr).toBeVisible();
    const sundayPath = await displayPage.qrPath();

    await displayPage.open('icf');
    await expect(displayPage.title).toHaveText('IBC ICF Check-In');
    await expect(displayPage.qr).toBeVisible();
    const icfPath = await displayPage.qrPath();

    expect(icfPath, 'the ICF display is rendering the Sunday QR').not.toBe(sundayPath);

    // And they really are two different tokens behind those two codes.
    //
    // Only the session ids are compared. The app's own weekend rotation may
    // have rewritten tokens/icf_current mid-run, so the week relationship is
    // asserted where it is stable, in the unit suite; what this test is for is
    // that the two display routes are not crossed.
    const sunday = await db.getDoc('tokens/current');
    const icf = await db.getDoc('tokens/icf_current');
    expect(icf.sessionId).not.toBe(sunday.sessionId);
    expect(browser.version()).toBeTruthy();
    await page.close();
  });

  test('the display picks up a regenerated token without a reload', async ({ displayPage, page }) => {
    await displayPage.open('checkin');
    await expect(displayPage.qr).toBeVisible();
    const before = await displayPage.qrPath();

    const original = await db.getDoc('tokens/current');
    const { id, ...data } = original;
    try {
      await db.setDoc('tokens/current', { ...data, sessionId: 'spec-rotated-session' });

      // subscribeToToken is a live listener, so the projector must update on
      // its own — nobody is standing at the TV to refresh it.
      await expect.poll(async () => displayPage.qrPath(),
        { message: 'the display did not follow the regenerated token', timeout: 20_000 })
        .not.toBe(before);
    } finally {
      await db.setDoc('tokens/current', data);
    }
    await page.close();
  });

  test('the display shows a waiting state when no valid token exists', async ({ displayPage }) => {
    const original = await db.getDoc('tokens/current');
    const { id, ...data } = original;
    try {
      // An expired token, which is what a Monday morning projector sees.
      await db.setDoc('tokens/current', { ...data, expires: Date.now() - 1000 });

      await displayPage.open('checkin');
      await expect(displayPage.noQr).toBeVisible();
      await expect(displayPage.qr).toHaveCount(0);
    } finally {
      await db.setDoc('tokens/current', data);
    }
  });
});
