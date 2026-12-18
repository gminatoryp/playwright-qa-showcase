// Page object for the projector view (src/attendance/DisplayPage.jsx), used for
// both /display and /display-icf.
export class DisplayPage {
  constructor(page) {
    this.page = page;
    this.title = page.getByTestId('display-title');
    this.date = page.getByTestId('display-date');
    this.noQr = page.getByTestId('display-no-qr');
    // The QR is a qrcode.react <svg>; it carries the testid through as an attr.
    this.qr = page.locator('svg[data-testid="display-qr"]');
  }

  async open(mode = 'checkin') {
    await this.page.goto(mode === 'icf' ? '/#/display-icf' : '/#/display');
  }

  /**
   * The QR's rendered path data.
   *
   * qrcode.react consumes `value` as a React prop and never puts it in the
   * DOM, so there is no attribute to read the encoded URL back from. The path
   * is a faithful stand-in: it is derived from the URL, so two displays showing
   * the same string produce identical path data and any change to the token
   * changes it. What the code actually decodes to is covered end to end by the
   * camera specs, which scan this very page.
   */
  async qrPath() {
    return this.qr.locator('path').last().getAttribute('d');
  }
}
