#!/usr/bin/env node
/**
 * Publish a Playwright run to the dashboard's Automation tab.
 *
 * Reads the Playwright JSON report (test-reports/results.json), buckets each
 * test into the Automation-tab categories, and writes one document to the
 * `automation_reports` Firestore collection in exactly the shape
 * src/attendance/AutomationTab.jsx expects.
 *
 * Why not the older save-test-results.js: that script counted "✓" characters in
 * the console log — which also matched summary lines — and then filled the
 * per-category breakdown with fixed test counts derived from the overall rate,
 * so the categories on the page were not measurements at all. This reads the
 * structured report instead, so every number on the page traces to a real test.
 *
 * Usage:
 *   FIREBASE_SERVICE_ACCOUNT='{...}' node scripts/publish-test-report.mjs
 *   node scripts/publish-test-report.mjs --dry-run     # parse + summarise only
 *
 * Optional env:
 *   REPORT_RUN_URL  Link to the CI run holding the full HTML report.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORY_KEYS, categoryFor, grade } from './test-categories.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const RESULTS_FILE = path.join(ROOT, 'test-reports', 'results.json');
const SUMMARY_FILE = path.join(ROOT, 'test-reports', 'report-summary.json');

const dryRun = process.argv.includes('--dry-run');

// ── Read the Playwright JSON report ───────────────────────────
if (!fs.existsSync(RESULTS_FILE)) {
  console.error(`No Playwright report at ${RESULTS_FILE}.`);
  console.error('Run the suite with the json reporter first (see playwright.config.js).');
  process.exit(1);
}

const report = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8'));

// Specs nest arbitrarily deep under describe blocks; flatten them, keeping the
// full title so the category patterns match on the same text a reader sees.
function collectSpecs(suite, trail = []) {
  const title = [...trail, suite.title].filter(Boolean);
  const specs = (suite.specs || []).map((spec) => {
    const runs = (spec.tests || []).flatMap((t) => t.results || []);
    return {
      name: [...title, spec.title].join(' › '),
      title: spec.title,
      passed: spec.ok === true,
      // Playwright marks a skipped spec ok, so without this a suite skipped for
      // missing credentials would publish as a pass it never earned.
      skipped: (spec.tests || []).every((t) => t.status === 'skipped'),
      duration: runs.reduce((sum, r) => sum + (Number(r.duration) || 0), 0),
    };
  });
  const nested = (suite.suites || []).flatMap((s) => collectSpecs(s, title));
  return [...specs, ...nested];
}

const allSpecs = (report.suites || []).flatMap((s) => collectSpecs(s));
const skippedSpecs = allSpecs.filter((s) => s.skipped);
if (skippedSpecs.length) {
  console.log(`Skipped (not counted): ${skippedSpecs.length} — e.g. ${skippedSpecs[0].name}`);
}
const specs = allSpecs.filter((s) => !s.skipped);

if (!specs.length) {
  console.error('The Playwright report contains no tests — refusing to publish an empty run.');
  process.exit(1);
}

// ── Overall measures ──────────────────────────────────────────
const total = specs.length;
const passed = specs.filter((s) => s.passed).length;
const failed = total - passed;
const successRate = Math.round((passed / total) * 100);
const status = grade(passed, total);

// stats.duration is wall-clock for the whole run and is what "Run duration" on
// the dashboard means; fall back to summing the tests when it is absent.
const durationMs = Number(report.stats?.duration)
  || specs.reduce((sum, s) => sum + s.duration, 0);
const duration = Math.round(durationMs / 1000);

// ── Per-category measures ─────────────────────────────────────
const buckets = Object.fromEntries(CATEGORY_KEYS.map((k) => [k, { tests: 0, passed: 0 }]));
const uncategorised = [];

for (const spec of specs) {
  const key = categoryFor(spec.title);
  if (!key) {
    uncategorised.push(spec.title);
    continue;
  }
  buckets[key].tests += 1;
  if (spec.passed) buckets[key].passed += 1;
}

// A category with no matching test is written as 0 tests rather than omitted,
// so the dashboard can render it "Not measured" instead of silently dropping
// the row. Its own normaliser already treats a missing category that way.
const results = {};
for (const key of CATEGORY_KEYS) {
  const b = buckets[key];
  const rate = b.tests ? Math.round((b.passed / b.tests) * 100) : null;
  results[key] = {
    status: grade(b.passed, b.tests),
    tests: b.tests,
    passed: b.passed,
    passRate: rate,
  };
}

const failures = specs.filter((s) => !s.passed).map((s) => s.name);

// ── Assemble the document ─────────────────────────────────────
const timestamp = Date.now();
const docId = `report_${new Date(timestamp).toISOString().split('T')[0]}`;
const runUrl = process.env.REPORT_RUN_URL || null;

const reportDoc = {
  timestamp,
  status,
  successRate,
  totalTests: total,
  passedTests: passed,
  failedTests: failed,
  duration,
  results,
  failures,
  ...(runUrl ? { reportUrls: { html: runUrl } } : {}),
  savedAt: timestamp,
};

// The email step reads this, so write it before touching the network — a
// Firestore outage should not also cost you the notification.
fs.mkdirSync(path.dirname(SUMMARY_FILE), { recursive: true });
fs.writeFileSync(SUMMARY_FILE, JSON.stringify({ docId, ...reportDoc }, null, 2));

console.log(`Run: ${passed}/${total} passed (${successRate}%) — ${status}, ${duration}s`);
for (const key of CATEGORY_KEYS) {
  const r = results[key];
  console.log(`  ${key}: ${r.tests ? `${r.passed}/${r.tests} (${r.passRate}%) ${r.status}` : 'not measured'}`);
}
if (uncategorised.length) {
  console.log(`\nNot in any category (counted in the totals only):`);
  for (const name of uncategorised) console.log(`  - ${name}`);
}
if (failures.length) {
  console.log(`\nFailing:`);
  for (const name of failures) console.log(`  ✗ ${name}`);
}
console.log(`\nSummary written to ${SUMMARY_FILE}`);

// ── Write to Firestore ────────────────────────────────────────
if (dryRun) {
  console.log('--dry-run: skipping the Firestore write.');
  process.exit(0);
}

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) {
  console.error('Missing FIREBASE_SERVICE_ACCOUNT — cannot publish to the dashboard.');
  process.exit(1);
}

const { default: admin } = await import('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
await admin.firestore().doc(`automation_reports/${docId}`).set(reportDoc);
console.log(`Published automation_reports/${docId}`);
await admin.app().delete();
