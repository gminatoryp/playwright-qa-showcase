// Turns a Playwright JSON report into the short list of failures worth triaging.
// Plain code, no AI: Playwright's own retries already separate flaky from failed.
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

const ANSI = /\u001b\[[0-9;]*m/g;
export const stripAnsi = (s) => String(s ?? '').replace(ANSI, '');

function* walk(suite, trail = []) {
  // The top-level suite's title is the file name, which is reported separately.
  const path = suite.title && suite.title !== suite.file ? [...trail, suite.title] : trail;
  for (const spec of suite.specs ?? []) yield { spec, path };
  for (const child of suite.suites ?? []) yield* walk(child, path);
}

function errorText(result) {
  const errors = result.errors?.length ? result.errors : [result.error].filter(Boolean);
  return errors
    .map((e) => stripAnsi([e.message ?? e.value, e.stack && !e.stack.startsWith(e.message) ? e.stack : ''].filter(Boolean).join('\n')))
    .join('\n---\n');
}

// The test's own source: from its first line to the `});` that closes it.
export function sourceExcerpt(file, startLine) {
  if (!file || !startLine || !existsSync(file)) return '';
  const lines = readFileSync(file, 'utf8').split('\n').slice(startLine - 1);
  const indent = lines[0]?.match(/^\s*/)[0] ?? '';
  const close = lines.findIndex((line, i) => i > 0 && line.startsWith(`${indent}})`));
  return lines.slice(0, close === -1 ? 40 : close + 1).join('\n');
}

// Retries of one failure differ only in how many times Playwright polled.
function distinct(errors) {
  const seen = new Map();
  for (const e of errors.filter(Boolean)) {
    const key = e.replace(/\d+ ×/g, 'N ×');
    if (!seen.has(key)) seen.set(key, e);
  }
  return [...seen.values()];
}

export function parseReport(report) {
  const root = report.config?.rootDir ?? process.cwd();
  const out = { passed: 0, skipped: 0, flaky: [], failures: [], runErrors: [] };
  out.runErrors = (report.errors ?? []).map((e) => stripAnsi(e.message ?? e.value));

  for (const suite of report.suites ?? []) {
    for (const { spec, path } of walk(suite)) {
      for (const test of spec.tests ?? []) {
        if (test.status === 'expected') { out.passed += 1; continue; }
        if (test.status === 'skipped') { out.skipped += 1; continue; }
        const failed = (test.results ?? []).filter((r) => !['passed', 'skipped'].includes(r.status));
        const absolute = isAbsolute(spec.file) ? spec.file : resolve(root, spec.file);
        const item = {
          title: [...path, spec.title].join(' › '),
          file: spec.file,
          line: spec.line,
          project: test.projectName ?? '',
          attempts: (test.results ?? []).length,
          // Retries often repeat one error; a different error each time is a clue.
          errors: distinct(failed.map(errorText)),
          source: sourceExcerpt(absolute, spec.line),
        };
        out[test.status === 'flaky' ? 'flaky' : 'failures'].push(item);
      }
    }
  }
  return out;
}

// Many failures at once nearly always share one cause, so asking about each
// separately wastes money and buries the answer.
export function isMassFailure({ passed, flaky, failures }, max) {
  const ran = passed + flaky.length + failures.length;
  return failures.length > max || (failures.length >= 5 && failures.length / ran > 0.5);
}
