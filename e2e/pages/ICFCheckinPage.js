// Page object for the ICF check-in page (src/attendance/ICFCheckinPage.jsx).
//
// A URL carrying a valid ICF token opens straight on the form, the same as the
// Sunday page; the in-app scanner only appears when the page is opened with no
// token. Specs that only need the token-rejection screen never reach the form.
import { expect } from '@playwright/test';

export class ICFCheckinPage {
  constructor(page) {
    this.page = page;
    this.scanStage = page.getByTestId('icf-scan-stage');
    this.scanner = page.getByTestId('icf-scanner');
    this.scanError = page.getByTestId('icf-scan-error');
    this.invalidToken = page.getByTestId('icf-invalid-token');
    this.form = page.getByTestId('icf-form');
    this.firstName = page.getByTestId('icf-first-name');
    this.lastName = page.getByTestId('icf-last-name');
    this.email = page.getByTestId('icf-email');
    this.phone = page.getByTestId('icf-phone');
    this.school = page.getByTestId('icf-school');
    this.schoolOther = page.getByTestId('icf-school-other');
    this.isMember = page.getByTestId('icf-is-member');
    this.submit = page.getByTestId('icf-submit');
    this.error = page.getByTestId('icf-error');
    this.photoFile = page.getByTestId('icf-photo-file');
    this.photoError = page.getByTestId('icf-photo-error');
    this.success = page.getByTestId('icf-success');
    this.successMessage = page.getByTestId('icf-success-message');
    this.checkInAnother = page.getByTestId('icf-check-in-another');
  }

  async open(url) {
    // A unique query parameter forces a real document load: a goto to a URL
    // differing only in its hash is a same-document navigation, and React would
    // keep the previous run's success screen. The app reads only the hash.
    await this.page.goto(url.replace('/#', `/?nav=${Date.now()}#`));
  }

  /** Waits for the check-in form to show. */
  async waitForForm(timeout = 30_000) {
    await expect(this.form).toBeVisible({ timeout });
  }

  async fill({ firstName, lastName, email, phone, school, isMember }) {
    if (firstName !== undefined) await this.firstName.fill(firstName);
    if (lastName !== undefined) await this.lastName.fill(lastName);
    if (email !== undefined) await this.email.fill(email);
    if (phone !== undefined) await this.phone.fill(phone);
    if (school !== undefined) {
      // A school not on the list goes through the "Other" free-text field, the
      // same way an attendee from an unlisted college would enter it.
      const options = await this.school.locator('option').allTextContents();
      if (options.includes(school)) {
        await this.school.selectOption(school);
      } else {
        await this.school.selectOption('Other');
        await this.schoolOther.fill(school);
      }
    }
    if (isMember) await this.isMember.check();
  }

  async checkIn(attendee) {
    await this.waitForForm();
    await this.fill(attendee);
    await this.submit.click();
  }
}
