import { describe, it, expect } from 'vitest';
import { renderReport } from '../../../triage/lib/report.mjs';
import { score } from '../../../triage/lib/score.mjs';

const parsed = (over = {}) => ({ passed: 1, skipped: 0, flaky: [], failures: [], runErrors: [], ...over });
const failure = { title: 'a | b @someone <img>', attempts: 3 };
const verdict = { category: 'real_bug', confidence: 'high', evidence: 'x `y` | z', reasoning: 'why', suggested_fix: 'fix', files_to_change: ['src/a.js'] };

describe('renderReport', () => {
  it('escapes log text so it cannot break the table or ping people', () => {
    const md = renderReport({ parsed: parsed({ failures: [failure] }), triaged: [{ failure, verdict }] });
    const row = md.split('\n').find((l) => l.includes('Real bug') && l.startsWith('|'));
    expect(row.match(/(?<!\\)\|/g)).toHaveLength(6);
    expect(md).not.toContain('@someone');
    expect(md).not.toMatch(/(?<!\\)<img/);
  });
  it('says a mass failure was not sent to the AI', () => {
    expect(renderReport({ parsed: parsed({ failures: [failure] }), mass: true })).toContain('None were sent to the AI');
  });
  it('still lists failures that were not triaged', () => {
    expect(renderReport({ parsed: parsed({ failures: [failure] }) })).toContain('not triaged');
  });
  it('shows run errors, and never calls such a run clean', () => {
    const md = renderReport({ parsed: parsed({ passed: 0, runErrors: ['No tests found'] }) });
    expect(md).toContain('No tests found');
    expect(md).not.toContain('Nothing to triage');
  });
});

describe('score', () => {
  it('counts a bug explained away as missed, and an unsure one separately', () => {
    const s = score([
      { id: 'a', expected: 'real_bug', actual: 'real_bug' },
      { id: 'b', expected: 'real_bug', actual: 'flaky_test' },
      { id: 'c', expected: 'real_bug', actual: 'unknown' },
      { id: 'd', expected: 'unknown', actual: 'infrastructure' },
    ]);
    expect(s).toMatchObject({ correct: 1, total: 4, accuracy: 0.25, missedBugs: ['b'], unsureBugs: ['c'], guesses: ['d'] });
  });
});
