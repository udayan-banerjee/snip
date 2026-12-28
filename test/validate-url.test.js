import { describe, it, expect } from 'vitest';
import { validateUrlInput } from '../src/domain/validate-url.js';

const MSG = {
  notObject:   'request body must be a JSON object',
  required:    'url is required',
  notString:   'url must be a string',
  invalid:     'url must be a valid URL',
  badProtocol: 'url must start with http:// or https://',
  tooLong:     'url must be at most 2048 characters',
};

describe('validateUrlInput accepts', () => {
  it.each([
    { input: 'https://example.com',        expected: 'https://example.com/' },
    { input: 'http://example.com/a?b=c#d', expected: 'http://example.com/a?b=c#d' },
    { input: '   https://example.com   ',  expected: 'https://example.com/' },   // trimmed
  ])('"$input"', ({ input, expected }) => {
    expect(validateUrlInput({ url: input })).toEqual({ ok: true, url: expected });
  });

  it('normalizes the URL it returns', () => {
    const result = validateUrlInput({ url: 'HTTPS://EXAMPLE.COM/Path' });
    expect(result).toEqual({ ok: true, url: 'https://example.com/Path' });
  });
});

describe('validateUrlInput rejects', () => {
  it.each([
    { name: 'a missing body',        body: undefined,                   message: MSG.notObject },
    { name: 'an empty object',       body: {},                          message: MSG.required },
    { name: 'a number',              body: { url: 42 },                 message: MSG.notString },
    { name: 'an empty string',       body: { url: '' },                 message: MSG.required },
    { name: 'text that is not a URL', body: { url: 'not a url' },       message: MSG.invalid },
    { name: 'a javascript: URL',     body: { url: 'javascript:alert(1)' }, message: MSG.badProtocol },
    { name: 'a data: URL',           body: { url: 'data:text/html,hi' }, message: MSG.badProtocol },
    { name: 'an ftp: URL',           body: { url: 'ftp://example.com' }, message: MSG.badProtocol },
    { name: 'a 3,000-character URL', body: { url: 'https://example.com/' + 'a'.repeat(3000) }, message: MSG.tooLong },
  ])('$name', ({ body, message }) => {
    const result = validateUrlInput(body);
    expect(result.ok).toBe(false);
    expect(result.errors).toContain(message);
  });
});