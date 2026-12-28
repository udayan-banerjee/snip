// Mirrors src/domain/alias.js + reserved.js for instant feedback; the server still validates.
const RESERVED = new Set([
  'shorten', 'stats', 'aliases', 'health', 'assets', 'api', 'admin', 'app',
  'favicon', 'robots', 'index', 'login', 'new',
]);
const PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

// Returns { ok: true, alias } or { ok: false, error }
export function checkAliasFormat(input) {
  const alias = input.trim().toLowerCase();
  if (alias.length < 3 || alias.length > 30) return { ok: false, error: 'Must be 3–30 characters' };
  if (!PATTERN.test(alias))
    return { ok: false, error: "Only letters, numbers and hyphens, and can't start or end with a hyphen" };
  if (RESERVED.has(alias)) return { ok: false, error: 'That name is reserved' };
  return { ok: true, alias };
}
