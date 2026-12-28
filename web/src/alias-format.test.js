import { describe, it, expect } from 'vitest';
import { checkAliasFormat } from './alias-format.js';

describe('checkAliasFormat', () => {
  it('lowercases valid names', () => expect(checkAliasFormat('Summer-Sale')).toEqual({ ok: true, alias: 'summer-sale' }));
  it('rejects short, spaced, hyphen-edged and reserved names', () => {
    for (const bad of ['ab', 'a b c', '-abc', 'abc-', 'stats', 'x'.repeat(31)])
      expect(checkAliasFormat(bad).ok).toBe(false);
  });
});
