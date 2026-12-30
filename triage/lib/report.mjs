// Renders the triage result as Markdown for a job summary or a GitHub issue.
const LABEL = {
  real_bug: 'Real bug', flaky_test: 'Flaky test', test_needs_update: 'Test needs update',
  infrastructure: 'Infrastructure', unknown: 'Unknown: needs a person',
};

// Log text is untrusted: keep it from breaking the table, pinging people or
// closing a code span.
const cell = (s) => String(s ?? '')
  .replace(/\s+/g, ' ').replace(/[\\|<>[\]*_]/g, '\\$&').replace(/`/g, "'").replace(/@/g, '@\u200b').trim();
const code = (s) => `\`${String(s ?? '').replace(/\s+/g, ' ').replace(/`/g, "'").replace(/\|/g, '\\|').trim()}\``;

export function renderReport({ parsed, triaged = [], mass = false, runUrl, note }) {
  const { passed, skipped, flaky, failures, runErrors } = parsed;
  const out = ['# Test failure triage', '',
    `${passed} passed, ${failures.length} failed, ${flaky.length} flaky, ${skipped} skipped.`];
  if (runUrl) out.push('', `[Full test run](${runUrl})`);
  if (note) out.push('', `> ${note}`);

  if (runErrors.length) {
    out.push('', '## The run itself had errors', '', ...runErrors.map((e) => `- ${cell(e)}`));
  }
  if (mass) {
    out.push('', '## Mass failure', '',
      `${failures.length} tests failed together, so they probably share one cause, such as an outage or a broken sign-in. None were sent to the AI. Start with the first one.`,
      '', ...failures.map((f) => `- ${cell(f.title)}`));
  } else if (triaged.length) {
    out.push('', '## Failed every attempt', '',
      '| Test | Verdict | Confidence | Evidence | Suggested action |', '|---|---|---|---|---|',
      ...triaged.map(({ failure, verdict: v }) => `| ${cell(failure.title)} | ${LABEL[v.category]} | ${v.confidence} | ${v.evidence ? code(v.evidence) : ''} | ${cell(v.suggested_fix || v.reasoning)} |`),
      '', '### Reasoning', '',
      ...triaged.map(({ failure, verdict: v }) => `- **${cell(failure.title)}:** ${cell(v.reasoning)}${v.files_to_change.length ? ` Files: ${v.files_to_change.map(code).join(', ')}.` : ''}`),
      '', '### Was the AI right?', '', 'Tick each verdict you agree with, and comment on any you do not.', '',
      ...triaged.map(({ failure, verdict: v }) => `- [ ] ${cell(failure.title)}: ${LABEL[v.category]}`));
  }
  if (failures.length && !mass && !triaged.length) {
    out.push('', '## Failed every attempt (not triaged)', '', ...failures.map((f) => `- ${cell(f.title)}`));
  }
  if (flaky.length) {
    out.push('', '## Flaky: failed, then passed on a retry', '', ...flaky.map((f) => `- ${cell(f.title)} (${f.attempts} attempts)`));
  }
  if (!failures.length && !flaky.length && !runErrors.length) out.push('', 'Nothing to triage.');
  return `${out.join('\n')}\n`;
}
