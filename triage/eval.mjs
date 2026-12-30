#!/usr/bin/env node
// Score the triage step against failures with known answers: the made-up set by
// default, or your own file of real ones, which is redacted before it is sent.
//   node triage/eval.mjs [--cases private/cases.json] [--out triage-score.md]
// Exits 1 if a real bug was explained away. Costs one Claude call per case.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { classify } from './lib/classify.mjs';
import { redact, redactFailure } from './lib/redact.mjs';
import { renderScore, score } from './lib/score.mjs';

const { values: opt } = parseArgs({ options: { cases: { type: 'string' }, out: { type: 'string', default: 'triage-score.md' } } });
const cases = JSON.parse(readFileSync(opt.cases ?? new URL('./eval/cases.json', import.meta.url), 'utf8'));

const names = (process.env.TRIAGE_REDACT_NAMES ?? '').split(',');

// Only `failure` and `context` are sent. The id and answer stay here.
const rows = await Promise.all(cases.map(async ({ id, expected, failure, context }) => {
  const verdict = await classify(redactFailure(failure, names), {
    context: (context ?? []).map((c) => ({ ...c, text: redact(c.text, names) })),
  });
  return { id, expected, actual: verdict.category, confidence: verdict.confidence };
}));

const result = score(rows);
const text = renderScore(rows, result, opt.cases ? 'real failures' : 'made-up failures');
writeFileSync(opt.out, text);
console.log(text);
if (result.missedBugs.length) process.exitCode = 1;
