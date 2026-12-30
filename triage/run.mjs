#!/usr/bin/env node
// Triage one Playwright run.
//
//   node triage/run.mjs --results test-reports/results.json [--context file]... [--out triage.md] [--max 10] [--dry-run]
//
// --dry-run does everything except call Claude, and prints what would be sent.
// Env: ANTHROPIC_API_KEY, TRIAGE_REDACT_NAMES (comma-separated), REPORT_RUN_URL.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isMassFailure, parseReport } from './lib/parse.mjs';
import { redact, redactFailure } from './lib/redact.mjs';
import { buildPrompt, classify } from './lib/classify.mjs';
import { renderReport } from './lib/report.mjs';

const { values: opt } = parseArgs({ options: {
  results: { type: 'string', default: 'test-reports/results.json' },
  context: { type: 'string', multiple: true, default: [] },
  out: { type: 'string', default: 'triage-report.md' },
  max: { type: 'string', default: '10' },
  'dry-run': { type: 'boolean', default: false },
} });

const max = Number(opt.max);
if (!Number.isInteger(max) || max < 1) {
  console.error('--max must be a whole number of 1 or more.');
  process.exit(2);
}

let report;
try {
  report = JSON.parse(readFileSync(opt.results, 'utf8'));
} catch (err) {
  console.error(`Cannot read the Playwright results at ${opt.results}: ${err.message}`);
  process.exit(2);
}

const names = (process.env.TRIAGE_REDACT_NAMES ?? '').split(',');
const parsed = parseReport(report);
// Redact before anything else, so the report is as clean as what the AI sees.
parsed.failures = parsed.failures.map((f) => redactFailure(f, names));
parsed.flaky = parsed.flaky.map((f) => redactFailure(f, names));
parsed.runErrors = parsed.runErrors.map((e) => redact(e, names));
const context = opt.context.map((path) => ({ path, text: redact(readFileSync(path, 'utf8'), names) }));

const mass = isMassFailure(parsed, max);
let triaged = [];
let note;
let failedCalls = 0;
if (opt['dry-run']) {
  note = 'Dry run: nothing was sent to the AI.';
  if (!mass) for (const f of parsed.failures) console.log(`${buildPrompt(f, context)}\n${'='.repeat(60)}`);
} else if (!mass && parsed.failures.length) {
  triaged = await Promise.all(parsed.failures.map(async (failure) => {
    try {
      return { failure, verdict: await classify(failure, { context }) };
    } catch (err) {
      // One failed call must not cost the rest of the report.
      failedCalls += 1;
      console.error(`Claude call failed for "${failure.title}": ${err.message}`);
      return { failure, verdict: { category: 'unknown', confidence: 'low', evidence: '', reasoning: 'The AI call failed, so this was not triaged.', suggested_fix: '', files_to_change: [] } };
    }
  }));
}

writeFileSync(opt.out, renderReport({ parsed, triaged, mass, note, runUrl: process.env.REPORT_RUN_URL }));
console.log(`Wrote ${opt.out}: ${parsed.failures.length} failed, ${parsed.flaky.length} flaky${mass ? ' (mass failure, AI skipped)' : ''}.`);
if (failedCalls) process.exitCode = 1;
