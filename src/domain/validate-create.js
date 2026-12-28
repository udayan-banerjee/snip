import { validateAlias } from './alias.js';
import { validateUrlInput } from './validate-url.js';

// Returns { ok: true, url, alias? } or { ok: false, errors: [...] }
export function validateCreateInput(body) {
  const urlCheck = validateUrlInput(body);
  if (typeof body !== 'object' || body === null) return urlCheck;   // nothing to read alias from

  const errors = [];
  if (!urlCheck.ok) errors.push(...urlCheck.errors);

  let alias;
  const wantsAlias = body.alias !== undefined && body.alias !== null && body.alias !== '';
  if (wantsAlias) {
    const aliasCheck = validateAlias(body.alias);
    if (aliasCheck.ok) alias = aliasCheck.alias;
    else errors.push(...aliasCheck.errors);
  }

  if (errors.length > 0) return { ok: false, errors };
  return alias ? { ok: true, url: urlCheck.url, alias } : { ok: true, url: urlCheck.url };
}