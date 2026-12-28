import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { useTestApp } from './helpers.js';

// The codes the fake generator hands out, in order.
const codes = vi.hoisted(() => ['Dupe123', 'Dupe123', 'Fresh45']);

// Replace short-code.js for this test file only.
vi.mock('../src/domain/short-code.js', async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, generateShortCode: () => codes.shift() ?? 'Spare99' };
});

const { app } = useTestApp();

describe('createShortUrl', () => {
  it('retries with a new code when the first one is already taken', async () => {
    const first = await request(app).post('/shorten').send({ url: 'https://example.com/one' });
    expect(first.status).toBe(201);
    expect(first.body.shortCode).toBe('Dupe123');

    const second = await request(app).post('/shorten').send({ url: 'https://example.com/two' });
    expect(second.status).toBe(201);
    expect(second.body.shortCode).toBe('Fresh45');

    expect(codes).toEqual([]);   // all three codes were used: the generator ran 3 times
  });
});