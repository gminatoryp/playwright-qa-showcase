# End-to-end tests (Playwright)

Smoke + full-walkthrough tests that drive a real browser through the app.

## Run the public pages (no login, safe anytime)

```bash
npm run test:e2e:public
```

Checks the login screen, check-in page, and display page all render.
Runs against the live site (`https://app.example.com`) by default.

## Run the full admin walkthrough (read-only)

Logs in and visits every tab (Home, Members, Reports, Announcements,
Settings, ICF), asserting each renders and saving a screenshot.
It never clicks buttons that write to Firestore (no Regenerate, no Save,
no check-in submit), so it is safe against production.

Provide credentials one of two ways:

**Option A — `.env` file (recommended, set once).** Copy `.env.example` to
`.env` and fill in `PW_EMAIL` / `PW_PASSWORD`. `.env` is git-ignored, and the
Playwright config loads it automatically, so you can just run:

```bash
npm run test:e2e
```

**Option B — inline env vars (one-off):**

```bash
PW_EMAIL="you@example.com" PW_PASSWORD="your-password" npm run test:e2e
```

Without `PW_EMAIL`/`PW_PASSWORD` the admin suite is skipped automatically.

## Run REAL write flows against the Firebase emulator (safe, no production)

```bash
npm run test:e2e:emulator
```

This is where nearly all the coverage lives — about 160 tests. It boots the
Firestore + Auth emulators against the throwaway project `demo-ibc-test`, seeds
fixtures, serves the app in emulator mode (`VITE_USE_EMULATOR=true`), builds
the fake-camera QR videos, and runs the three emulator projects. Nothing
touches live data. Requires Java (for the Firestore emulator) and downloads the
emulator on first run.

The runner refuses to start if its port (`E2E_PORT`, default 5273) is already
in use. That guard is deliberate: these specs write, and they once ran against
a dev server wired to the production project because Vite had quietly moved to
the next free port. Free the port, or pass `E2E_PORT=<free port>`.

### The four emulator projects

| Project | What it covers |
| --- | --- |
| `emulator` | Everything that does not need a camera: check-in, tokens, the Sunday window, the geofence, failure paths, sign-in and the nine roles, members, head count, the display pages, reports, the maintenance cards, the Automation tab, ICF schools. |
| `emulator-camera` | ICF check-in. The ICF page has **no** route to its form except a successful in-app QR scan, so these run with Chromium playing a video of a real QR into `getUserMedia`. |
| `emulator-camera-sunday` | The Sunday projector QR, scanned for real — the only assertion that the code on the screen actually works. Separate project because the fake-camera file is fixed at browser launch, so it is one video per project. |
| `a11y` | Accessibility of the three pages reachable without signing in, via `@axe-core/playwright`. Read-only — it opens pages and inspects the DOM, never signs in and never submits, so `--project=a11y` is safe to run on its own. Scoped to `critical` violations: failing a build on advisory findings teaches people to ignore the whole check. |

Run one on its own (with the emulators and dev server already up):

```bash
npx playwright test --project=emulator
npx playwright test --project=emulator-camera
```

### Fixtures

Seed everything (what the runner does), or narrow it while iterating:

```bash
node scripts/seed-emulator.mjs                    # all of it
node scripts/seed-emulator.mjs --only=records,icf # or SEED_SETS=records,icf
```

The selectable sets are `records`, `icf`, `headcount` and `automation`. The
base — config, tokens, the roster and the nine auth users — is always seeded,
because nothing can sign in or check in without it. An unknown set name is an
error rather than a silent no-op.

`e2e/support/fixture-data.js` holds every fixture value — the nine role
logins, the roster, four weeks of attendance with known weekly totals, head
counts, schools, the automation report. Both `scripts/seed-emulator.mjs` and
the specs import it, so "3 check-ins on the most recent Sunday" is one fact in
one place rather than a seeded number and a hard-coded expectation.

Attendance hangs off `lastSundayWeekStart()` — the most recent Sunday that has
already happened — not off the current calendar week. Reports leave out a
service that has not occurred yet, so fixtures seeded against the current week
are invisible to them six days out of seven.

`e2e/support/db.js` talks to the emulator directly so a spec can assert
document ids, field values and counts rather than what the DOM happens to show.
It refuses to load unless `FIRESTORE_EMULATOR_HOST` is set and the project id
starts with `demo-`.

### The QR videos

`scripts/make-qr-video.mjs` captures the QR from the app's own display pages
and writes a raw Y4M for Chromium's fake camera. It is run by the emulator
runner **after** seeding, because the code it captures has to be the token that
was just seeded — re-seeding without rebuilding the videos leaves them stale,
and the Sunday camera spec says so when it fails.

It renders each video at the first size a real scan accepts and will not exit
successfully until both have been played into a browser and read back. That is
not belt-and-braces: html5-qrcode decodes a 250px crop of the displayed video,
how much of the source frame that covers depends on how each page lays its
scanner out, and a QR that is fractionally too large or too fine produces a
video that looks perfectly good and decodes to nothing.

### Writing a spec

- Assert the record, not the screen. The check-in page shows its success screen
  on several failure paths by design, so "Attendance Recorded!" proves nothing
  about what was stored.
- Mint your own token (`e2e/support/tokens.js`). The session id is half of the
  record's document id, so a per-test token gives per-test isolation.
- Clean up: `db.clearTestData()` removes everything the specs wrote and leaves
  the seeded fixtures alone (seeded records carry a `seed-` session id).
- Tests named `DEFECT:` pin behaviour that is **wrong**. They assert what the
  app does today so the suite stays honest and green, and carry the fix in a
  comment. They turn red when the defect is fixed — which is when they should
  be rewritten.

### Controlling the clock

Two behaviours are decided entirely by the clock: the Sunday check-in window
(6:00 AM up to but not including 12:00 noon) and token expiry. Against the real
clock they only mean anything one day a week, so the specs freeze it instead —
`e2e/support/clock.js` provides `thisSundayAt`, `thisSaturdayAt` and the
`pinTo…` helpers, which wrap `page.clock.setFixedTime`. Pin before the
navigation that renders the thing under test, since the app reads the clock on
load.

## Everything at once

```bash
npm run test:all             # unit, then rules, then the emulator e2e suites
npm run test:unit:coverage   # unit suite with a coverage report in coverage/
```

Coverage is measured over the pure modules the unit suite claims — `tokenUtils`,
`weeks`, `geoUtils`, `photoUtils`, `rememberedIdentity` and
`scripts/test-categories.mjs` — and enforced at 90% lines and functions, 85%
branches. Measuring the whole tree would report a number made mostly of
components no unit test is meant to reach, and a threshold nobody trusts is a
threshold nobody fixes. The write paths in `storage.js` and every `.jsx` are
covered at the emulator tier instead, where they can talk to Firestore.

## CI

`.github/workflows/e2e-smoke.yml` runs the public smoke tests against the live
site daily, on demand, and after pushes to `main`, and uploads the HTML report
as a build artifact.

## Options

- Target a local dev server instead of production:
  ```bash
  npm run dev   # in one terminal
  BASE_URL=http://localhost:5173 npm run test:e2e
  ```
- Screenshots are written to `e2e-screens/`.
- View the HTML report after a run: `npm run test:e2e:report`
- The suite runs on a single worker. Every emulator project shares one
  Firestore and the specs seed and clear data around themselves, so two spec
  *files* on two workers wipe each other's fixtures mid-test. `fullyParallel:
  false` alone does not prevent that — it only serialises tests within a file.

## Notes

- Uses the Chromium that ships with the dev environment
  (`/opt/pw-browsers`). On a normal machine, run `npx playwright install
  chromium` once and remove the `executablePath` line in
  `playwright.config.js`.
- These tests require outbound network access to the site and to Firebase,
  so they can't run inside the restricted CI/cloud sandbox — run them from
  your own machine.
