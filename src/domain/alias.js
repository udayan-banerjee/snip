import { isReserved } from "./reserved.js";

export const ALIAS_MIN = 3;
export const ALIAS_MAX = 30;
export const ALIAS_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

// Returns { ok: true, alias } or { ok: false, errors: [...] }
export function validateAlias(input) {
  if (typeof input !== "string")
    return { ok: false, errors: ["alias must be a string"] };
  const alias = input.trim().toLowerCase();
  if (!(alias.length >= ALIAS_MIN && alias.length <= ALIAS_MAX))
    return { ok: false, errors: ["alias must be 3–30 characters"] };
  if (!ALIAS_PATTERN.test(alias))
    return {
      ok: false,
      errors: [
        "alias can only contain letters, numbers and hyphens, and can't start or end with a hyphen",
      ],
    };
  if (isReserved(alias))
    return { ok: false, errors: ["that name is reserved"] };
  return { ok: true, alias };
}
