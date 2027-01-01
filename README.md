# Playwright QA Showcase

[![Dashboard tests](https://github.com/gminatoryp/playwright-qa-showcase/actions/workflows/dashboard.yml/badge.svg)](https://github.com/gminatoryp/playwright-qa-showcase/actions/workflows/dashboard.yml)

Test automation from a production attendance and check-in web app that a community of about
300 people uses every week. The application source is private; this repository publishes the
**test suites, CI pipelines and test strategy** so the quality engineering behind it can be reviewed.

It also runs a live pipeline against a public demo: see [Live pipeline](#live-pipeline-dashboard).

> Apart from `dashboard/` and `triage/`, these files are extracted from the private app and are not
> meant to run on their own.
> Production URLs and owner emails are replaced with `example.com` placeholders.
> All test data is synthetic.

## What runs here

```bash
npm install
npm run test:list
```

This lists the 32 smoke and accessibility tests without running them or opening a browser.
The failure triage tool also runs here: `npm run test:triage`. The other suites are here to read: the emulator specs need the private app and a running Firebase
emulator, the rules tests need the app's `firestore.rules`, and the unit tests import its source.

## Live pipeline (`dashboard/`)

Every push tests the [QA Metrics Dashboard](https://qa-dash.up.railway.app), a public demo I built,
in a real browser.

**[Latest test report](https://gminatoryp.github.io/playwright-qa-showcase/)**

```
push, pull request or Monday morning
  ├─ desktop         report a defect, resolve it, switch project, filter, search
  ├─ phone           the same tests on a phone-sized screen
  └─ accessibility   WCAG 2.1 A and AA checks on nine pages and views
        └─ one merged report ─► published to GitHub Pages (main only)
```

- **Real actions on the live site.** What a visitor enters stays in their own browser, so the tests
  can report and close defects without changing the site for anyone. One test proves that.
- **Numbers are compared, not hard-coded.** The open count on the dashboard has to match the
  Defects page, before and after a defect is reported.
- **Failed runs publish their report too,** with a trace and screenshot for each failure.
- **No secrets,** so pull requests from anyone are safe to run.

Run it yourself:

```bash
npm install
npx playwright install chromium
npm run test:dashboard
```

## AI failure triage (`triage/`)

When a run fails, this sorts each failure into real bug, flaky test, test needs update, infrastructure
or unknown, and quotes the log line behind each verdict. A person makes the final call. Plain code
handles retries, redaction and mass failures; AI is used only for the judgement that code can't make.
[How it works and how it is scored](triage/README.md).

## By the numbers

| Suite | Tests | Files | Where it runs |
|---|---:|---:|---|
| Playwright end-to-end | **207** | 20 | Emulator on demand, plus scheduled read-only runs against the live site |
| ↳ smoke (live site, read-only) | 29 | 4 | |
| ↳ full flows (Firebase emulator) | 154 | 13 | |
| ↳ camera / QR-scan flows | 21 | 2 | Fake camera video feeds |
| ↳ accessibility | 3 | 1 | axe-core |
| Firestore security rules | **819** | 15 | Emulator |
| Unit (Vitest) | **537** | 42 | Push to main and pull requests; time-zone sweep on demand (6 samples included here) |
| **Total** | **1,563** | | |

## Test strategy

**Most coverage runs against a throwaway emulator, not production.** The write-heavy flows
(check-in, member edits, reports, maintenance tools) run against a seeded Firebase emulator
project, so they can create and delete data freely. The runner refuses to start if its port is
taken, a guard added after a dev server once silently pointed at production.

**Production only gets read-only checks.** The live-site smoke suite loads pages and drives the
QR check-in flow without saving anything, so it is safe to run on a schedule.

**Security rules are tested more heavily than the screens.** A hidden tab is not access control.
The 819 rules tests prove, role by role, what each of the 9 user roles can and cannot read or
write, including edge cases such as oversized fields.

**Fixtures are a single source of truth.** `e2e/support/fixture-data.js` is shared by the seeder
and the assertions, so a test never hard-codes a number the seeder produced. Member names are
chosen to break matching logic (apostrophes, hyphens, plus-addressed emails, colliding keys).

**Time zones are tested on purpose.** Week boundaries have broken before, so the unit suite runs
in several time zones (`scripts/run-unit-tests-all-zones.sh`).

**Selectors use `data-testid`.** Specs select on test IDs, not text or CSS, so copy and styling
changes don't break tests. Page objects live in `e2e/pages/`.

## CI and monitoring (`ci-workflows/`)

The app's GitHub Actions workflows, kept in `ci-workflows/` here so they don't try to run in this repository.


| Workflow | Trigger | What it does |
|---|---|---|
| `unit-tests.yml` | Push to main, pull requests | Vitest unit suite |
| `rules-tests.yml` | Push to main, pull requests | Firestore rules suite on the emulator |
| `e2e-smoke.yml` | Push to main, daily, on demand | Read-only Playwright smoke run |
| `weekly-test-report.yml` | **Every Saturday morning** | Runs the QR check-in and head-count suites against the live site before Sunday use, publishes results to the app's dashboard and emails a report |

A failing weekly run still publishes and emails its report: a red week is the report's subject,
not a reason to skip it.

## Layout

```
e2e/
  support/        fixtures, emulator DB helpers, fake clock, token helpers
  pages/          page objects
  emulator/       full write flows against the Firebase emulator
  a11y/           accessibility checks
  *.spec.js       live-site smoke suites
tests/
  rules/          Firestore security-rules tests
  unit/           sample unit tests
ci-workflows/     the private app's GitHub Actions pipelines
dashboard/        browser tests for the public QA dashboard, run on every push
triage/           AI failure triage, its demo run and its answer key
scripts/          emulator runner, seeder, report publishing
playwright.config.js   projects: smoke, emulator, emulator-camera, emulator-camera-sunday, a11y
```

## Author

**George Park**, QA Manager: [portfolio](https://gypark.vercel.app) ·
[LinkedIn](https://www.linkedin.com/in/georgeparka1)
