import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { isMassFailure, parseReport, sourceExcerpt } from '../../../triage/lib/parse.mjs';

const DEMO = fileURLToPath(new URL('../../../triage/demo/', import.meta.url));
const result = (status, message) => ({ status, errors: message ? [{ message, stack: message }] : [] });
const report = (tests, extra = {}) => ({
  config: { rootDir: DEMO },
  suites: [{ title: 'demo.spec.js', file: 'demo.spec.js', specs: [], suites: [{
    title: 'Group', file: 'demo.spec.js',
    specs: tests.map((t, i) => ({ title: `t${i}`, file: 'demo.spec.js', line: 11, tests: [t] })),
  }] }],
  ...extra,
});

describe('parseReport', () => {
  it('separates passed, skipped, flaky and consistently failed tests', () => {
    const r = parseReport(report([
      { status: 'expected', results: [result('passed')] },
      { status: 'skipped', results: [result('skipped')] },
      { status: 'flaky', results: [result('failed', 'x'), result('passed')] },
      { status: 'unexpected', results: [result('failed', 'a'), result('timedOut', 'a'), result('failed', 'a')] },
    ]));
    expect([r.passed, r.skipped, r.flaky.length, r.failures.length]).toEqual([1, 1, 1, 1]);
    expect(r.failures[0]).toMatchObject({ title: 'Group › t3', attempts: 3, errors: ['a'] });
  });

  it('merges retries that differ only in poll count, and keeps different errors', () => {
    const r = parseReport(report([{ status: 'unexpected', results: [
      result('failed', '16 × resolved'), result('failed', '15 × resolved'), result('failed', 'other'),
    ] }]));
    expect(r.failures[0].errors).toEqual(['16 × resolved', 'other']);
  });

  it('strips terminal colours and reports errors outside any test', () => {
    const r = parseReport({ errors: [{ message: '\u001b[31mNo tests found\u001b[39m' }] });
    expect(r.runErrors).toEqual(['No tests found']);
    expect(r.failures).toEqual([]);
  });
});

describe('sourceExcerpt', () => {
  it('stops at the end of the test', () => {
    const text = sourceExcerpt(`${DEMO}demo.spec.js`, 16);
    expect(text).toContain('checking in twice');
    expect(text).not.toContain('the form can be submitted');
  });
  it('is empty when the file is missing', () => {
    expect(sourceExcerpt('/nope.js', 1)).toBe('');
  });
});

describe('isMassFailure', () => {
  const run = (passed, failed) => ({ passed, flaky: [], failures: Array(failed).fill({}) });
  it('trips above the cap', () => {
    expect(isMassFailure(run(500, 11), 10)).toBe(true);
    expect(isMassFailure(run(500, 10), 10)).toBe(false);
  });
  it('trips when most of a run fails, but not for a tiny run', () => {
    expect(isMassFailure(run(4, 5), 10)).toBe(true);
    expect(isMassFailure(run(0, 3), 10)).toBe(false);
  });
});
