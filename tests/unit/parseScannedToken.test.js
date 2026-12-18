// parseScannedToken — what the camera hands the check-in pages.
//
// The QR both pages render encodes a full check-in URL, not a bare token, so
// this is the function that decides whether a scan is usable at all. It exists
// because the ICF page called decodeToken on the scan payload directly, which
// base64-decodes: a URL is not base64, so its scanner rejected the app's own
// current QR every time and left ICF check-in unreachable.
import { describe, it, expect } from 'vitest';
import { parseScannedToken, encodeToken } from '../../src/attendance/tokenUtils.js';

const token = { sessionId: 'abc123', weekStart: '2026-08-24', expires: 1788047999999 };
const encoded = encodeToken(token);

describe('parseScannedToken', () => {
  it('reads a token out of a Sunday check-in URL', () => {
    expect(parseScannedToken(`https://app.example.com/#/checkin?token=${encoded}`)).toEqual(token);
  });

  it('reads a token out of an ICF check-in URL', () => {
    expect(parseScannedToken(`https://app.example.com/#/checkin-icf?token=${encoded}`)).toEqual(token);
  });

  it('reads a URL-encoded token parameter', () => {
    // The QR builders run the base64 through encodeURIComponent, so any + or =
    // arrives percent-escaped.
    const escaped = encodeURIComponent(encoded);
    expect(parseScannedToken(`http://localhost:5273/#/checkin?token=${escaped}`)).toEqual(token);
  });

  it('reads a bare token, for a QR that carries no URL', () => {
    expect(parseScannedToken(encoded)).toEqual(token);
  });

  it('keeps the other query parameters out of the way', () => {
    expect(parseScannedToken(`https://example.com/#/checkin?foo=1&token=${encoded}&bar=2`)).toEqual(token);
  });

  it.each([
    ['a URL with no token parameter', 'https://app.example.com/#/checkin'],
    ['a URL with an empty token parameter', 'https://app.example.com/#/checkin?token='],
    ['a URL with no hash at all', 'https://app.example.com/'],
    ['an unrelated URL', 'https://example.com/some/page'],
    ['text that is not base64', 'scan me!!'],
    ['base64 of something that is not JSON', Buffer.from('hello there').toString('base64')],
    ['an empty string', ''],
    ['null', null],
    ['undefined', undefined],
    ['a number', 42],
  ])('returns null for %s', (_label, input) => {
    expect(parseScannedToken(input)).toBeNull();
  });

  it('does not try to base64-decode a URL it could not find a token in', () => {
    // The regression guard: a URL is not base64, so decoding one can only ever
    // produce nonsense or throw. It must be refused, not attempted.
    expect(parseScannedToken('https://app.example.com/#/checkin-icf')).toBeNull();
  });
});
