import { describe, it, expect } from "vitest";
import { generateShortCode, isValidShortCodeFormat } from "../src/domain/short-code";
import { isReserved } from "../src/domain/reserved";

describe('generateShortCode', () => {
  it('makes 7-character codes from the alphabet that are never reserved', () => {
    for (let i = 0; i < 10_000; i++) {
      const code = generateShortCode();
      expect(code).toMatch(/^[0-9A-Za-z]{7}$/);
      expect(isReserved(code)).toBe(false);
    }
  });

  it('makes 10,000 different codes', () => {
    const codes = new Set();
    for (let i = 0; i < 10_000; i++) codes.add(generateShortCode());
    expect(codes.size).toBe(10_000);
  });
});

describe('isValidShortCodeFormat', () => {
  it.each([
    { value: 'aZ3kP9q',  expected: true },    // a normal code
    { value: '0000000',  expected: true },    // digits only is fine
    { value: 'abc123',   expected: false },   // too short (6)
    { value: 'abc12345', expected: false },   // too long (8)
    { value: 'abc-123',  expected: false },   // hyphen
    { value: 'abc_123',  expected: false },   // underscore
    { value: 'abc 123',  expected: false },   // space
    { value: '',         expected: false },   // empty
  ])('isValidShortCodeFormat("$value") is $expected', ({ value, expected }) => {
    expect(isValidShortCodeFormat(value)).toBe(expected);
  });
});