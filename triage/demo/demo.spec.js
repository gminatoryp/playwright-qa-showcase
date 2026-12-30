import { test, expect } from '@playwright/test';

const PAGE = new URL('./checkin.html', import.meta.url).href;

async function checkIn(page, email) {
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Check in' }).click();
}

test('a member can check in', async ({ page }) => {
  await page.goto(PAGE);
  await checkIn(page, 'ada@example.com');
  await expect(page.getByRole('status')).toHaveText('You are checked in.');
});

test('checking in twice counts one person', async ({ page }) => {
  await page.goto(PAGE);
  await checkIn(page, 'ada@example.com');
  await checkIn(page, 'ada@example.com');
  await expect(page.getByTestId('count')).toHaveText('1');
});

test('the form can be submitted', async ({ page }) => {
  await page.goto(PAGE);
  await page.getByLabel('Email').fill('ben@example.com');
  await page.getByRole('button', { name: 'Submit attendance' }).click();
  await expect(page.getByTestId('count')).toHaveText('1');
});

test('the count updates after check-in', async ({ page }, testInfo) => {
  await page.goto(`${PAGE}?delay=${testInfo.retry === 0 ? 4000 : 0}`);
  await checkIn(page, 'cleo@example.com');
  await expect(page.getByTestId('count')).toHaveText('1');
});

test('the hosted page loads', async ({ page }) => {
  await page.goto('https://checkin.invalid/');
  await expect(page.getByRole('heading', { name: 'Sunday check-in' })).toBeVisible();
});
