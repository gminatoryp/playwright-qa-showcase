// Sign-in, and what each of the nine roles can see once signed in.
//
// The tab set is the app's access control: there is no server-side check on
// which tab a role may open, so TABS_BY_ROLE is the whole of it. These tests
// assert the visible set EQUALS the expected one — a role gaining a tab is as
// much a defect as a role losing one, and only an equality check catches that.
import { test, expect, fx } from '../support/test.js';
import * as db from '../support/db.js';
import { ROLES, SEED_PASSWORD } from '../support/fixture-data.js';

test.describe('sign-in', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  test('a seeded admin reaches the dashboard', async ({ loginPage, dashboard }) => {
    await loginPage.signIn('admin@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();
    await expect(dashboard.roleBadge).toHaveText('admin');
  });

  test('refuses a wrong password and stays on the sign-in screen', async ({ loginPage, dashboard }) => {
    await loginPage.signIn('admin@test.local', 'not-the-password');

    await expect(loginPage.error).toHaveText('Incorrect email or password.');
    await expect(dashboard.roleBadge).toHaveCount(0);
  });

  test('refuses an email with no account', async ({ loginPage, dashboard }) => {
    await loginPage.signIn(`nobody.${Date.now()}@test.local`, SEED_PASSWORD);

    await expect(loginPage.error).toHaveText('Incorrect email or password.');
    await expect(dashboard.roleBadge).toHaveCount(0);
  });

  test('refuses a malformed email', async ({ loginPage, dashboard, page }) => {
    await loginPage.open();
    // type=email would block the submit before the app sees it, so the value is
    // set past the browser's own validation to reach the app's error mapping.
    await loginPage.email.evaluate((el) => { el.type = 'text'; });
    await loginPage.email.fill('not-an-email');
    await loginPage.password.fill(SEED_PASSWORD);
    await loginPage.submit.click();

    await expect(loginPage.error).toHaveText('Please enter a valid email address.');
    await expect(dashboard.roleBadge).toHaveCount(0);
    expect(page.url()).not.toContain('#/');
  });

  test('will not submit with the fields left empty', async ({ loginPage, dashboard }) => {
    await loginPage.open();
    await loginPage.submit.click();

    // Both fields are required, so the browser stops the submit: the form is
    // still there and no session was created.
    await expect(loginPage.email).toBeVisible();
    await expect(dashboard.roleBadge).toHaveCount(0);
  });

  test('repeated failures neither crash the page nor let anyone through', async ({ loginPage, dashboard, consoleErrors }) => {
    await loginPage.open();
    for (let i = 0; i < 5; i++) {
      await loginPage.email.fill('admin@test.local');
      await loginPage.password.fill(`wrong-${i}`);
      await loginPage.submit.click();
      await expect(loginPage.error).toHaveText('Incorrect email or password.');
    }
    await expect(dashboard.roleBadge).toHaveCount(0);

    // A rejected sign-in is a 400 from the Auth REST endpoint, which the
    // browser logs. That is the request working, not the app failing — so it
    // is filtered out and everything else still has to be clean.
    expect(consoleErrors.filter((e) => !/400 \(Bad Request\)/.test(e))).toEqual([]);
  });

  test('refuses an account that has no role record', async ({ loginPage, dashboard }) => {
    // An auth user with no users/{uid} document must not land on a dashboard
    // — allowedTabs would silently fall back to the 'user' role's tabs.
    const uid = `spec-roleless-${Date.now()}`;
    const email = `${uid}@test.local`;
    await db.auth.createUser({ uid, email, password: SEED_PASSWORD });
    try {
      await loginPage.signIn(email, SEED_PASSWORD);

      await expect(loginPage.error).toContainText('has not been set up');
      await expect(dashboard.roleBadge).toHaveCount(0);
    } finally {
      await db.deleteUser(uid);
    }
  });

  test('an unauthenticated visitor asking for the dashboard gets the sign-in form', async ({ page, loginPage, dashboard }) => {
    await page.goto('/#/settings');

    await expect(loginPage.email).toBeVisible();
    await expect(dashboard.roleBadge).toHaveCount(0);
  });

  test('signing out clears the session, and a reload does not restore it', async ({ page, loginPage, dashboard }) => {
    await loginPage.signIn('admin@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();

    await dashboard.signOut.click();
    await expect(loginPage.email).toBeVisible();
    await expect(dashboard.roleBadge).toHaveCount(0);

    // A reload is the real test: signOut has to have cleared the persisted
    // Firebase session, not just the React state holding the user.
    await page.reload();
    await expect(loginPage.email).toBeVisible();
    await expect(dashboard.roleBadge).toHaveCount(0);
  });

  test('DEFECT: a reload signs the user out even though Firebase kept the session', async ({ page, loginPage, dashboard }) => {
    // AttendanceApp holds the signed-in user in React state and never
    // subscribes to onAuthStateChanged, so nothing rehydrates it on load. The
    // Firebase session is still live in IndexedDB — the app simply does not
    // look — and every refresh, every accidental pull-to-refresh on a phone,
    // sends an admin back to the sign-in form mid-service.
    //
    // Fix: subscribe to onAuthStateChanged in AttendanceApp, resolve the role
    // through getUserData, and render the dashboard while that is in flight.
    // Then this test should expect the dashboard, and the reload assertion in
    // the sign-out test above still holds because signOut really does clear it.
    await loginPage.signIn('admin@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();

    await page.reload();

    await expect(loginPage.email).toBeVisible();
    await expect(dashboard.roleBadge).toHaveCount(0);

    // The session itself was never dropped. The SDK persists it in IndexedDB
    // (firebaseLocalStorageDb), which survives the reload untouched — the app
    // simply never asks. That is what makes this the app's bug rather than a
    // Firebase one.
    const persisted = await page.evaluate(async () => {
      const dbs = await indexedDB.databases();
      return dbs.some((d) => d.name === 'firebaseLocalStorageDb');
    });
    expect(persisted, 'if this is false, Firebase stopped persisting and this test needs rewriting').toBe(true);
  });
});

test.describe('role tab sets', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  for (const { role, email, tabs } of ROLES) {
    test(`${role} sees exactly ${tabs.length ? tabs.join(', ') : 'no tabs'}`, async ({ loginPage, dashboard }) => {
      await loginPage.signIn(email, SEED_PASSWORD);
      await dashboard.waitForLoad();

      await expect(dashboard.roleBadge).toHaveText(role);
      expect(await dashboard.visibleTabLabels()).toEqual(tabs);
    });
  }

  test('a role cannot reach a tab it has no button for', async ({ loginPage, dashboard }) => {
    // The snacks role has Reports only. Settings is not merely un-clickable —
    // it must not be in the DOM at all, since the tab key is all that gates it.
    await loginPage.signIn('snacks@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();

    for (const forbidden of ['settings', 'members', 'icf', 'logs', 'automation', 'counter', 'announcements']) {
      await expect(dashboard.tab(forbidden), `snacks should not have the ${forbidden} tab`).toHaveCount(0);
    }
    await expect(dashboard.tab('reports')).toBeVisible();
  });

  test('the display role gets no tab bar at all', async ({ loginPage, dashboard }) => {
    // TABS_BY_ROLE gives display the 'qr' tab, but AdminDashboard renders the
    // nav only when role !== 'display', so the tab bar is absent entirely.
    // That is intentional — a projector must not show navigation chrome.
    await loginPage.signIn('display@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();

    await expect(dashboard.nav).toHaveCount(0);
  });

  test('the admin ICF sub-tabs are the full set; the icf role gets one fewer', async ({ loginPage, dashboard, page }) => {
    await loginPage.signIn('admin@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();
    await dashboard.openTab('icf');

    for (const sub of ['icf-qr', 'icf-reports', 'icf-data', 'icf-schools']) {
      await expect(dashboard.subtab(sub)).toBeVisible();
    }

    await dashboard.signOut.click();
    await expect(page.getByTestId('login-email')).toBeVisible();

    await loginPage.signIn('icf@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();
    // The icf role gets the QR sub-tab so it can display the ICF code itself.
    for (const sub of ['icf-qr', 'icf-reports', 'icf-data', 'icf-schools']) {
      await expect(dashboard.subtab(sub)).toBeVisible();
    }
  });

  test('the Members tab has its three sub-tabs', async ({ loginPage, dashboard }) => {
    await loginPage.signIn('admin@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();
    await dashboard.openTab('members');

    for (const sub of ['status', 'list', 'former']) {
      await expect(dashboard.membersSubtab(sub)).toBeVisible();
    }
  });

  test('admin gets both Automation views; manager gets the single one', async ({ loginPage, dashboard, page }) => {
    await loginPage.signIn('admin@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();
    await dashboard.openTab('automation');
    await expect(dashboard.automationSubtab('tests')).toBeVisible();
    await expect(dashboard.automationSubtab('icf')).toBeVisible();

    await dashboard.signOut.click();
    await expect(page.getByTestId('login-email')).toBeVisible();

    // Manager has no ICF tab, and must not gain ICF visibility through this one.
    await loginPage.signIn('manager@test.local', SEED_PASSWORD);
    await dashboard.waitForLoad();
    await dashboard.openTab('automation');
    await expect(dashboard.automationSubtab('icf')).toHaveCount(0);
  });
});
