// Emulator-only tests — exercise REAL Firestore/Auth writes against the local
// Firebase emulator (never production). Run via `npm run test:e2e:emulator`,
// which boots the emulators, seeds fixtures, serves the app in emulator mode,
// and runs these specs. Skipped automatically if fixtures are absent.
import { test, expect } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import * as db from './support/db.js';
import { ICF_PEOPLE, SEED_PHOTO, PHOTOED_ICF_PERSON } from './support/fixture-data.js';

const FIXTURES_PATH = 'e2e/.emulator-fixtures.json';
const fx = existsSync(FIXTURES_PATH) ? JSON.parse(readFileSync(FIXTURES_PATH, 'utf8')) : null;

test.describe('emulator write flows', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  // These three photo tests share one fixture and mutate it: the upload test
  // adds a photo, the removal test deletes the seeded one. That left the
  // database in a state where a second run of this file failed — it only ever
  // passed against a freshly seeded emulator. Resetting icf_photos to exactly
  // what the seeder writes makes the file repeatable and order-independent:
  // one attendee with a photo, the rest without.
  test.beforeEach(async () => {
    const photos = await db.all('icf_photos');
    await db.deletePhotos(photos.map((p) => p.id));
    await db.setDoc(`icf_photos/${PHOTOED_ICF_PERSON.email.toLowerCase()}`, {
      photo: SEED_PHOTO, updatedAt: Date.now(),
    });
  });

  test('member can check in (writes a record)', async ({ page }) => {
    await page.goto(fx.checkinUrl);
    await page.getByTestId('checkin-first-name').fill(fx.member.firstName);
    await page.getByTestId('checkin-last-name').fill(fx.member.lastName);
    await page.getByTestId('checkin-email').fill(fx.member.email);
    await page.getByRole('button', { name: 'Check In' }).click();
    // The success screen confirms the write landed in the emulator Firestore.
    await expect(page.getByText('You’re Checked In')).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: 'e2e-screens/emu-checkin-success.png', fullPage: true });
  });

  test('admin can log in and see the dashboard', async ({ page }) => {
    await page.goto('/');
    await page.getByPlaceholder('admin@example.com').fill(fx.admin.email);
    await page.getByPlaceholder('Enter password').fill(fx.admin.password);
    await page.getByRole('button', { name: 'Sign In' }).click();
    // exact: the ICF tab has a "Settings" sub-tab, which a substring match
    // could resolve to as well.
    await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: 'e2e-screens/emu-admin-dashboard.png', fullPage: true });
  });

  test('ICF attendance table shows check-in photos', async ({ page }) => {
    await page.goto('/');
    await page.getByPlaceholder('admin@example.com').fill(fx.admin.email);
    await page.getByPlaceholder('Enter password').fill(fx.admin.password);
    await page.getByRole('button', { name: 'Sign In' }).click();

    await page.getByRole('button', { name: 'ICF', exact: true }).click();
    await page.locator('nav.att-subtabs').getByRole('button', { name: 'Attendance', exact: true }).click();
    await page.getByRole('button', { name: /All Attenders/i }).first().click();

    // The seeded attendee renders their photo; everyone else falls back to initials.
    const photoed = fx.icfPeople[0];
    const img = page.locator(`img[alt="${photoed.firstName} ${photoed.lastName}"]`);
    await expect(img).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('button[title*="no photo"]').first()).toBeVisible();

    // Clicking a thumbnail opens the enlarged view; Escape closes it again.
    await img.click();
    const dialog = page.locator('[role=dialog]');
    await expect(dialog).toContainText(`${photoed.firstName} ${photoed.lastName}`);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    await page.screenshot({ path: 'e2e-screens/emu-icf-photo-column.png', fullPage: false });
  });

  test('staff can upload a photo for an attender from the ICF tab', async ({ page }) => {
    await page.goto('/');
    await page.getByPlaceholder('admin@example.com').fill(fx.admin.email);
    await page.getByPlaceholder('Enter password').fill(fx.admin.password);
    await page.getByRole('button', { name: 'Sign In' }).click();

    await page.getByRole('button', { name: 'ICF', exact: true }).click();
    await page.locator('nav.att-subtabs').getByRole('button', { name: 'Attendance', exact: true }).click();
    await page.getByRole('button', { name: /All Attenders/i }).first().click();

    // Someone with no photo yet — their placeholder opens the upload dialog.
    const placeholder = page.locator('button[title*="no photo"]').first();
    await expect(placeholder).toBeVisible({ timeout: 20_000 });
    const who = await placeholder.getAttribute('title');
    const name = who.split(' — ')[0];
    await placeholder.click();

    const dialog = page.locator('[role=dialog]');
    await expect(dialog).toContainText('No photo yet');

    // A real PNG through the real compression path, so this covers
    // fileToPhotoDataUrl and the Firestore write, not just the markup.
    await dialog.locator('input[type=file]').setInputFiles({
      name: 'face.png',
      mimeType: 'image/png',
      buffer: PNG_FIXTURE,
    });

    // The dialog swaps its placeholder for the stored image...
    await expect(dialog.locator('img')).toBeVisible({ timeout: 20_000 });
    await expect(dialog.getByRole('button', { name: 'Replace Photo' })).toBeVisible();
    await page.screenshot({ path: 'e2e-screens/emu-icf-photo-dialog.png', fullPage: false });

    // ...and the table behind it picks the new photo up without a reload.
    await page.keyboard.press('Escape');
    await expect(page.locator(`img[alt="${name}"]`)).toBeVisible({ timeout: 20_000 });

    // The write must survive a reload — proof it reached Firestore, not just state.
    // A reload drops the Firebase auth session in this harness, so sign back in.
    await page.reload();
    const emailField = page.getByPlaceholder('admin@example.com');
    const icfTab = page.getByRole('button', { name: 'ICF', exact: true });
    // Wait for the app to settle on one or the other before deciding — checking
    // visibility too early sees neither and skips the sign-in.
    await Promise.race([
      emailField.waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {}),
      icfTab.waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {}),
    ]);
    if (await emailField.isVisible().catch(() => false)) {
      await emailField.fill(fx.admin.email);
      await page.getByPlaceholder('Enter password').fill(fx.admin.password);
      await page.getByRole('button', { name: 'Sign In' }).click();
    }
    await icfTab.click();
    await page.locator('nav.att-subtabs').getByRole('button', { name: 'Attendance', exact: true }).click();
    await page.getByRole('button', { name: /All Attenders/i }).first().click();
    await expect(page.locator(`img[alt="${name}"]`)).toBeVisible({ timeout: 20_000 });

    await page.screenshot({ path: 'e2e-screens/emu-icf-photo-upload.png', fullPage: false });
  });

  test('staff can remove a photo from the ICF tab', async ({ page }) => {
    await page.goto('/');
    await page.getByPlaceholder('admin@example.com').fill(fx.admin.email);
    await page.getByPlaceholder('Enter password').fill(fx.admin.password);
    await page.getByRole('button', { name: 'Sign In' }).click();

    await page.getByRole('button', { name: 'ICF', exact: true }).click();
    await page.locator('nav.att-subtabs').getByRole('button', { name: 'Attendance', exact: true }).click();
    await page.getByRole('button', { name: /All Attenders/i }).first().click();

    const photoed = fx.icfPeople[0];
    const name = `${photoed.firstName} ${photoed.lastName}`;
    await page.locator(`img[alt="${name}"]`).click();

    const dialog = page.locator('[role=dialog]');
    // Named exactly: the dialog also carries "Remove from All Attenders".
    await dialog.getByRole('button', { name: 'Remove Photo', exact: true }).click();
    await expect(dialog).toContainText('This cannot be undone');
    await dialog.getByRole('button', { name: 'Yes, remove' }).click();

    // Dialog closes and the row falls back to the initials placeholder.
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator(`img[alt="${name}"]`)).toHaveCount(0);
  });
});

// 8x8 red PNG — small, valid, and decodable by the browser's Image().
const PNG_FIXTURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAHElEQVQoz2P8z8Dwn4GKgIm'
  + 'BymDUwFEDRw0cNRAAJ8oCAWQnJhIAAAAASUVORK5CYII=',
  'base64',
);
