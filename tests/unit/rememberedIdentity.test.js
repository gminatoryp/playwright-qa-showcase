// @vitest-environment jsdom
/**
 * The pre-fill identity, stored in localStorage with a first-party cookie behind it.
 *
 * The cookie layer is the whole reason this module exists: iOS Safari's ITP
 * deletes script-writable storage after 7 days without a first-party visit, and
 * check-in is a weekly ritual that lands exactly on that boundary. The tests
 * below therefore care as much about what happens when localStorage is *gone*
 * or *broken* as about the happy path.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  readLocalIdentity,
  readRememberedIdentity,
  saveRememberedIdentity,
  clearRememberedIdentity,
  getAttemptedSession,
  setAttemptedSession,
} from '../../src/attendance/rememberedIdentity.js';

const ENDPOINT = '/.netlify/functions/remember-identity';
const IBC_KEY = 'ibc_checkin_info';
const ICF_KEY = 'icf_checkin_info';
const IBC_ATTEMPT_KEY = 'ibc_checkin_attempted';
const ICF_ATTEMPT_KEY = 'icf_checkin_attempted';

const IBC_IDENTITY = { firstName: 'Ann', lastName: 'Aster', email: 'ann@example.org' };
const ICF_IDENTITY = {
  firstName: 'Cy', lastName: 'Cole', email: 'cy@example.org',
  phone: '555-0100', school: 'State University', isMember: true,
};

let fetchMock;

beforeEach(() => {
  localStorage.clear();
  fetchMock = vi.fn(() => Promise.resolve({ ok: false, json: async () => ({}) }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Replaces localStorage wholesale — the module holds no reference to it, so a
// stub here is what the module actually sees.
function breakStorage(methods) {
  const real = window.localStorage;
  const broken = {
    getItem: (k) => real.getItem(k),
    setItem: (k, v) => real.setItem(k, v),
    removeItem: (k) => real.removeItem(k),
    clear: () => real.clear(),
    ...methods,
  };
  Object.defineProperty(window, 'localStorage', { value: broken, configurable: true });
  return () => Object.defineProperty(window, 'localStorage', { value: real, configurable: true });
}

describe('readLocalIdentity / saveRememberedIdentity round-trip', () => {
  it('saves and reads back an IBC identity', () => {
    saveRememberedIdentity('ibc', IBC_IDENTITY);
    expect(readLocalIdentity('ibc')).toEqual(IBC_IDENTITY);
  });

  it('saves and reads back an ICF identity, including its extra fields', () => {
    saveRememberedIdentity('icf', ICF_IDENTITY);
    expect(readLocalIdentity('icf')).toEqual(ICF_IDENTITY);
  });

  it('keeps the two scopes in separate keys', () => {
    saveRememberedIdentity('ibc', IBC_IDENTITY);
    saveRememberedIdentity('icf', ICF_IDENTITY);
    expect(readLocalIdentity('ibc')).toEqual(IBC_IDENTITY);
    expect(readLocalIdentity('icf')).toEqual(ICF_IDENTITY);
    expect(localStorage.getItem(IBC_KEY)).toBeTruthy();
    expect(localStorage.getItem(ICF_KEY)).toBeTruthy();
  });

  it('writes to the legacy IBC key — renaming it would log everyone out', () => {
    saveRememberedIdentity('ibc', IBC_IDENTITY);
    expect(JSON.parse(localStorage.getItem(IBC_KEY))).toEqual(IBC_IDENTITY);
  });

  it('returns null when nothing has been saved', () => {
    expect(readLocalIdentity('ibc')).toBeNull();
    expect(readLocalIdentity('icf')).toBeNull();
  });

  it('drops fields outside the scope whitelist', () => {
    // The ICF-only fields must not ride along on an IBC record, and neither
    // must anything hand-edited into the store.
    saveRememberedIdentity('ibc', { ...IBC_IDENTITY, school: 'Somewhere', isAdmin: true, role: 'admin' });
    expect(readLocalIdentity('ibc')).toEqual(IBC_IDENTITY);
  });

  it('drops non-string, non-boolean values', () => {
    saveRememberedIdentity('ibc', { firstName: 'Ann', lastName: 42, email: { nested: true } });
    expect(readLocalIdentity('ibc')).toEqual({ firstName: 'Ann' });
  });

  it('truncates an overlong field to 254 characters', () => {
    saveRememberedIdentity('ibc', { firstName: 'A'.repeat(500), lastName: 'B', email: 'b@example.org' });
    expect(readLocalIdentity('ibc').firstName).toHaveLength(254);
  });

  it('refuses to save a record with no first name', () => {
    saveRememberedIdentity('ibc', { lastName: 'Aster', email: 'ann@example.org' });
    expect(localStorage.getItem(IBC_KEY)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses to save a non-object', () => {
    for (const value of [null, undefined, 'Ann', 42, []]) {
      saveRememberedIdentity('ibc', value);
    }
    expect(localStorage.getItem(IBC_KEY)).toBeNull();
  });

  it('fires the cookie write without awaiting it', () => {
    saveRememberedIdentity('ibc', IBC_IDENTITY);
    // localStorage is already populated by the time the call returns.
    expect(readLocalIdentity('ibc')).toEqual(IBC_IDENTITY);
    expect(fetchMock).toHaveBeenCalledWith(ENDPOINT, expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      body: JSON.stringify({ scope: 'ibc', identity: IBC_IDENTITY }),
    }));
  });

  it('does not throw when the cookie write rejects', () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    expect(() => saveRememberedIdentity('ibc', IBC_IDENTITY)).not.toThrow();
    expect(readLocalIdentity('ibc')).toEqual(IBC_IDENTITY);
  });
});

describe('readLocalIdentity with a corrupted or hostile store', () => {
  it('returns null for a value that is not JSON', () => {
    localStorage.setItem(IBC_KEY, 'not json at all {{{');
    expect(readLocalIdentity('ibc')).toBeNull();
  });

  it('returns null for JSON that is not an object', () => {
    for (const raw of ['"a string"', '42', 'true', 'null', '[]']) {
      localStorage.setItem(IBC_KEY, raw);
      expect(readLocalIdentity('ibc'), raw).toBeNull();
    }
  });

  it('returns null for a partially written record with no first name', () => {
    localStorage.setItem(IBC_KEY, JSON.stringify({ lastName: 'Aster', email: 'ann@example.org' }));
    expect(readLocalIdentity('ibc')).toBeNull();
  });

  it('strips injected fields from a hand-edited record', () => {
    localStorage.setItem(IBC_KEY, JSON.stringify({
      ...IBC_IDENTITY, role: 'admin', memberRole: 'elder', __proto__: { polluted: true },
    }));
    expect(readLocalIdentity('ibc')).toEqual(IBC_IDENTITY);
  });

  it('returns null for an unknown scope rather than throwing', () => {
    localStorage.setItem(IBC_KEY, JSON.stringify(IBC_IDENTITY));
    expect(readLocalIdentity('nosuchscope')).toBeNull();
  });

  it('returns null when localStorage itself throws on read', () => {
    // Safari private browsing, and some locked-down enterprise profiles.
    const restore = breakStorage({ getItem: () => { throw new DOMException('denied', 'SecurityError'); } });
    try {
      expect(readLocalIdentity('ibc')).toBeNull();
    } finally { restore(); }
  });
});

describe('saveRememberedIdentity when the store is full', () => {
  it('swallows a quota error and still writes the cookie layer', () => {
    const restore = breakStorage({
      setItem: () => { throw new DOMException('exceeded the quota', 'QuotaExceededError'); },
    });
    try {
      expect(() => saveRememberedIdentity('ibc', IBC_IDENTITY)).not.toThrow();
      // The cookie is the layer that survives ITP anyway, so a full localStorage
      // must not stop it being written.
      expect(fetchMock).toHaveBeenCalledWith(ENDPOINT, expect.objectContaining({ method: 'POST' }));
    } finally { restore(); }
  });

  it('swallows a quota error when healing from the cookie layer', async () => {
    const restore = breakStorage({
      setItem: () => { throw new DOMException('exceeded the quota', 'QuotaExceededError'); },
    });
    try {
      fetchMock.mockResolvedValue({ ok: true, json: async () => ({ identity: IBC_IDENTITY }) });
      // The read still returns the identity; only the write-back is lost.
      await expect(readRememberedIdentity('ibc')).resolves.toEqual(IBC_IDENTITY);
    } finally { restore(); }
  });
});

describe('readRememberedIdentity: the Safari 7-day purge fallback', () => {
  it('answers from localStorage without touching the network', async () => {
    saveRememberedIdentity('ibc', IBC_IDENTITY);
    fetchMock.mockClear();
    await expect(readRememberedIdentity('ibc')).resolves.toEqual(IBC_IDENTITY);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to the cookie when ITP has purged localStorage', async () => {
    // This is the scenario the module was written for: the attender did not
    // clear anything, Safari did, and the Set-Cookie layer is still there.
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ identity: IBC_IDENTITY }) });
    await expect(readRememberedIdentity('ibc')).resolves.toEqual(IBC_IDENTITY);
    expect(fetchMock).toHaveBeenCalledWith(
      `${ENDPOINT}?scope=ibc`,
      expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }),
    );
  });

  it('heals localStorage from the cookie hit, so the next 7-day window starts fresh', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ identity: IBC_IDENTITY }) });
    await readRememberedIdentity('ibc');
    expect(readLocalIdentity('ibc')).toEqual(IBC_IDENTITY);
  });

  it('sanitizes what comes back from the function, same as a local read', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ identity: { ...IBC_IDENTITY, role: 'admin', school: 'Elsewhere' } }),
    });
    await expect(readRememberedIdentity('ibc')).resolves.toEqual(IBC_IDENTITY);
    expect(readLocalIdentity('ibc')).toEqual(IBC_IDENTITY);
  });

  it('url-encodes the scope', async () => {
    await readRememberedIdentity('a b&c');
    expect(fetchMock).toHaveBeenCalledWith(`${ENDPOINT}?scope=a%20b%26c`, expect.anything());
  });

  it('returns null when the function is not deployed (static host)', async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    await expect(readRememberedIdentity('ibc')).resolves.toBeNull();
  });

  it('returns null when the device is offline', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(readRememberedIdentity('ibc')).resolves.toBeNull();
  });

  it('returns null when the response body is not JSON', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => { throw new SyntaxError('bad json'); } });
    await expect(readRememberedIdentity('ibc')).resolves.toBeNull();
  });

  it('returns null when the cookie holds no identity', async () => {
    for (const body of [{}, { identity: null }, { identity: {} }, { identity: 'ann' }]) {
      fetchMock.mockResolvedValue({ ok: true, json: async () => body });
      await expect(readRememberedIdentity('ibc'), JSON.stringify(body)).resolves.toBeNull();
      expect(localStorage.getItem(IBC_KEY)).toBeNull();
    }
  });
});

describe('clearRememberedIdentity', () => {
  it('clears both the identity and the attempt marker locally', () => {
    saveRememberedIdentity('ibc', IBC_IDENTITY);
    setAttemptedSession('ibc', 'session-abc');
    clearRememberedIdentity('ibc');
    expect(readLocalIdentity('ibc')).toBeNull();
    expect(getAttemptedSession('ibc')).toBeNull();
  });

  it('asks the function to drop the cookie too', () => {
    clearRememberedIdentity('ibc');
    expect(fetchMock).toHaveBeenCalledWith(ENDPOINT, expect.objectContaining({
      method: 'DELETE',
      credentials: 'same-origin',
      body: JSON.stringify({ scope: 'ibc' }),
    }));
  });

  it('leaves the other scope alone', () => {
    saveRememberedIdentity('ibc', IBC_IDENTITY);
    saveRememberedIdentity('icf', ICF_IDENTITY);
    clearRememberedIdentity('ibc');
    expect(readLocalIdentity('ibc')).toBeNull();
    expect(readLocalIdentity('icf')).toEqual(ICF_IDENTITY);
  });

  it('does not throw when localStorage or the network refuses', () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    const restore = breakStorage({ removeItem: () => { throw new Error('denied'); } });
    try {
      expect(() => clearRememberedIdentity('ibc')).not.toThrow();
    } finally { restore(); }
  });

  it('is a no-op when nothing was remembered', () => {
    expect(() => clearRememberedIdentity('ibc')).not.toThrow();
    expect(readLocalIdentity('ibc')).toBeNull();
  });
});

describe('getAttemptedSession / setAttemptedSession', () => {
  it('round-trips a session id', () => {
    setAttemptedSession('ibc', 'session-abc');
    expect(getAttemptedSession('ibc')).toBe('session-abc');
  });

  it('returns null before anything is set', () => {
    expect(getAttemptedSession('ibc')).toBeNull();
    expect(getAttemptedSession('icf')).toBeNull();
  });

  it('keeps the scopes apart', () => {
    setAttemptedSession('ibc', 'ibc-session');
    setAttemptedSession('icf', 'icf-session');
    expect(getAttemptedSession('ibc')).toBe('ibc-session');
    expect(getAttemptedSession('icf')).toBe('icf-session');
    expect(localStorage.getItem(IBC_ATTEMPT_KEY)).toBe('ibc-session');
    expect(localStorage.getItem(ICF_ATTEMPT_KEY)).toBe('icf-session');
  });

  it('overwrites on a new session', () => {
    setAttemptedSession('ibc', 'first');
    setAttemptedSession('ibc', 'second');
    expect(getAttemptedSession('ibc')).toBe('second');
  });

  it('writes nothing to the cookie layer — it is a local duplicate guard only', () => {
    setAttemptedSession('ibc', 'session-abc');
    getAttemptedSession('ibc');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns null instead of throwing when localStorage is unavailable', () => {
    const restore = breakStorage({ getItem: () => { throw new Error('denied'); } });
    try {
      expect(getAttemptedSession('ibc')).toBeNull();
    } finally { restore(); }
  });

  it('swallows a quota error on write — losing the marker only costs a re-submit', () => {
    const restore = breakStorage({
      setItem: () => { throw new DOMException('exceeded the quota', 'QuotaExceededError'); },
    });
    try {
      expect(() => setAttemptedSession('ibc', 'session-abc')).not.toThrow();
    } finally { restore(); }
  });

  it('survives losing the marker to an ITP purge — the writes are idempotent', () => {
    setAttemptedSession('ibc', 'session-abc');
    localStorage.clear(); // ITP
    expect(getAttemptedSession('ibc')).toBeNull();
    setAttemptedSession('ibc', 'session-abc');
    expect(getAttemptedSession('ibc')).toBe('session-abc');
  });
});
