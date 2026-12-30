import { describe, it, expect, vi } from 'vitest';
import cases from '../../../triage/eval/cases.json';
import { buildPrompt, CATEGORIES, checkVerdict, classify } from '../../../triage/lib/classify.mjs';

const failure = { title: 'T', file: 'a.spec.js', line: 3, project: 'smoke', attempts: 3, errors: ['Expected: "1"\nReceived: "2"'], source: 'test()' };
const verdict = { category: 'real_bug', confidence: 'high', evidence: 'Received: "2"', reasoning: 'r', suggested_fix: 'f', files_to_change: [] };
const fakeClient = (reply) => ({ beta: { messages: { create: vi.fn(async () => reply) } } });
const reply = (body, stop_reason = 'end_turn') => ({ stop_reason, content: [{ type: 'text', text: typeof body === 'string' ? body : JSON.stringify(body) }] });

describe('classify', () => {
  it('returns a verdict whose evidence is in the log', async () => {
    expect(await classify(failure, { client: fakeClient(reply(verdict)) })).toEqual(verdict);
  });

  it('turns invented evidence into unknown', async () => {
    const v = await classify(failure, { client: fakeClient(reply({ ...verdict, evidence: 'Received: "99"' })) });
    expect(v.category).toBe('unknown');
    expect(v.reasoning).toContain('real_bug');
  });

  it.each(['refusal', 'max_tokens', 'schema_enforcement_failed'])('treats stop reason %s as unknown', async (stop) => {
    expect((await classify(failure, { client: fakeClient(reply(verdict, stop)) })).category).toBe('unknown');
  });

  it('treats invalid JSON as unknown', async () => {
    expect((await classify(failure, { client: fakeClient(reply('{')) })).category).toBe('unknown');
  });

  it('passes API errors up to the caller', async () => {
    const client = { beta: { messages: { create: async () => { throw new Error('401'); } } } };
    await expect(classify(failure, { client })).rejects.toThrow('401');
  });
});

describe('checkVerdict', () => {
  it('ignores spacing but rejects trivial or malformed evidence', () => {
    expect(checkVerdict({ ...verdict, evidence: 'Received:   "2"' }, buildPrompt(failure)).category).toBe('real_bug');
    expect(checkVerdict({ ...verdict, evidence: '2' }, buildPrompt(failure)).category).toBe('unknown');
    expect(checkVerdict({ category: 'nonsense' }, '').category).toBe('unknown');
  });
});

describe('answer key', () => {
  it('has unique ids, valid answers and every category', () => {
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(new Set(cases.map((c) => c.expected))).toEqual(new Set(CATEGORIES));
  });
  it('never puts the answer in what the AI reads', () => {
    for (const c of cases) {
      const prompt = buildPrompt(c.failure, c.context);
      for (const word of [c.id, ...CATEGORIES.filter((x) => x.includes('_'))]) expect(prompt).not.toContain(word);
    }
  });
});
