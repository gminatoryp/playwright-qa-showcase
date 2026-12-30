// Strips personal data and secrets before anything leaves the machine.
//
// Patterns catch emails, phone numbers and tokens. They cannot recognise a
// person's name, so real names must be listed (TRIAGE_REDACT_NAMES) — and the
// first line of defence is still running tests with synthetic accounts.
const PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[private-key]'],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[token]'],
  [/\b(sk-ant-|ghp_|gho_|ghs_|github_pat_|AIza|AKIA)[\w-]{10,}/g, '[secret]'],
  [/\b(Bearer)\s+[\w.~+/=-]{8,}/gi, '$1 [token]'],
  [/([?&#](?:token|t|key|sid|session|code|auth)=)[^&\s"'`)]+/gi, '$1[token]'],
  [/((?:password|passwd|secret|api_?key)["']?\s*[:=]\s*["'`])[^"'`\n]+/gi, '$1[secret]'],
  [/\w[\w.%+'-]*@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  // A home folder path carries the account name of whoever ran the tests.
  [/(\/(?:Users|home)\/)[^/\s]+/g, '$1[user]'],
  [/(?<![\d.])(?:\+?1[ .-]?)?(?:\(\d{3}\)\s?|\d{3}[ .-])\d{3}[ .-]\d{4}(?![\d.])/g, '[phone]'],
];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function redact(text, names = []) {
  let out = String(text ?? '');
  for (const [pattern, replacement] of PATTERNS) out = out.replace(pattern, replacement);
  for (const name of [...names].map((n) => n.trim()).filter(Boolean).sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, 'giu'), '[name]');
  }
  return out;
}

export function redactFailure(failure, names) {
  return {
    ...failure,
    title: redact(failure.title, names),
    errors: failure.errors.map((e) => redact(e, names)),
    source: redact(failure.source, names),
  };
}
