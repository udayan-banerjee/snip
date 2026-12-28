import pg from 'pg';
import { config } from '../src/config.js';
import { createShortUrl, findAndCountAccess, getStats, deleteShortUrl } from '../src/db/short-urls.js';

const pool = new pg.Pool({ connectionString: config.databaseUrl });
const CALLS = 1000;

async function naiveIncrement(pool, code) {
  const { rows } = await pool.query(
    'SELECT access_count FROM short_urls WHERE short_code = $1', [code]);
  const next = Number(rows[0].access_count) + 1;
  await pool.query(
    'UPDATE short_urls SET access_count = $2 WHERE short_code = $1', [code, next]);
}

async function readCount(code) {
  return (await getStats(pool, code)).accessCount;
}

try {
  // 1. A test link to count visits on
  const { shortCode } = await createShortUrl(pool, 'https://example.com/counter-race');

  // 2–3. 200 naive increments, all at once
  await Promise.all(Array.from({ length: CALLS }, () => naiveIncrement(pool, shortCode)));
  const naive = await readCount(shortCode);

  // 4. Reset to 0, then 200 atomic increments, all at once
  await pool.query('UPDATE short_urls SET access_count = 0 WHERE short_code = $1', [shortCode]);
  await Promise.all(Array.from({ length: CALLS }, () => findAndCountAccess(pool, shortCode)));
  const atomic = await readCount(shortCode);

  // 5. Results, then clean up
  console.log(`naive (read, then write): ${naive} / ${CALLS}`);
  console.log(`atomic (one UPDATE):      ${atomic} / ${CALLS}`);
  await deleteShortUrl(pool, shortCode);
} finally {
  await pool.end();
}