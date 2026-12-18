// Page object for the admin sign-in screen (src/attendance/AdminLogin.jsx).
import { expect } from '@playwright/test';

export class LoginPage {
  constructor(page) {
    this.page = page;
    this.form = page.getByTestId('login-form');
    this.email = page.getByTestId('login-email');
    this.password = page.getByTestId('login-password');
    this.submit = page.getByTestId('login-submit');
    this.error = page.getByTestId('login-error');
    this.forgotPassword = page.getByTestId('login-forgot');
  }

  async open() {
    await this.page.goto('/');
    // The form only renders after hasAnyUsers() settles; until then it is a
    // skeleton, and filling too early silently drops the keystrokes.
    await expect(this.email).toBeVisible({ timeout: 30_000 });
  }

  async signIn(email, password) {
    await this.open();
    await this.email.fill(email);
    await this.password.fill(password);
    await this.submit.click();
  }
}
