import 'dotenv/config';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { createApp } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import { createPool } from '../src/db/pool.js';

export function useTestApp() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set');
  const pool = createPool(url);
  const app = createApp(pool, { rateLimit: false }); // tests create far more than 10 links a minute

  beforeAll(async () => { await migrate(pool); });
  beforeEach(async () => { await pool.query('TRUNCATE short_urls RESTART IDENTITY'); });
  afterAll(async () => { await pool.end(); });

  return { app, pool };
}