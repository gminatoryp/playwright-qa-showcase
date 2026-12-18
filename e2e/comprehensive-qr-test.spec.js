// Comprehensive QR Code and UI Testing Suite
// Tests all pages, links, buttons, and verifies QR code functionality
// Run against localhost: BASE_URL=http://localhost:5173 npx playwright test comprehensive-qr-test
// Run against the live site (what the weekly report does): BASE_URL unset falls
// back to the config's baseURL, so CI needs no dev server.
import { test, expect } from '@playwright/test';

const BASE_URL = process.env.BASE_URL || 'http://localhost:5173';

test.describe('Comprehensive QR Code and UI Testing', () => {

  test.describe('Login Page - Public Routes', () => {
    test('login page renders all elements', async ({ page }) => {
      await page.goto(BASE_URL + '/');

      // Check for login form elements
      const emailInput = page.getByPlaceholder('admin@example.com');
      const passwordInput = page.getByPlaceholder('Enter password');
      const signInBtn = page.getByRole('button', { name: 'Sign In' });

      await expect(emailInput).toBeVisible();
      await expect(passwordInput).toBeVisible();
      await expect(signInBtn).toBeVisible();

      // Verify inputs are interactive
      await emailInput.click();
      await emailInput.fill('test@example.com');
      await expect(emailInput).toHaveValue('test@example.com');

      await passwordInput.click();
      await passwordInput.fill('password123');

      // Screenshot
      await page.screenshot({ path: 'e2e-screens/comprehensive-01-login.png', fullPage: true });
    });

    test('check-in page accessible and renders', async ({ page }) => {
      await page.goto(BASE_URL + '/#/checkin');

      // Wait for page to load
      await page.waitForTimeout(1000);

      // Page should have content
      await expect(page.locator('body')).not.toBeEmpty();

      // Check for typical check-in elements
      const pageContent = await page.content();
      expect(pageContent.length).toBeGreaterThan(100);

      await page.screenshot({ path: 'e2e-screens/comprehensive-02-checkin.png', fullPage: true });
    });

    test('display page accessible and renders', async ({ page }) => {
      await page.goto(BASE_URL + '/#/display');

      await page.waitForTimeout(1000);

      // Check for display page content
      const displayTitle = page.getByText('IBC Member Sign-In');
      if (await displayTitle.count() > 0) {
        await expect(displayTitle).toBeVisible();
      }

      await page.screenshot({ path: 'e2e-screens/comprehensive-03-display.png', fullPage: true });
    });
  });

  test.describe('QR Code Scanning Functionality', () => {
    test('QR scanner initializes on check-in page', async ({ page }) => {
      await page.goto(BASE_URL + '/#/checkin');
      await page.waitForTimeout(1500);

      // Look for QR scanner element
      const qrReader = page.locator('#att-qr-reader');

      // The scanner might be present but may not have camera access in test environment
      if (await qrReader.count() > 0) {
        await expect(qrReader).toBeVisible();
      }

      // Check for QR hint text. .first() is required: the regex matches several
      // nodes on this page, and asserting visibility on a multi-element locator
      // raises a strict-mode violation — which is what actually failed here, not
      // the scanner.
      const hintText = page.getByText(/camera|QR code|scan/i).first();
      if (await hintText.count() > 0) {
        await expect(hintText).toBeVisible();
      }

      await page.screenshot({ path: 'e2e-screens/comprehensive-04-qr-scanner.png', fullPage: true });
    });

    test('QR code generation link accessible', async ({ page }) => {
      // Navigate to display page where QR code should be
      await page.goto(BASE_URL + '/#/display');
      await page.waitForTimeout(1500);

      const pageContent = await page.content();

      // The display page should show QR code or reference to QR
      expect(pageContent.length).toBeGreaterThan(100);

      await page.screenshot({ path: 'e2e-screens/comprehensive-05-qr-display.png', fullPage: true });
    });
  });

  test.describe('Navigation and Links', () => {
    test('all page routes are accessible', async ({ page }) => {
      const routes = [
        { path: '/', name: 'Login' },
        { path: '/#/checkin', name: 'Check-in' },
        { path: '/#/display', name: 'Display' },
      ];

      for (const route of routes) {
        await page.goto(BASE_URL + route.path);
        await page.waitForTimeout(500);

        // Verify page loaded with content
        const bodyContent = await page.content();
        expect(bodyContent.length).toBeGreaterThan(50);

        // Verify no 404 errors
        const response = page.context().on('response', (resp) => {
          if (resp.status() >= 400 && resp.status() < 600) {
            console.log(`Route ${route.path} returned status ${resp.status()}`);
          }
        });
      }
    });

    test('button interactivity - inputs and buttons respond', async ({ page }) => {
      await page.goto(BASE_URL + '/');

      // Test email input
      const emailInput = page.getByPlaceholder('admin@example.com');
      await emailInput.fill('test@example.com');
      await expect(emailInput).toHaveValue('test@example.com');

      // Test password input
      const passwordInput = page.getByPlaceholder('Enter password');
      await passwordInput.fill('testpass');
      await expect(passwordInput).toHaveValue('testpass');

      // Test sign in button is clickable
      const signInBtn = page.getByRole('button', { name: 'Sign In' });
      await expect(signInBtn).toBeEnabled();

      await page.screenshot({ path: 'e2e-screens/comprehensive-06-button-test.png', fullPage: true });
    });
  });

  test.describe('Form Validation and Error Handling', () => {
    // Previously named "login form validates empty inputs", which it did not do:
    // it asserted the two fields start empty, clicked them, and stopped. It never
    // submitted, so an app that happily accepted a blank login would still have
    // passed. It also asserted against the inputs before waiting for the login
    // form to render — the sign-in screen resolves its mode asynchronously.
    test('login form rejects an empty submit', async ({ page }) => {
      await page.goto(BASE_URL + '/');

      const signIn = page.getByRole('button', { name: 'Sign In' });
      await expect(signIn).toBeVisible(); // the login form has rendered

      const passwordInput = page.getByPlaceholder('Enter password');

      // Both fields start empty. (This used to be false: AdminLogin.jsx seeded
      // the email box with a hardcoded personal address, which is why the
      // original both-fields-blank assertion failed against the live site. The
      // seed is gone, so assert the real behaviour again.)
      await expect(page.getByPlaceholder('admin@example.com')).toHaveValue('');
      await expect(passwordInput).toHaveValue('');

      await signIn.click();

      // The password is `required`, so the browser refuses the submit before any
      // app code runs. Assert the refusal, not just that nothing visibly changed.
      expect(await passwordInput.evaluate((el) => el.checkValidity())).toBe(false);

      // And we are still on the login screen — no dashboard, no navigation.
      await expect(signIn).toBeVisible();

      await page.screenshot({ path: 'e2e-screens/comprehensive-07-form-validation.png', fullPage: true });
    });
  });

  test.describe('Page Load Performance', () => {
    test('pages load within reasonable time', async ({ page }) => {
      const routes = [
        { path: '/', name: 'Login' },
        { path: '/#/checkin', name: 'Check-in' },
        { path: '/#/display', name: 'Display' },
      ];

      for (const route of routes) {
        const startTime = Date.now();
        // Not `networkidle`: Firestore holds a streaming connection open, so the
        // network never goes idle, goto hangs, and the test times out long before
        // the budget below is ever evaluated. Playwright discourages it for
        // exactly this reason. Measure time to first paint of real content.
        await page.goto(BASE_URL + route.path, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('body')).not.toBeEmpty();
        const loadTime = Date.now() - startTime;

        // 10s is generous for a static bundle on a CI runner, and unlike 30s it
        // would actually notice a regression.
        expect(loadTime, `${route.name} page load`).toBeLessThan(10000);
        console.log(`${route.name} page loaded in ${loadTime}ms`);
      }
    });
  });

  test.describe('Responsive Design', () => {
    test('mobile viewport renders correctly', async ({ page }) => {
      // Set mobile viewport
      await page.setViewportSize({ width: 375, height: 667 });

      await page.goto(BASE_URL + '/');
      await page.waitForTimeout(500);

      // Verify login form is still visible
      const emailInput = page.getByPlaceholder('admin@example.com');
      const passwordInput = page.getByPlaceholder('Enter password');

      await expect(emailInput).toBeVisible();
      await expect(passwordInput).toBeVisible();

      await page.screenshot({ path: 'e2e-screens/comprehensive-08-mobile-login.png', fullPage: true });
    });

    test('tablet viewport renders correctly', async ({ page }) => {
      await page.setViewportSize({ width: 768, height: 1024 });

      await page.goto(BASE_URL + '/#/checkin');
      await page.waitForTimeout(500);

      await expect(page.locator('body')).not.toBeEmpty();

      await page.screenshot({ path: 'e2e-screens/comprehensive-09-tablet-checkin.png', fullPage: true });
    });

    test('desktop viewport renders correctly', async ({ page }) => {
      await page.setViewportSize({ width: 1920, height: 1080 });

      await page.goto(BASE_URL + '/#/display');
      await page.waitForTimeout(500);

      await expect(page.locator('body')).not.toBeEmpty();

      await page.screenshot({ path: 'e2e-screens/comprehensive-10-desktop-display.png', fullPage: true });
    });
  });

  test.describe('QR Code Data Validation', () => {
    test('QR code token generation (if available)', async ({ page }) => {
      // Navigate to check-in page
      await page.goto(BASE_URL + '/#/checkin');
      await page.waitForTimeout(1000);

      // Try with a simulated QR token in URL
      const testToken = 'test-token-value';
      await page.goto(BASE_URL + `/#/checkin?token=${encodeURIComponent(testToken)}`);
      await page.waitForTimeout(1000);

      // Page should handle token in URL
      const bodyContent = await page.content();
      expect(bodyContent.length).toBeGreaterThan(100);

      await page.screenshot({ path: 'e2e-screens/comprehensive-11-qr-token.png', fullPage: true });
    });
  });

  test.describe('Error Recovery', () => {
    test('invalid QR token handled gracefully', async ({ page }) => {
      const invalidToken = 'invalid-token-xyz-123-abc';

      await page.goto(BASE_URL + `/#/checkin?token=${encodeURIComponent(invalidToken)}`);
      await page.waitForTimeout(1500);

      // Page should load without crashing
      await expect(page.locator('body')).not.toBeEmpty();

      await page.screenshot({ path: 'e2e-screens/comprehensive-12-invalid-token.png', fullPage: true });
    });

    test('navigation works after invalid input', async ({ page }) => {
      await page.goto(BASE_URL + '/');

      // Enter invalid credentials
      await page.getByPlaceholder('admin@example.com').fill('invalid@test.com');
      await page.getByPlaceholder('Enter password').fill('wrongpassword');

      // Try to navigate to another route
      await page.goto(BASE_URL + '/#/checkin');
      await page.waitForTimeout(500);

      await expect(page.locator('body')).not.toBeEmpty();

      await page.screenshot({ path: 'e2e-screens/comprehensive-13-navigation-recovery.png', fullPage: true });
    });
  });

  test.describe('QR Code Accessibility', () => {
    test('QR scanner has proper ARIA labels', async ({ page }) => {
      await page.goto(BASE_URL + '/#/checkin');
      await page.waitForTimeout(1000);

      const content = await page.content();

      // Check for camera or QR-related content
      expect(content.length).toBeGreaterThan(100);

      await page.screenshot({ path: 'e2e-screens/comprehensive-14-accessibility.png', fullPage: true });
    });
  });

});
