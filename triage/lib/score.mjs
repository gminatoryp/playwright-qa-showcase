// Compares verdicts with known answers.
export function score(rows) {
  const correct = rows.filter((r) => r.actual === r.expected).length;
  const bugs = rows.filter((r) => r.expected === 'real_bug' && r.actual !== 'real_bug');
  return {
    total: rows.length,
    correct,
    accuracy: rows.length ? correct / rows.length : 0,
    // The costly mistake: a real bug explained away. "unknown" is not a miss,
    // because it still sends a person to look.
    missedBugs: bugs.filter((r) => r.actual !== 'unknown').map((r) => r.id),
    unsureBugs: bugs.filter((r) => r.actual === 'unknown').map((r) => r.id),
    // Guessing where the honest answer was "unknown".
    guesses: rows.filter((r) => r.expected === 'unknown' && r.actual !== 'unknown').map((r) => r.id),
  };
}

export function renderScore(rows, s, kind = 'made-up failures') {
  return [
    '# Triage accuracy', '',
    `**${s.correct} of ${s.total} correct (${Math.round(s.accuracy * 100)}%)** on ${kind} with known answers.`, '',
    `- Missed real bugs: ${s.missedBugs.length ? s.missedBugs.join(', ') : 'none'}`,
    `- Real bugs marked unknown: ${s.unsureBugs.length ? s.unsureBugs.join(', ') : 'none'}`,
    `- Guessed when it should have said unknown: ${s.guesses.length ? s.guesses.join(', ') : 'none'}`, '',
    '| Case | Known answer | AI verdict | Confidence | |', '|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.id} | ${r.expected} | ${r.actual} | ${r.confidence} | ${r.actual === r.expected ? 'correct' : '**wrong**'} |`), '',
  ].join('\n');
}
