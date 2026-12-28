import { createApp } from './app.js';
import { config } from './config.js';
import { migrate } from './db/migrate.js';
import { createPool } from './db/pool.js';

const pool = createPool(config.databaseUrl);
await migrate(pool);                       // the schema is always current before serving
const app = createApp(pool, { allowCreate: config.allowCreate });
const server = app.listen(config.port, () => console.log(`Snip API on http://localhost:${config.port}`));

// Render sends SIGTERM on deploys, restarts and sleep; Ctrl+C sends SIGINT.
async function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close();
  await pool.end();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);