import { describe, it, expect } from 'vitest';
import { redact } from '../../../triage/lib/redact.mjs';

describe('redact', () => {
  it.each([
    ["fill('ada.o'neil+x@example.org')", "fill('[email]')"],
    ["email='ada@example.org'", "email='[email]'"],
    ['call 215-555-0142 or (215) 555-0142', 'call [phone] or [phone]'],
    ['https://a.example/#/checkin?token=abc123&x=1', 'https://a.example/#/checkin?token=[token]&x=1'],
    ['Authorization: Bearer abcdefghijkl', 'Authorization: Bearer [token]'],
    ["password: 'hunter2 two'", "password: '[secret]'"],
    ['at /Users/someone/app/x.js:3:1', 'at /Users/[user]/app/x.js:3:1'],
    ['jwt eyJhbGci.eyJzdWIi.c2ln', 'jwt [token]'],
  ])('%s', (input, expected) => expect(redact(input)).toBe(expected));

  it('leaves ordinary log text alone', () => {
    const log = 'Expected: "1"\nReceived: "2"\nTimeout: 15000ms at demo.spec.js:20:43 on 2026-12-26';
    expect(redact(log)).toBe(log);
  });

  it('removes listed names as whole words, longest first', () => {
    expect(redact('Ann Lee met Ann; Annual report', ['Ann', 'Ann Lee', ''])).toBe('[name] met [name]; Annual report');
  });
});
