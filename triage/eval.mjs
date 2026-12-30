#!/usr/bin/env node
// Score the triage step against made-up failures with known answers.
//   node triage/eval.mjs [--out triage-score.md]
// Exits 1 if a real bug was explained away. Costs one Claude call per case.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { classify } from './lib/classify.mjs';
import { renderScore, score } from './lib/score.mjs';

const { values: opt } = parseArgs({ options: { out: { type: 'string', default: 'triage-score.md' } } });
const cases = JSON.parse(readFileSync(new URL('./eval/cases.json', import.meta.url), 'utf8'));

// Only `failure` and `context` are sent. The id and answer stay here.
const rows = await Promise.all(cases.map(async ({ id, expected, failure, context }) => {
  const verdict = await classify(failure, { context });
  return { id, expected, actual: verdict.category, confidence: verdict.confidence };
}));

const result = score(rows);
const text = renderScore(rows, result);
writeFileSync(opt.out, text);
console.log(text);
if (result.missedBugs.length) process.exitCode = 1;
