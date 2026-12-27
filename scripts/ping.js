import pg from 'pg';
import { config } from '../src/config.js';

const client = new pg.Client({ connectionString: config.databaseUrl });
await client.connect();
console.log((await client.query('SELECT version()')).rows[0]);
await client.end();