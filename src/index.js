import { createApp } from './app.js';
import { config } from './config.js';
import { migrate } from './db/migrate.js';
import { createPool } from './db/pool.js';

const pool = createPool(config.databaseUrl);
await migrate(pool);                       // the schema is always current before serving
const app = createApp(pool);
app.listen(config.port, () => console.log(`Snip API on http://localhost:${config.port}`));