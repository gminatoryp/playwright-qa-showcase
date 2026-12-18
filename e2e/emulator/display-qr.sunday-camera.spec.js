// The Sunday projector QR, scanned for real.
//
// Everything else about the display page can only check that *a* QR is drawn —
// qrcode.react never puts the encoded string in the DOM. This points a camera
// at that QR and completes a check-in through it, which is the only assertion
// that the projector is showing a code that actually works.
//
// The fake camera is playing e2e/.qr-video/sunday-valid.y4m, captured from
// /#/display by scripts/make-qr-video.mjs.
import { test, expect, fx } from '../support/test.js';
import * as db from '../support/db.js';
import { MEMBERS } from '../support/fixture-data.js';
import { icfToken } from '../support/tokens.js';

const MEMBER = MEMBERS[0];

test.describe('the Sunday display QR', () => {
  test.skip(!fx, 'No emulator fixtures — run via npm run test:e2e:emulator.');

  test.afterAll(async () => { await db.clearTestData(); });

  test('scans into a working check-in for the current session', async ({ checkinPage, page }) => {
    // No token in the URL, so the page opens on its scanner — exactly what a
    // member sees when they open the app instead of following a link.
    await page.goto('/#/checkin');
    await expect(checkinPage.scanner).toBeVisible();

    // The camera is showing the projector's QR; the form appearing means the
    // page decoded it and accepted the token inside.
    await checkinPage.waitForForm();

    await checkinPage.fill(MEMBER);
    await checkinPage.submit.click();
    await expect(checkinPage.success).toBeVisible();

    // The record must be filed against the token the projector is displaying.
    const token = await db.getDoc('tokens/current');
    await expect.poll(async () => db.recordFor(token.sessionId, MEMBER.email),
      {
        message:
          'The check-in did not land on the session in tokens/current. The usual '
          + 'cause is a stale e2e/.qr-video: it is captured from the live display '
          + 'page, so re-seeding mints a new token and the video still shows the '
          + 'old one. Re-run scripts/make-qr-video.mjs after seeding — '
          + 'scripts/run-e2e-emulator.sh already does, in that order.',
        timeout: 20_000,
      })
      .not.toBeNull();
    const record = await db.recordFor(token.sessionId, MEMBER.email);
    expect(record.weekStart).toBe(token.weekStart);
  });

  test('the Sunday page refuses the ICF QR', async ({ checkinPage, page }) => {
    // A token used to carry no marker of which gathering it belonged to, and
    // isTokenValid only compared its expiry to the clock — so the Sunday page
    // accepted the ICF code and filed the check-in against the other
    // programme's session and week key. Both codes are now live on the same
    // day, so each carries a programme and each page refuses the other's.
    //
    // The token is minted here rather than read from tokens/icf_current, which
    // is not stable for the length of a run: the dashboard's weekend rotation
    // can replace it mid-run. What is under test is that an ICF-stamped token
    // does not open the Sunday page, so the test owns the token it scans.
    const icf = icfToken();
    const encoded = encodeURIComponent(Buffer.from(JSON.stringify({
      sessionId: icf.sessionId, weekStart: icf.weekStart, expires: icf.expires,
      program: icf.program,
    })).toString('base64'));

    await checkinPage.open(`/#/checkin?token=${encoded}`);

    // Refused as the wrong code, not as an expired one: it has not expired, and
    // telling someone their valid QR is expired sends them looking for a new
    // one that does not exist.
    await expect(checkinPage.tokenHint).toContainText('That code is for ICF');
    await expect(checkinPage.submit).toHaveCount(0);

    expect(await db.recordFor(icf.sessionId, MEMBER.email),
      'an ICF session reached the Sunday attendance collection').toBeNull();
    await page.close();
  });

  // There is deliberately no camera test for an expired code here. The display
  // page renders no QR at all once its token has expired — it shows the waiting
  // state — so a projector cannot show one, and a video of one cannot be
  // captured from the app. The refusal that matters is a member scanning a
  // photograph of last week's code, which is a stale token arriving through the
  // URL: covered in checkin-token.spec.js, and at the cheapest tier by the
  // parseScannedToken unit tests.
});
