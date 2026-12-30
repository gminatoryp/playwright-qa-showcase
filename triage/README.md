# AI failure triage

Sorts the failures from a Playwright run so a person can start with the ones that matter.

```
Playwright results ─► parse ─► redact ─► mass failure? ─► Claude ─► check evidence ─► report ─► you decide
                      code     code      code             AI        code              code
```

1. **Parse.** Playwright retries each failure twice. Passed on a retry means flaky; failed all three
   attempts means it needs a verdict. No AI involved.
2. **Redact.** Emails, phone numbers, tokens, passwords and home-folder names are removed.
3. **Check for mass failure.** More than 10 failures, or 5 or more that make up most of the run, are
   reported as one shared problem and not sent to the AI.
4. **Classify.** Claude picks real bug, flaky test, test needs update, infrastructure or unknown,
   with a confidence, a quoted log line and a suggested fix.
5. **Check the evidence.** If the quoted line isn't in the log, the verdict is replaced with unknown.
6. **Report.** Markdown with a checklist for recording whether each verdict was right.

It never edits code, merges or deploys.

## Try it

```bash
npm run test:triage     # unit tests, no key needed
npx playwright install chromium
npm run triage:demo     # a small suite that fails on purpose
npm run triage -- --results test-reports/demo-results.json --context triage/demo/checkin.html --dry-run
```

`--dry-run` prints exactly what would be sent. To get real verdicts, set `ANTHROPIC_API_KEY` and drop
that flag. The **Triage demo** workflow does the whole thing on GitHub, using a repository secret.

The demo's right answers:

| Demo test | Answer |
|---|---|
| checking in twice counts one person | Real bug |
| the form can be submitted | Test needs update |
| the hosted page loads | Infrastructure |
| the count updates after check-in | Flaky, found by the retry without AI |

## Scoring

`npm run triage:eval` runs 12 made-up failures with known answers (`eval/cases.json`) and reports
accuracy, real bugs missed, and guesses where the honest answer was unknown. It fails if any real bug
was explained away, because that is the mistake that costs the most.

To score real failures, put them in a file of the same shape and pass `--cases`. Keep that file out of
this public repo (`private/` is ignored by git), and report its score separately from the made-up one.

## Limits

- Redaction can't recognise names by itself. List real ones in `TRIAGE_REDACT_NAMES`, and run tests
  with synthetic accounts. Screenshots and traces are never sent.
- Twelve cases show whether it works at all. They don't predict accuracy on real failures.
- The AI sees only the error, the test and files passed with `--context`.
- If CI can't start at all, nothing here runs. That needs a separate alert.
