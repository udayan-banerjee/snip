import pg from 'pg';
import { config } from '../src/config.js';


const sql = `INSERT INTO short_urls (url, short_code)
SELECT 'https://example.com/page/' || g, substr(md5(random()::text), 1, 7)
FROM generate_series(1, 100000) AS g
ON CONFLICT (short_code) DO NOTHING;`

const client = new pg.Client({ connectionString: config.databaseUrl });
await client.connect();
const result = await client.query(sql);
console.log(`Inserted ${result.rowCount} rows`);
await client.end();