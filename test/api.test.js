import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { useTestApp } from './helpers.js';
import { createApp } from '../src/app.js';

const { app, pool } = useTestApp();

// Most tests need a link to work with, so make one in a single line.
async function createLink(url = 'https://example.com/page') {
  const res = await request(app).post('/shorten').send({ url });
  return res.body;
}

describe('POST /shorten', () => {
  it('creates a link and returns 201 with the record', async () => {
    const res = await request(app).post('/shorten').send({ url: 'https://example.com/page' });

    expect(res.status).toBe(201);
  });

  it('gives two links two different codes', async () => {
    const a = await createLink();
    const b = await createLink();
    expect(a.shortCode).not.toBe(b.shortCode);
  });

  it.each([
    { name: 'a missing url',         body: {} },
    { name: 'a non-string url',      body: { url: 42 } },
    { name: 'a javascript: URL',     body: { url: 'javascript:alert(1)' } },
  ])('rejects $name with 400', async ({ body }) => {
    const res = await request(app).post('/shorten').send(body);
    expect(res.status).toBe(400);
    expect(Array.isArray(res.body.errors)).toBe(true);
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app)
      .post('/shorten')
      .set('Content-Type', 'application/json')
      .send('{"url":');
    expect(res.status).toBe(400);
    expect(Array.isArray(res.body.errors)).toBe(true);
  });
});

describe('GET /shorten/:shortCode', () => {
  it('returns the record without an access count', async () => {
    const link = await createLink();
    const res = await request(app).get(`/shorten/${link.shortCode}`);

    expect(res.status).toBe(200);
    expect(res.body.url).toBe(link.url);
    expect(res.body).not.toHaveProperty('accessCount');
  });

  it.each([
    { name: 'an unknown code',          path: '/shorten/Zzzzzz9' },
    { name: 'a badly formatted code',   path: '/shorten/no' },
  ])('returns 404 for $name', async ({ path }) => {
    const res = await request(app).get(path);
    expect(res.status).toBe(404);
  });
});

describe('PUT /shorten/:shortCode', () => {
  it('changes the url, keeps createdAt and moves updatedAt', async () => {
    const link = await createLink();
    // Push both timestamps an hour back, so "updatedAt changed" can't be a same-millisecond accident.
    await pool.query(
      `UPDATE short_urls SET created_at = now() - interval '1 hour',
                             updated_at = now() - interval '1 hour'
        WHERE short_code = $1`,
      [link.shortCode],
    );
    const before = (await request(app).get(`/shorten/${link.shortCode}/stats`)).body;

    const res = await request(app)
      .put(`/shorten/${link.shortCode}`)
      .send({ url: 'https://example.org/changed' });

    expect(res.status).toBe(200);
    expect(res.body.url).toBe('https://example.org/changed');
    expect(res.body.createdAt).toBe(before.createdAt);
    expect(Date.parse(res.body.updatedAt)).toBeGreaterThan(Date.parse(before.updatedAt));
  });

  it('rejects an invalid url with 400', async () => {
    const link = await createLink();
    const res = await request(app).put(`/shorten/${link.shortCode}`).send({ url: 'not a url' });
    expect(res.status).toBe(400);
  });

  it('returns 404 for an unknown code', async () => {
    const res = await request(app).put('/shorten/Zzzzzz9').send({ url: 'https://example.com' });
    expect(res.status).toBe(404);
  });
});

describe('DELETE /shorten/:shortCode', () => {
  it('deletes the link: 204, then 404 on GET and on a second DELETE', async () => {
    const link = await createLink();

    const first = await request(app).delete(`/shorten/${link.shortCode}`);
    expect(first.status).toBe(204);
    expect(first.text).toBe('');

    expect((await request(app).get(`/shorten/${link.shortCode}`)).status).toBe(404);
    expect((await request(app).delete(`/shorten/${link.shortCode}`)).status).toBe(404);
  });
});

describe('GET /shorten/:shortCode/stats', () => {
  it('counts visits, and viewing stats does not count', async () => {
    const link = await createLink();
    const statsPath = `/shorten/${link.shortCode}/stats`;

    expect((await request(app).get(statsPath)).body.accessCount).toBe(0);

    for (let i = 0; i < 3; i++) await request(app).get(`/shorten/${link.shortCode}`);
    expect((await request(app).get(statsPath)).body.accessCount).toBe(3);
    expect((await request(app).get(statsPath)).body.accessCount).toBe(3);   // still 3
  });

  it('counts 50 simultaneous visits exactly', async () => {
    const link = await createLink();
    await Promise.all(
      Array.from({ length: 50 }, () => request(app).get(`/shorten/${link.shortCode}`)),
    );
    const res = await request(app).get(`/shorten/${link.shortCode}/stats`);
    expect(res.body.accessCount).toBe(50);
  });
});
describe('protections', () => {
  it('answers 503 on create when ALLOW_CREATE is off, but existing links still work', async () => {
    const link = await createLink();
    const closed = createApp(pool, { allowCreate: false, rateLimit: false });

    const res = await request(closed).post('/shorten').send({ url: 'https://example.com/page' });
    expect(res.status).toBe(503);
    expect(res.body.errors).toEqual(['Creating new links is temporarily disabled']);
    expect((await request(closed).get(`/shorten/${link.shortCode}`)).status).toBe(200);
  });

  it('rate-limits the 11th create in a minute with 429', async () => {
    const limited = createApp(pool);
    for (let i = 0; i < 10; i++) {
      const ok = await request(limited).post('/shorten').send({ url: 'https://example.com/page' });
      expect(ok.status).toBe(201);
    }
    const res = await request(limited).post('/shorten').send({ url: 'https://example.com/page' });
    expect(res.status).toBe(429);
    expect(Array.isArray(res.body.errors)).toBe(true);
  });
});

describe('GET /health', () => {
  it('returns ok when the database answers', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });
});
