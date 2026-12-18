// Full walkthrough — every tab for every seeded role, plus both public check-in
// pages, asserting that each page renders, has no console errors, no dead links,
// and no unlabelled controls.
//
// Emulator-only: this suite writes (check-ins), so it must never point at
// production. Run via `npm run test:e2e:emulator`, which seeds fixtures first.
// Skipped automatically when fixtures are absent.
import { test, expect } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';

const FIXTURES_PATH = 'e2e/.emulator-fixtures.json';
const fx = existsSync(FIXTURES_PATH) ? JSON.parse(readFileSync(FIXTURES_PATH, 'utf8')) : null;

// Console noise that is environmental rather than a real defect.
const IGNORED_CONSOLE = [
  /favicon/i,
  /Failed to load resource.*404.*favicon/i,
  /Download the React DevTools/i,
  /\[vite\]/i,
  // Firestore emulator chatter
  /WebChannelConnection/i,
  /@firebase\/firestore.*Connection/i,
  // rememberedIdentity's cookie fallback posts to a Netlify function, which
  // only exists in the deployed site. The vite dev server the emulator tier
  // runs on answers 404, and the code already treats that as "no cookie
  // layer" — the identity still round-trips through localStorage.
  /remember-identity/i,
  /Failed to load resource.*404/i,
];

function watchConsole(page) {
  const errors = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (IGNORED_CONSOLE.some((re) => re.test(text))) return;
    errors.push(text);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return errors;
}

// Clicking a tab and waiting a fixed 300ms was the old way through this file.
// It is both slower than it needs to be and unsound: on a loaded machine the
// panel had not rendered yet, and the assertion measured the previous tab.
// These wait for the state the click produces instead.
async function openTab(page, label) {
  const tab = page.locator('nav.att-tabs').getByRole('button', { name: label, exact: true });
  await tab.click();
  await expect(tab).toHaveClass(/active/);
}

async function openSubTab(page, label) {
  const sub = page.locator('nav.att-subtabs').getByRole('button', { name: label, exact: true });
  await sub.click();
  await expect(sub).toHaveClass(/active/);
}

async function login(page, who) {
  await page.goto('/');
  await page.getByPlaceholder('admin@example.com').fill(who.email);
  await page.getByPlaceholder('Enter password').fill(who.password);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.locator('nav button').first()).toBeVisible({ timeout: 20_000 });
}

// Every tab each role is expected to have, per TABS_BY_ROLE in AdminDashboard.
const ROLE_TABS = {
  admin: [
    'Home', 'Automation', 'Head Count', 'Members', 'Reports',
    'Announcements', 'Feedback', 'Settings', 'ICF',
  ],
  icf: ['ICF'],
};

// Sub-tabs rendered inside a top-level tab (nav.att-subtabs).
//
// These are per role, not global. ICF_SUBTABS_BY_ROLE gives admin the QR Code
// sub-tab and the icf role everything but; both roles have had Schools since
// the school list moved into the app. A single shared list walked "QR Code" for
// the icf role, which has no such button, so the icf walkthrough sat waiting
// for it until the test timed out.
const SUBTABS_BY_ROLE = {
  admin: {
    Members: ['Member Status', 'Members List', 'Former Members'],
    Settings: [
      'Check-in Rules', 'Check-in Process', 'User Accounts',
      'Attendance Tools', 'Data Management', 'Logs', 'Changelist',
    ],
    ICF: ['QR Code', 'Attendance', 'Data Tools', 'Schools'],
    Automation: ['Test Automation', 'ICF Automation'],
  },
  icf: {
    ICF: ['Attendance', 'Data Tools', 'Schools'],
  },
};

test.describe('full walkthrough', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  for (const [role, tabs] of Object.entries(ROLE_TABS)) {
    test(`${role}: every tab renders without console errors`, async ({ page }) => {
      const errors = watchConsole(page);
      await login(page, fx[role]);

      // The nav must expose exactly the tabs this role is configured for, and every
      // one must carry a label — a missing TAB_LABELS entry renders a blank button.
      const navLabels = await page.locator('nav button').allInnerTexts();
      const trimmed = navLabels.map((t) => t.trim());
      expect(trimmed.filter((t) => t === ''), 'nav has unlabelled buttons').toEqual([]);
      for (const tab of tabs) {
        expect(trimmed, `${role} should have "${tab}" tab`).toContain(tab);
      }

      for (const tab of tabs) {
        await openTab(page, tab);
        // A React crash unmounts the tree and leaves an empty root — this is what
        // the blank QR tab looked like.
        const rootChildren = await page.locator('#root > *').count();
        expect(rootChildren, `${tab} unmounted the React tree`).toBeGreaterThan(0);
        // And the panel must have real content below the nav, not just chrome.
        const panel = await page.locator('main, .att-dashboard-panel, .att-dashboard').first().innerText();
        expect(panel.trim().length, `${tab} rendered an empty panel`).toBeGreaterThan(20);

        // Walk this tab's sub-tabs when a sub-nav is present (scoped to it —
        // labels like "Settings" and "Automation" also exist in the top nav).
        const subtabs = SUBTABS_BY_ROLE[role] ?? {};
        const subnav = page.locator('nav.att-subtabs');
        if ((subtabs[tab] ?? []).length && await subnav.count()) {
          for (const sub of subtabs[tab]) {
            await openSubTab(page, sub);
            expect(await page.locator('#root > *').count(), `${tab} › ${sub} unmounted the React tree`).toBeGreaterThan(0);
          }
        }
      }

      expect(errors, `console errors during ${role} walkthrough`).toEqual([]);
    });
  }

  test('admin: Sunday QR tab renders a scannable code and its controls', async ({ page }) => {
    const errors = watchConsole(page);
    await login(page, fx.admin);
    await page.getByRole('button', { name: 'Home', exact: true }).click();

    const qr = page.locator('svg').first();
    await expect(qr).toBeVisible({ timeout: 15_000 });
    const box = await qr.boundingBox();
    expect(box.width, 'QR is too small to scan').toBeGreaterThan(100);

    // The copy-URL buttons and the "Show check-in URL" disclosure were dropped
    // from this tab at the owner's request.
    for (const name of [/Download PNG/i, /Regenerate Code/i]) {
      await expect(page.getByRole('button', { name })).toBeVisible();
    }
    await expect(page.getByRole('button', { name: /Copy Check-in URL|Copy Display URL/i })).toHaveCount(0);
    await expect(page.getByText('Show check-in URL')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('admin: the ICF QR sub-tab renders a scannable code and links to the ICF display', async ({ page }) => {
    // The ICF QR lives under the ICF tab — ICF_SUBTABS_BY_ROLE gives 'icf-qr'
    // to both admin and icf; this checks it from the admin side.
    const errors = watchConsole(page);
    await login(page, fx.admin);
    await page.getByRole('button', { name: 'ICF', exact: true }).click();
    await page.locator('nav.att-subtabs').getByRole('button', { name: 'QR Code', exact: true }).click();

    await expect(page.locator('body')).toContainText("This Week's ICF QR Code", { timeout: 15_000 });
    // Scope to the QR itself. This used to be svg.first(), which broke the
    // moment the UI gained inline icon SVGs earlier in the DOM — it started
    // measuring a 15px icon and reporting the QR as too small. It then hung on
    // [data-qr="icf"], an attribute the markup no longer carries; the wrapper
    // now has a data-testid, which is what these specs select on everywhere.
    const qr = page.getByTestId('icf-qr').locator('svg').first();
    await expect(qr).toBeVisible();
    expect((await qr.boundingBox()).width, 'QR too small to scan').toBeGreaterThan(100);

    // The in-page fullscreen overlay this test used to drive is gone: the ICF
    // QR sub-tab now hands the projector off to the display route instead, via
    // "Open Display Mode" and "Copy Display URL". Assert the link that replaced
    // it, and that it points at the ICF display rather than the Sunday one.
    const displayLink = page.getByRole('link', { name: /Open Display Mode/ });
    await expect(displayLink).toBeVisible();
    expect(await displayLink.getAttribute('href')).toContain('#/display-icf');
    expect(await displayLink.getAttribute('href')).not.toContain('#/display?');

    expect(errors).toEqual([]);
  });

  test('icf: the attendance sub-tabs render', async ({ page }) => {
    const errors = watchConsole(page);
    await login(page, fx.icf);

    for (const [tab, expected] of [
      [/Analytics & Charts/, /Attendance Analytics|No attendance records/],
      [/All Attenders/, /All Attenders|No attendance records/],
    ]) {
      await page.getByRole('button', { name: tab }).click();
      await expect(page.locator('body')).toContainText(expected, { timeout: 15_000 });
    }

    // Chart period switches must each render rather than crash the tab.
    await page.getByRole('button', { name: /Analytics & Charts/ }).click();
    for (const period of [/Most Recent Sunday/, /Current Month/, /Current Year/]) {
      await page.getByRole('button', { name: period }).click();
      expect(await page.locator('#root > *').count()).toBeGreaterThan(0);
    }
    expect(errors).toEqual([]);
  });

  test('public: Sunday check-in page renders and accepts a member', async ({ page }) => {
    const errors = watchConsole(page);
    await page.goto(fx.checkinUrl);
    const first = page.getByTestId('checkin-first-name');
    await expect(first).toBeVisible({ timeout: 20_000 });

    await first.fill(fx.member.firstName);
    await page.getByTestId('checkin-last-name').fill(fx.member.lastName);
    await page.getByTestId('checkin-email').fill(fx.member.email);
    await page.locator('form.att-form button[type=submit]:visible').first().click();

    // Either a welcome or an explicit outcome — never a blank page.
    await expect(page.locator('body')).toContainText(
      /welcome|checked in|already|confirm|not found|couldn|error/i,
      { timeout: 20_000 }
    );
    expect(await page.locator('#root > *').count()).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('public: ICF check-in page accepts its token and renders the scan step', async ({ page }) => {
    const errors = watchConsole(page);
    await page.goto(fx.icfCheckinUrl);

    // The page opens on a camera scan step and only reveals the form afterwards,
    // so a valid token means "ICF Attendance" + the week label — never the
    // "Invalid QR Code" screen, which is what an expired token would render.
    await expect(page.locator('body')).toContainText('ICF Attendance', { timeout: 20_000 });
    await expect(page.locator('body')).toContainText(/Week of/);
    await expect(page.locator('body')).not.toContainText('Invalid QR Code');
    expect(await page.locator('#root > *').count()).toBeGreaterThan(0);
    // No camera in headless: a scanner error is expected and not an app defect.
    expect(errors.filter((e) => !/camera|NotFound|getUserMedia|permission/i.test(e))).toEqual([]);
  });

  test('no dead internal links or unlabelled controls (admin)', async ({ page }) => {
    await login(page, fx.admin);
    const dead = [];

    // Read the whole view in one evaluate. Walking every anchor and button
    // through a locator meant one round-trip per element, and the admin
    // dashboard now has enough controls that the test spent its entire timeout
    // on the round-trips rather than on anything it was checking.
    async function auditPage(label) {
      const findings = await page.evaluate(() => {
        const out = [];
        for (const a of document.querySelectorAll('a[href]')) {
          const href = a.getAttribute('href');
          if (!href || href === '#' || href.startsWith('javascript:')) {
            out.push(`anchor with href="${href}"`);
          }
        }
        for (const b of document.querySelectorAll('button')) {
          // offsetParent is null for anything display:none or detached.
          if (!b.offsetParent && b.style.position !== 'fixed') continue;
          const name = (b.innerText || b.getAttribute('aria-label') || b.getAttribute('title') || '').trim();
          if (!name) out.push('button with no accessible name');
        }
        return out;
      });
      dead.push(...findings.map((f) => `${label}: ${f}`));
    }

    for (const tab of ROLE_TABS.admin) {
      await openTab(page, tab);
      await auditPage(tab);

      const subnav = page.locator('nav.att-subtabs');
      const adminSubtabs = SUBTABS_BY_ROLE.admin;
      if ((adminSubtabs[tab] ?? []).length && await subnav.count()) {
        for (const sub of adminSubtabs[tab]) {
          await openSubTab(page, sub);
          await auditPage(`${tab} › ${sub}`);
        }
      }
    }
    expect(dead, 'dead links / unlabelled controls').toEqual([]);
  });
});
