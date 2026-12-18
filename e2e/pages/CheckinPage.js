// Page object for the Sunday check-in page (src/attendance/CheckinPage.jsx).
//
// Every locator is a data-testid, so a copy edit to a button label cannot break
// a spec, and a markup change is fixed here rather than in a dozen files.
import { expect } from '@playwright/test';

export class CheckinPage {
  constructor(page) {
    this.page = page;
    this.firstName = page.getByTestId('checkin-first-name');
    this.lastName = page.getByTestId('checkin-last-name');
    this.email = page.getByTestId('checkin-email');
    this.submit = page.getByTestId('checkin-submit');
    this.error = page.getByTestId('checkin-error');
    this.geoStatus = page.getByTestId('checkin-geo-status');
    this.success = page.getByTestId('checkin-success');
    this.successName = page.getByTestId('checkin-success-name');
    this.weekLabel = page.getByTestId('checkin-week-label');
    this.scanner = page.getByTestId('checkin-scanner');
    this.tokenHint = page.getByTestId('checkin-token-hint');
    this.rememberedBar = page.getByTestId('checkin-remembered');
    this.notYou = page.getByTestId('checkin-not-you');
    this.addToListButton = page.getByTestId('checkin-add-to-list');
    this.correctionButton = page.getByTestId('checkin-correction');
    this.altEmailForm = page.getByTestId('alt-email-form');
    this.altEmailConfirm = page.getByTestId('alt-email-confirm');
    this.altEmailDeny = page.getByTestId('alt-email-deny');
    this.addToListForm = page.getByTestId('add-to-list-form');
    this.addToListSubmit = page.getByTestId('add-to-list-submit');
    this.correctionForm = page.getByTestId('correction-form');
    this.correctionSubmit = page.getByTestId('correction-submit');
    this.requestSent = page.getByTestId('request-sent');
    this.scanError = page.getByTestId('checkin-scan-error');
    // The scanner card says "expired" in one of two places depending on how the
    // page got there: the hint when the URL token was stale, the error when a
    // scanned code was. Either is the same refusal to a member.
    this.scanErrorOrHint = page.locator('[data-testid="checkin-scan-error"], [data-testid="checkin-token-hint"]');
  }

  async open(url) {
    // A unique query parameter forces a real document load. Without it, a goto
    // to a URL differing only in (or identical to) its hash is a same-document
    // navigation: React keeps its state, and a spec that expects a fresh form
    // is handed the previous run's success screen instead. The app reads only
    // the hash, so the parameter changes nothing it can see.
    await this.page.goto(url.replace('/#', `/?nav=${Date.now()}#`));
  }

  /** Wait for the form itself, not just the page — the token gate renders first. */
  async waitForForm() {
    await expect(this.firstName).toBeVisible();
  }

  async fill({ firstName, lastName, email }) {
    await this.firstName.fill(firstName);
    await this.lastName.fill(lastName);
    await this.email.fill(email);
  }

  async checkIn(identity) {
    await this.waitForForm();
    await this.fill(identity);
    await this.submit.click();
  }
}
