# Snip – URL Shortener Build Guide

*A URL-shortening service with a REST API, a PostgreSQL database, and a React frontend that handles the short links. Based on the roadmap.sh "URL Shortening Service" project.*

**What you're building:** a REST API that turns long URLs into short codes (`https://your-app/aZ3kP9q`), or into a custom name the person chooses (`https://your-app/summer-sale`), lets you read, update and delete them, and counts how often each one is used, plus a small React app where people create links, see their statistics, and get redirected when they open a short link. "Snip" is a working name; call it whatever you like.

**How to use this document:** work through the phases in order. Every phase produces something that runs and ends with a checkpoint; don't move on until you pass it honestly. Each phase has:

- **Goal:** what it achieves and why the project needs it.
- **Concepts:** what to understand before building, with **🔁 Refresher** boxes for things from The Odin Project.
- **Implementation plan:** numbered steps, each naming the file to create or change. Setup and small helpers come with complete code; the core parts come with key snippets and a precise description of the rest, so the design work stays yours.
- **Checkpoint**, **Common mistakes**, **🛠 Troubleshooting** and **🗣 Explain it back**.

**Assumed setup:** Windows with **PowerShell**; JavaScript (ES modules), Node, Express, PostgreSQL in Docker with the plain `pg` driver, React with Vite; hosting on Neon and Render. If you've already done the Tidewater setup, Phase 1 will feel familiar; it's repeated here so this guide stands on its own.

---

## Contents

1. [[#Phase 0 – Understanding the project|Phase 0: Understanding the project]]
2. [[#Phase 1 – Tools and project setup|Phase 1: Tools and project setup]]
3. [[#Phase 2 – The database and migrations|Phase 2: The database and migrations]]
4. [[#Phase 3 – Short codes and URL validation|Phase 3: Short codes and URL validation]]
5. [[#Phase 4 – The data access layer|Phase 4: The data access layer]]
6. [[#Phase 5 – The REST API|Phase 5: The REST API]]
7. [[#Phase 6 – Integration tests|Phase 6: Integration tests]]
8. [[#Phase 7 – Custom aliases|Phase 7: Custom aliases]]
9. [[#Phase 8 – The React frontend|Phase 8: The React frontend]]
10. [[#Phase 9 – Hosting|Phase 9: Hosting]]
11. [[#Phase 10 – README and interview preparation|Phase 10: README and interview preparation]]
12. [[#Final reference|Final reference]]

---

# Phase 0 – Understanding the project

## Goal

Understand what the project requires, the few ideas it's really about (REST design, unique random codes, database indexing, redirects, safe counting), and the plan, before writing code.

## Concepts

### What the project asks for

From the roadmap.sh specification:

| Endpoint | Purpose | Success | Errors |
|---|---|---|---|
| `POST /shorten` with `{ "url": "..." }` | Create a short URL | `201 Created` + record | `400` on invalid input |
| `GET /shorten/:shortCode` | Get the original URL | `200 OK` + record | `404` if unknown |
| `PUT /shorten/:shortCode` with `{ "url": "..." }` | Change where a code points | `200 OK` + updated record | `400`, `404` |
| `DELETE /shorten/:shortCode` | Delete a short URL | `204 No Content` | `404` |
| `GET /shorten/:shortCode/stats` | Record plus `accessCount` | `200 OK` | `404` |

A **record** looks like this (the stats response adds `"accessCount": 10`):

```json
{
  "id": "1",
  "url": "https://www.example.com/some/long/url",
  "shortCode": "abc123",
  "createdAt": "2021-09-01T12:00:00Z",
  "updatedAt": "2021-09-01T12:00:00Z"
}
```

Short codes must be **unique and randomly generated**. Updating changes `updatedAt` but never `createdAt`.

**One addition beyond the specification:** people may choose their own name for a link (a **custom alias**, such as `summer-sale`) instead of a random code, and check whether a name is free before using it. Random codes stay the default. Phase 7 adds this after the specified API is built and tested. Authentication is out of scope. The optional frontend calls the API, and **the frontend, not the API, looks up the original URL and redirects** the visitor.

### REST in one page

**REST** is a convention for designing HTTP APIs around **resources** (here, short URLs) addressed by URLs, with HTTP **methods** saying what to do:

| Method | Meaning | Safe to repeat? |
|---|---|---|
| `GET` | Read | Yes, changes nothing (in principle) |
| `POST` | Create | No, each call creates another |
| `PUT` | Replace or update | Yes, the same update twice gives the same result |
| `DELETE` | Remove | Yes, it's gone either way |

"Safe to repeat" is called **idempotent**. **Status codes** tell the client what happened without it parsing the body: `200 OK`, `201 Created` (and here's the new thing), `204 No Content` (it worked; there's nothing to send back), `400 Bad Request` (your input is wrong), `404 Not Found`, `429 Too Many Requests`, `500 Internal Server Error` (the server's fault).

One wrinkle: the spec's `GET /shorten/:shortCode` **increments the access count**, so it isn't strictly "safe". That follows from the design: the frontend calls this endpoint when someone opens a short link, so a retrieve *is* an access. The stats endpoint doesn't count. Write this decision down; it's a good interview point.

### Redirects

When someone opens `https://your-app/aZ3kP9q`, they must end up at the long URL. There are two ways:

- **Server redirect:** the server answers with status `301` (moved permanently, which browsers cache, so later visits skip your server and aren't counted) or `302` (temporary, not cached) and a `Location` header. Fast, works without JavaScript.
- **Client redirect (this project's spec):** the server serves the React app; the app reads the code from the address, calls the API, and sends the browser on with `window.location.replace(url)`. Slightly slower (the app loads first) but keeps the API purely JSON, as the spec asks.

You'll build the client redirect, and be able to explain the trade-off.

### Unique random codes

The codes come from 62 characters (`0–9`, `A–Z`, `a–z`), 7 long: 62⁷ ≈ **3.5 trillion** possibilities. Two requirements:

- **Unpredictable:** if codes were sequential (`aaaaaa1`, `aaaaaa2`), anyone could walk through every link people created. Codes come from **cryptographically secure** randomness (Node's `crypto`), never `Math.random()`, whose output can be predicted.
- **Unique:** random codes can collide. With a million links stored, a new code collides about once in 3.5 million tries: rare but not impossible. The fix isn't "check, then insert" (two requests could check at the same moment and both insert); it's a **`UNIQUE` constraint** in the database plus a retry when an insert is rejected (Phase 4).

### Database indexing

Every redirect looks a code up: `WHERE short_code = $1`. Without an **index**, Postgres reads every row (a **sequential scan**), which gets slower as the table grows. An index is a sorted structure (a B-tree) that lets Postgres jump to the row directly. A `UNIQUE` constraint creates one automatically. Phase 2 shows the difference on 100,000 rows.

### Counting accesses safely

Two visitors open the same link at the same moment. If the code reads the count (say 10), adds 1 and writes 11, both write 11: one visit is lost. This **lost update** is a classic concurrency bug. The fix is to let the database do the increment in one statement: `SET access_count = access_count + 1`. Phase 4 demonstrates both.

### Architecture

```text
Browser (React app)                          Node process
┌────────────────────┐   fetch /shorten/…   ┌─────────────────────────────────┐
│ Home: create link  │ ───────────────────► │ Express                         │
│ Stats: view/edit   │ ◄─────────────────── │  routes  → validation           │
│ /:code: redirect   │        JSON          │          → repository (SQL)     │──► PostgreSQL
└────────────────────┘                      │  serves the built React app     │   short_urls
                                            └─────────────────────────────────┘
```

The server code is split into layers, each with one job:

| Layer | Job | Knows about |
|---|---|---|
| **Routes** (`src/routes/`) | HTTP: read the request, call the logic, choose the status code | Express |
| **Domain** (`src/domain/`) | Pure rules: generating codes, validating URLs | Nothing external |
| **Repository** (`src/db/`) | SQL: every database query lives here | `pg` |

Pure domain code can be unit-tested in milliseconds; SQL in one place is easy to review; routes stay short.

### Decisions

| Topic | Decision |
|---|---|
| Language | JavaScript with ES modules (`import`/`export`) |
| Server | Express 5 |
| Database | PostgreSQL 17 in Docker locally, Neon in production, plain `pg` with hand-written SQL |
| Schema changes | Numbered SQL migration files and a small migration runner you build |
| Short codes | 7 characters from 62, `crypto` randomness, `UNIQUE` constraint + retry |
| What counts as an access | `GET /shorten/:shortCode` (the frontend calls it to redirect); stats doesn't count |
| Error format | Always `{ "errors": ["message", ...] }` |
| Custom aliases | Optional; 3–30 lowercase letters, digits and hyphens; stored in the same column as random codes; `409` if taken; fixed after creation |
| Frontend | React + Vite + React Router; client-side redirect |
| Tests | Vitest unit tests; integration tests with Supertest against a test database |
| Hosting | One Render web service (API + built frontend) + Neon |

### Roadmap and time

| Phase | Estimate at 8–12 h/week |
|---|---|
| 0 Understanding | half a day |
| 1 Setup | 1 day |
| 2 Database and migrations | 1–2 days |
| 3 Codes and validation | 1–2 days |
| 4 Data access | 2 days |
| 5 REST API | 2 days |
| 6 Integration tests | 2 days |
| 7 Custom aliases | 2 days |
| 8 Frontend | 3–4 days |
| 9 Hosting | 1–2 days |
| 10 README | 1 day |
| **Total** | **about 17–21 days, roughly 3.5 weeks** |

## Checkpoint

- [ ] I can list the five endpoints with their success and error status codes
- [ ] I can explain idempotency and why GET /shorten/:code isn't strictly "safe" here
- [ ] I can explain 301 vs 302 vs a client-side redirect
- [ ] I can explain why "check if the code exists, then insert" is wrong
- [ ] I can explain the lost-update bug in one sentence

## 🗣 Explain it back

1. Why must short codes be unpredictable, not just unique?
2. Why would a `301` redirect break the access counter?
3. Why are the server's layers split into routes, domain and repository?

---

# Phase 1 – Tools and project setup

## Goal

Install the tools, create the project, and run Postgres in Docker. At the end, `npm run ping` prints the Postgres version and the project is on GitHub.

## Concepts

### Docker and Compose

Docker runs programs in **containers**: isolated, disposable environments. Running Postgres in one means nothing is installed on Windows itself and the database can be recreated in seconds. On Windows, Docker runs containers inside **WSL 2**. **Docker Compose** describes containers in `docker-compose.yml` so `docker compose up -d` starts them.

### ES modules in Node

The project uses **ES modules**: `import` and `export`, the same syntax as React. Setting `"type": "module"` in `package.json` tells Node to treat every `.js` file this way. Three things to know:

- **Relative imports need the file extension:** `import { config } from './config.js'`, not `'./config'`. Without it, Node fails with "Cannot find module".
- **Scripts can use `await` at the top level**, outside any function, which keeps small scripts short.
- **Older packages written in CommonJS** (the `require` style), such as `pg`, are imported whole: `import pg from 'pg'`, then `pg.Pool`.

Node runs `.js` files directly, so there's no build step. `node --watch` restarts the server whenever you save a file.

JavaScript doesn't check what kind of data arrives. A request body could be anything, which is why Phase 3 writes validation, and why the guide describes the shape of important objects (a record, a result) in comments.

### Settings and `.env`

Settings that differ between machines, and passwords, live in **environment variables** (`process.env.NAME`), loaded locally from a `.env` file by `dotenv`. `.env` is never committed; `.env.example` (same names, no secrets) is. One config module reads everything and **fails fast** with a clear message if something's missing.

## Implementation plan

1. **Install WSL 2 and Docker Desktop.** In PowerShell **as administrator**: `wsl --install`, restart, then check `wsl --version` (run `wsl --update` if older than 2.1.5). Make sure Task Manager → Performance → CPU shows "Virtualization: Enabled". Install Docker Desktop from docker.com with the WSL 2 option, start it, and check in a normal PowerShell window:
   ```powershell
   docker --version
   docker compose version
   docker run hello-world
   ```

2. **Install Node (LTS from nodejs.org), Git and VS Code** (with the Vitest extension). Check `node -v`, `npm -v`, `git --version`. Set your Git identity once with `git config --global user.name "Your Name"` and `git config --global user.email "you@example.com"`. If npm later says "running scripts is disabled on this system", run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

3. **Create the project.**
   ```powershell
   mkdir snip
   cd snip
   git init
   npm init -y
   npm pkg set type=module
   mkdir src\domain, src\db, src\routes, scripts, migrations, test
   npm install express pg dotenv
   npm install -D vitest
   ```

4. **Set the scripts in `package.json`:**
   ```json
   "scripts": {
     "dev": "node --watch src/index.js",
     "start": "node src/index.js",
     "test": "vitest",
     "test:run": "vitest run",
     "ping": "node scripts/ping.js",
     "migrate": "node scripts/migrate.js"
   }
   ```
   `dev`, `start` and `migrate` won't work until later phases.

5. **Create `.gitignore`:**
   ```gitignore
   node_modules/
   dist/
   .env
   coverage/
   *.log
   ```

6. **Create `docker-compose.yml`:**
   ```yaml
   services:
     db:
       image: postgres:17
       environment:
         POSTGRES_USER: snip
         POSTGRES_PASSWORD: snip
         POSTGRES_DB: snip
       ports:
         - "5432:5432"
       volumes:
         - pgdata:/var/lib/postgresql/data
   volumes:
     pgdata:
   ```
   The user, password and database are created only the first time the volume is created; changing them later needs `docker compose down -v` (which deletes the data).

   If you also run Tidewater's Compose project, both want port 5432. Stop one (`docker compose stop` in its folder) or map this one to `"5433:5432"` and use port 5433 in the URLs below.

7. **Start Postgres and create a second database for tests.**
   ```powershell
   docker compose up -d
   docker compose exec db psql -U snip -d snip -c "CREATE DATABASE snip_test;"
   ```
   Tests (Phase 6) delete data freely, so they get their own database.

8. **Create `.env` and `.env.example`:**
   ```bash
   # .env (never committed)
   DATABASE_URL=postgres://snip:snip@localhost:5432/snip
   TEST_DATABASE_URL=postgres://snip:snip@localhost:5432/snip_test
   PORT=3000
   ```
   `.env.example` has the same lines with placeholder passwords.

9. **Create `src/config.js`:**
    ```js
    import 'dotenv/config';

    function required(name) {
      const value = process.env[name];
      if (!value) throw new Error(`${name} is not set. Add it to your .env file (see .env.example).`);
      return value;
    }

    export const config = {
      databaseUrl: required('DATABASE_URL'),
      port: Number(process.env.PORT ?? 3000),
    };
    ```

10. **Create `scripts/ping.js`:**
    ```js
    import pg from 'pg';
    import { config } from '../src/config.js';

    const client = new pg.Client({ connectionString: config.databaseUrl });
    await client.connect();
    console.log((await client.query('SELECT version()')).rows[0]);
    await client.end();
    ```
    Run `npm run ping`. `pg` is an older CommonJS package, so it's imported whole (`import pg from 'pg'`) and used as `pg.Client` / `pg.Pool`.

11. **Create `DECISIONS.md`** with the decisions table from Phase 0, then commit and push: run `git status` (make sure `.env` isn't listed), `git add .`, `git commit -m "Phase 1: setup"`, create an empty GitHub repository and push to it.

## Checkpoint

- [ ] docker run hello-world works
- [ ] npm run ping prints the Postgres version
- [ ] Both snip and snip_test databases exist (`\l` inside psql lists them)
- [ ] Renaming .env makes npm run ping fail with "DATABASE_URL is not set"
- [ ] The project is on GitHub without .env

## 🛠 Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `Cannot connect to the Docker daemon` | Docker Desktop isn't running. |
| `running scripts is disabled on this system` | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once. |
| Password errors or "database does not exist" though Docker is running | Another Postgres (installed on Windows, or Tidewater's container) is using port 5432. Stop it or change the port mapping. |
| `Cannot find module '../src/config'` | Add `.js` to the import. |
| `Cannot use import statement outside a module` | `"type": "module"` missing from `package.json`. |

## 🗣 Explain it back

1. Why do tests get a separate database?
2. Why does the config module throw instead of returning `undefined`?

---

# Phase 2 – The database and migrations

## Goal

Create the `short_urls` table through a **migration** (a numbered SQL file applied by a small runner you build), and see with your own eyes why the index on short codes matters.

## Concepts

### 🔁 Refresher: tables, keys and types

| Type / rule | Meaning |
|---|---|
| `BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY` | Postgres numbers rows itself; the primary key uniquely identifies each row |
| `TEXT` | A string of any length |
| `VARCHAR(16)` | A string of at most 16 characters |
| `NOT NULL` | A value is required |
| `UNIQUE` | No two rows may have the same value (and Postgres builds an index for it) |
| `DEFAULT now()` | Filled in automatically when not given |
| `TIMESTAMPTZ` | Date and time with time zone |

`pg` returns `BIGINT` values to JavaScript as **strings** (a JavaScript number can't hold every 64-bit value exactly) and `TIMESTAMPTZ` as `Date` objects. Conveniently, the spec's example shows `"id": "1"` as a string, and `JSON.stringify` turns a `Date` into an ISO string like `"2021-09-01T12:00:00.000Z"`.

### Migrations

Your schema will change over time, on your laptop, in the test database and in production. Running `CREATE TABLE` by hand in each place doesn't scale and is easy to get wrong. **Migrations** are numbered SQL files (`001_create_short_urls.sql`, `002_...`), each describing one change. A **migration runner** keeps a table (`schema_migrations`) recording which files have been applied and runs the new ones in order. Every database then reaches the same schema by running one command. Each file runs inside a transaction, so a broken migration leaves nothing half-applied.

Rule: **never edit a migration that has already been applied somewhere**. Add a new one instead.

### Indexes and `EXPLAIN ANALYZE`

`EXPLAIN ANALYZE <query>` runs a query and shows how Postgres executed it and how long it took. `Seq Scan` means it read the whole table; `Index Scan` means it used an index to jump to the rows. The `UNIQUE` constraint on `short_code` gives you an index for free; there's no index on `url`, so searching by URL scans everything.

## Implementation plan

1. **Create `migrations/001_create_short_urls.sql`:**
   ```sql
   CREATE TABLE short_urls (
     id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     url           TEXT NOT NULL,
     short_code    VARCHAR(16) NOT NULL UNIQUE,
     access_count  BIGINT NOT NULL DEFAULT 0,
     created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   ```
   Columns use `snake_case` (the SQL convention); the API uses `camelCase`. Phase 4 converts between them.

2. **Create `src/db/migrate.js`**, the runner, as a function so scripts and tests can both use it:
   ```js
   import { readdir, readFile } from 'node:fs/promises';
   import path from 'node:path';
   import pg from 'pg';

   /** Applies every migration file not yet recorded in schema_migrations. Returns the files applied. */
   export async function migrate(pool, dir = path.resolve('migrations')) {
     await pool.query(`
       CREATE TABLE IF NOT EXISTS schema_migrations (
         name        TEXT PRIMARY KEY,
         applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
       )`);
     const done = new Set(
       (await pool.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name),
     );
     const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();

     const applied = [];
     for (const file of files) {
       if (done.has(file)) continue;
       const sql = await readFile(path.join(dir, file), 'utf8');
       const client = await pool.connect();
       try {
         await client.query('BEGIN');
         await client.query(sql);
         await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
         await client.query('COMMIT');
         applied.push(file);
       } catch (err) {
         await client.query('ROLLBACK');
         throw new Error(`Migration ${file} failed: ${err.message}`);
       } finally {
         client.release();
       }
     }
     return applied;
   }
   ```
   `path.resolve('migrations')` is relative to the folder the program is started from, which is always the project root here (locally and on Render).

3. **Create `src/db/pool.js`:**
   ```js
   import pg from 'pg';

   export function createPool(connectionString) {
     return new pg.Pool({ connectionString, max: 10, statement_timeout: 5_000 });
   }
   ```
   `statement_timeout` stops any single query after 5 seconds, so one bad query can't hold a connection forever.

4. **Create `scripts/migrate.js`:**
   ```js
   import { config } from '../src/config.js';
   import { migrate } from '../src/db/migrate.js';
   import { createPool } from '../src/db/pool.js';

   const pool = createPool(config.databaseUrl);
   try {
     const applied = await migrate(pool);
     console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Already up to date');
   } finally {
     await pool.end();
   }
   ```
   Run `npm run migrate` twice: the first run applies `001`, the second says "Already up to date".

5. **Look at the result** in `psql`:
   ```powershell
   docker compose exec db psql -U snip -d snip
   ```
   Then `\d short_urls` (note the index the `UNIQUE` constraint created, `short_urls_short_code_key`) and `SELECT * FROM schema_migrations;`. `\q` quits.

6. **See the index at work.** Create `scripts/seed-many.js`, which inserts 100,000 fake rows in one statement:
   ```sql
   INSERT INTO short_urls (url, short_code)
   SELECT 'https://example.com/page/' || g, substr(md5(random()::text), 1, 7)
   FROM generate_series(1, 100000) AS g
   ON CONFLICT (short_code) DO NOTHING;
   ```
   Run it with a `pg.Client` the same way as `ping.js` and print how many rows were inserted (`result.rowCount`). It will be slightly under 100,000: `md5` codes use only 16 characters, so with 100,000 of them a few collide, and `ON CONFLICT DO NOTHING` skips those. That's the collision problem from Phase 0, live. (Your real codes will use 62 characters, making collisions far rarer.)

   Then compare, in `psql`, using one real code from `SELECT short_code FROM short_urls LIMIT 1;`:
   ```sql
   EXPLAIN ANALYZE SELECT * FROM short_urls WHERE short_code = 'abc1234';
   EXPLAIN ANALYZE SELECT * FROM short_urls WHERE url = 'https://example.com/page/99999';
   ```
   The first should be an `Index Scan` taking a fraction of a millisecond; the second a `Seq Scan` that's much slower. Write both times in `DECISIONS.md`. Then clear the fake rows: `TRUNCATE short_urls;`.

7. **Commit.**

## Checkpoint

- [ ] npm run migrate applies 001 once, then reports "Already up to date"
- [ ] `\d short_urls` shows the unique index on short_code
- [ ] EXPLAIN ANALYZE shows Index Scan for short_code and Seq Scan for url, with times recorded
- [ ] I can explain why migrations run inside a transaction

## Common mistakes

- Editing `001` after applying it. The runner won't re-run it; add `002` instead.
- Creating tables by hand in `psql`, so the test and production databases drift from yours.

## 🛠 Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `relation "short_urls" already exists` | You created it by hand before running the runner. Drop it (`DROP TABLE short_urls;`) and run `npm run migrate`. |
| `ENOENT ... migrations` | The command was run from a different folder. Run it from the project root. |

## 🗣 Explain it back

1. Why does the seed insert fewer than 100,000 rows?
2. Where does the index on `short_code` come from?

---

# Phase 3 – Short codes and URL validation

## Goal

Write the two pieces of pure logic the API depends on, **generating short codes** and **validating URLs**, and set up Vitest with your first unit tests.

## Concepts

### Secure randomness

`Math.random()` is fast but predictable: its internal state can be reconstructed from a few outputs, after which every future code is guessable. Node's `crypto.randomInt(n)` draws from the operating system's secure randomness and returns a whole number from 0 to n − 1. Use it for anything someone shouldn't be able to guess.

### Reserved codes

The frontend's short links live at the top of your site (`/aZ3kP9q`), next to real paths like `/stats` and `/assets` (where Vite puts the built files). A random 7-character code could, in theory, be exactly `shorten`, `favicon` or another real path. Keep a small list of **reserved** words and regenerate if a code matches one, case-insensitively. The list lives in its own module, because Phase 7's custom names must avoid the same words.

### URL validation, and why it's a security issue

The frontend will send visitors to whatever URL is stored. If someone stores `javascript:alert(document.cookie)`, the redirect would *run code* on your site in the visitor's browser: a cross-site scripting (XSS) attack. So validation isn't just tidiness. The rules:

- The body must be an object with a `url` field that's a string.
- After trimming spaces, it must parse with JavaScript's built-in `new URL(text)` (it throws on invalid input).
- Its protocol must be exactly `http:` or `https:`. This blocks `javascript:`, `data:`, `file:` and the rest.
- It must have a hostname, and be at most 2,048 characters.

`new URL()` also normalizes the URL (for example lowercasing the hostname); store the normalized `href`.

### Results instead of exceptions

For expected failures like bad input, return a value describing the outcome instead of throwing:

```js
// success: { ok: true, url: 'https://example.com/' }
// failure: { ok: false, errors: ['url must start with http:// or https://'] }
```

The caller checks `if (!result.ok)` and reads `result.errors`; otherwise it reads `result.url`. Every outcome is visible in the code that handles it. Exceptions stay for unexpected failures (the database is down).

### Unit tests and Vitest

An automated test runs part of your program and checks the result, every time you run it. **Unit tests** check one piece in isolation, here pure functions, in milliseconds. Each follows **Arrange, Act, Assert**. Vitest finds files ending in `.test.js`:

- `describe('name', () => {...})` groups tests; `it('does something', () => {...})` is one test, named as a sentence.
- `expect(x).toBe(y)` checks exact equality (numbers, strings, booleans); `toEqual` checks contents (arrays, objects); `toMatch(/regex/)` checks a string against a pattern; `toContain` checks an array or string includes something.
- `it.each([...])('name $field', (row) => {...})` runs one test body for every row of a table: a **table-driven test**. Perfect for "these inputs are valid, these aren't".

Habits: watch each test fail once by breaking the code briefly (a test that can't fail checks nothing), and test the edges, not just the happy path.

## Implementation plan

1. **Create `src/domain/reserved.js`** and **`src/domain/short-code.js`:**
   ```js
   // src/domain/reserved.js
   /** Words that can never be codes or custom names, because the app's own pages and API use them. */
   const RESERVED = new Set([
     'shorten', 'stats', 'aliases', 'health', 'assets', 'api', 'admin', 'app',
     'favicon', 'robots', 'index', 'login', 'new',
   ]);

   export function isReserved(value) {
     return RESERVED.has(value.toLowerCase());
   }
   ```
   ```js
   // src/domain/short-code.js
   import { randomInt } from 'node:crypto';
   import { isReserved } from './reserved.js';

   export const CODE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
   export const CODE_LENGTH = 7;

   export function generateShortCode() {
     while (true) {
       let code = '';
       for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
       if (!isReserved(code)) return code;
     }
   }
   ```
   Add `isValidShortCodeFormat(value)` yourself, returning true only for exactly 7 characters from the alphabet (a regular expression like `/^[0-9A-Za-z]{7}$/` works). The API uses it to answer `404` for obviously wrong codes without asking the database.

2. **Create `src/domain/validate-url.js`** exporting `validateUrlInput(body)`, which returns a result in the shape above, following the rules in the concepts section. Return all the problems you find as readable messages, for example `"url is required"`, `"url must be a valid URL"`, `"url must start with http:// or https://"`, `"url must be at most 2048 characters"`. Start by checking that `body` is an object (`typeof body === 'object' && body !== null`) before reading `url` from it.

3. **Write `test/short-code.test.js`:**
   - Over 10,000 generated codes, every one matches `/^[0-9A-Za-z]{7}$/` and none is reserved.
   - 10,000 generated codes are all different (put them in a `Set` and check its size). Not a proof of randomness, but it catches a generator that's broken or barely random.
   - `isValidShortCodeFormat`: table-driven cases for valid codes, too short, too long, and containing `-`, `_` or a space.

4. **Write `test/validate-url.test.js`** as table-driven tests:
   - **Accepted:** `https://example.com`, `http://example.com/a?b=c#d`, a URL with spaces around it (accepted, trimmed).
   - **Rejected, each with the right message:** missing body, `{}`, `{ "url": 42 }`, `""`, `not a url`, `javascript:alert(1)`, `data:text/html,hi`, `ftp://example.com`, and a 3,000-character URL.
   - The stored value is normalized: `HTTPS://EXAMPLE.COM/Path` becomes `https://example.com/Path`.

   Run `npm run test:run`, then break `validateUrlInput` on purpose (allow every protocol) and watch the `javascript:` test fail. Change it back.

5. **Commit.**

## Checkpoint

- [ ] npm run test:run passes, and I've seen the javascript: test fail when validation was broken
- [ ] Generated codes are 7 characters from the alphabet, never reserved, and 10,000 are all distinct
- [ ] I can explain why accepting javascript: URLs would be a security hole
- [ ] I can explain why the generator uses crypto.randomInt and not Math.random

## Common mistakes

- Validating with a hand-written regular expression for URLs instead of `new URL()`. URL syntax is far more complicated than it looks.
- Checking only that the URL parses: `javascript:alert(1)` parses fine.
- Throwing errors for bad input, which makes the route handler's job messier.

## 🛠 Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `No test files found` | Test files must end in `.test.js`. |
| `new URL('example.com')` throws | Correct: without a protocol it isn't a valid absolute URL. Decide whether to reject it (simplest) or add `https://` for the user, and record the choice. |

## 🗣 Explain it back

1. Why return a `{ ok, ... }` result instead of throwing for invalid input?
2. Why are some codes reserved?
3. What does a table-driven test save you?

---

# Phase 4 – The data access layer

## Goal

Put every SQL query in one module, the **repository**, with one function per operation the API needs. Along the way, handle code collisions properly and see the lost-update bug happen, then fix it.

## Concepts

### 🔁 Refresher: `node-postgres`

`pool.query(sql, params)` borrows a connection, runs one statement and returns it. Always pass values as parameters (`$1`, `$2`), never by building SQL strings, which prevents SQL injection. The result has `rows` (an array of objects keyed by column name) and `rowCount`. `RETURNING *` at the end of an `INSERT`, `UPDATE` or `DELETE` makes Postgres return the affected rows, saving a second query.

### The repository pattern

All SQL lives in `src/db/short-urls.js`. Routes never write SQL; they call functions like `findByCode`. The benefits: you can review every query in one file, change the database layer without touching HTTP code, and test the two separately. The repository also converts database rows (`short_code`, `created_at`) into API records (`shortCode`, `createdAt`).

### Collisions: let the database decide

The wrong way to guarantee uniqueness: check whether a code exists, then insert. Two requests could both check, both see "free", and both insert. That's a **race condition**. The right way: just insert. The `UNIQUE` constraint makes Postgres reject a duplicate with error code `23505` (`unique_violation`). Catch exactly that error, generate a new code, and try again, up to a few times. The database is the only place that can make "is it free? take it" one atomic step.

### The lost update

Two visitors open the same link at once:

```text
Visitor A: SELECT access_count  → 10
Visitor B: SELECT access_count  → 10
Visitor A: UPDATE ... SET access_count = 11
Visitor B: UPDATE ... SET access_count = 11     ← one visit lost
```

The fix is a single statement that reads and writes together:

```sql
UPDATE short_urls SET access_count = access_count + 1 WHERE short_code = $1 RETURNING *;
```

Postgres locks the row while updating it, so concurrent increments queue up and none is lost. "Read in JavaScript, then write" is wrong for counters; "let the database do the arithmetic" is right.

## Implementation plan

1. **Know the record shape.** Every function in the repository returns records in the API's format:
   ```js
   // { id: '1', url: 'https://...', shortCode: 'aZ3kP9q', createdAt: Date, updatedAt: Date }
   // stats records add: accessCount: 3   (a number)
   ```
   `createdAt` and `updatedAt` stay `Date` objects; `JSON.stringify` (which `res.json` uses) turns them into ISO strings.

2. **Create `src/db/short-urls.js`.** Start with the conversion from a database row to a record:
   ```js
   import { generateShortCode } from '../domain/short-code.js';

   // A database row looks like:
   // { id: '1', url, short_code, access_count: '0', created_at: Date, updated_at: Date }
   // (BIGINT columns arrive as strings)

   function toRecord(row) {
     return { id: row.id, url: row.url, shortCode: row.short_code,
              createdAt: row.created_at, updatedAt: row.updated_at };
   }
   ```
   Write `toStats(row)` yourself: the record plus `accessCount: Number(row.access_count)`.

3. **Write `createShortUrl(pool, url)`** with collision retry:
   ```js
   function isUniqueViolation(err) {
     return err?.code === '23505';
   }

   export async function createShortUrl(pool, url) {
     for (let attempt = 0; attempt < 5; attempt++) {
       try {
         const { rows } = await pool.query(
           'INSERT INTO short_urls (url, short_code) VALUES ($1, $2) RETURNING *',
           [url, generateShortCode()],
         );
         return toRecord(rows[0]);
       } catch (err) {
         if (isUniqueViolation(err)) continue;   // the code was taken: try another
         throw err;
       }
     }
     throw new Error('Could not generate a unique short code after 5 attempts');
   }
   ```

4. **Write the other functions yourself**, each one SQL statement with `RETURNING *` where useful, returning `null` when no row matched:

   | Function | SQL idea | Returns |
   |---|---|---|
   | `findAndCountAccess(pool, code)` | `UPDATE ... SET access_count = access_count + 1 WHERE short_code = $1 RETURNING *` | a record, or `null` |
   | `getStats(pool, code)` | `SELECT * ... WHERE short_code = $1` (doesn't count) | a stats record, or `null` |
   | `updateUrl(pool, code, url)` | `UPDATE ... SET url = $2, updated_at = now() WHERE short_code = $1 RETURNING *` | a record, or `null` |
   | `deleteShortUrl(pool, code)` | `DELETE ... WHERE short_code = $1` | `boolean` (true if a row was deleted, from `rowCount`) |

   Note `updated_at = now()`: nothing changes it automatically, and the spec requires it to move on every update while `created_at` stays.

5. **See the lost update happen.** Create `scripts/counter-race.js`:
   1. Insert one short URL directly (or with `createShortUrl`) and note its code.
   2. Write a deliberately wrong `naiveIncrement(pool, code)` that `SELECT`s `access_count`, adds 1 in JavaScript, and `UPDATE`s with the new value.
   3. Run 200 calls of it concurrently with `Promise.all`, then read the count. It will be well below 200.
   4. Reset the count to 0, run 200 concurrent `findAndCountAccess` calls, and read the count again: exactly 200.
   5. Print both numbers, delete the test row, and end the pool.

   Run it with `node scripts/counter-race.js`. Write the two numbers in `DECISIONS.md`.

6. **Commit.**

## Checkpoint

- [ ] Every SQL query in the project lives in src/db/short-urls.js and uses $ parameters
- [ ] counter-race shows the naive version losing updates and the atomic version reaching exactly 200
- [ ] updateUrl changes updated_at but not created_at
- [ ] I can explain why createShortUrl retries on 23505 instead of checking first

## Common mistakes

- Building SQL with template strings (`` `... WHERE short_code = '${code}'` ``): SQL injection.
- Catching *every* insert error and retrying. Only `23505` means "code taken"; anything else must be thrown.
- Forgetting `updated_at = now()` in the update.

## 🛠 Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `accessCount` is a string in responses | Convert with `Number(...)` in `toStats`. |
| The naive counter in `counter-race` reaches 200 anyway | Not enough real concurrency: increase the number of calls, or make sure all calls start before any finishes (build the array of promises first, then `Promise.all`). |
| `rows[0]` is `undefined` after an update | No row has that code. Return `null` and let the route answer `404`. |

## 🗣 Explain it back

1. Walk through the lost-update timeline, and explain why the single `UPDATE` fixes it.
2. Why is "check, then insert" a race condition?
3. Why does the repository convert `snake_case` rows into `camelCase` records?

---

# Phase 5 – The REST API

## Goal

Expose the five endpoints exactly as the specification describes: right paths, right status codes, right response shapes, and a consistent error format.

## Concepts

### 🔁 Refresher: Express

An `app` handles requests; **middleware** runs in order; route handlers send responses. `express.json()` parses JSON bodies into `req.body`. Route parameters come from the path: for `/shorten/:shortCode`, `req.params.shortCode`. `res.status(201).json(record)` sends JSON with a status; `res.status(204).end()` sends nothing. Express 5 (which you installed) forwards errors from `async` handlers to your error middleware automatically.

### Errors, consistently

Every error response has the same shape, `{ "errors": ["message", ...] }`, so the frontend can always display `errors` without guessing. Three sources:

- **Validation** (your code): `400` with the messages from `validateUrlInput`.
- **Not found** (your code): `404` with `["Short URL not found"]`.
- **Malformed JSON** (Express): if a client sends broken JSON, `express.json()` raises an error with `type === 'entity.parse.failed'` and status 400. Your error middleware turns it into a `400` in your format.
- **Anything else**: log it, respond `500` with `["Internal server error"]`. Never send stack traces to clients.

### Creating the app as a function

`createApp(pool)` builds and returns the Express app, and `src/index.js` starts it. Tests (Phase 6) can then create the app with a pool connected to the **test** database and send requests to it without starting a real server. Passing dependencies in like this, instead of importing them, is called **dependency injection**.

## Implementation plan

1. **Create `src/routes/short-urls.js`** exporting a function that takes the pool and returns an Express `Router`:
   ```js
   import { Router } from 'express';
   import { isValidShortCodeFormat } from '../domain/short-code.js';
   import { validateUrlInput } from '../domain/validate-url.js';
   import * as repo from '../db/short-urls.js';

   const NOT_FOUND = { errors: ['Short URL not found'] };

   export function shortUrlRoutes(pool) {
     const router = Router();

     router.post('/shorten', async (req, res) => {
       const check = validateUrlInput(req.body);
       if (!check.ok) {
         res.status(400).json({ errors: check.errors });
         return;
       }
       const record = await repo.createShortUrl(pool, check.url);
       res.status(201).json(record);
     });

     router.get('/shorten/:shortCode', async (req, res) => {
       const { shortCode } = req.params;
       if (!isValidShortCodeFormat(shortCode)) {
         res.status(404).json(NOT_FOUND);
         return;
       }
       const record = await repo.findAndCountAccess(pool, shortCode);
       if (!record) {
         res.status(404).json(NOT_FOUND);
         return;
       }
       res.json(record);
     });

     // PUT /shorten/:shortCode, DELETE /shorten/:shortCode, GET /shorten/:shortCode/stats: your turn

     return router;
   }
   ```
   Notice the pattern for early exits: send the response, then `return;`. Without the `return`, the handler would carry on and try to respond twice. (Writing `return res.status(400).json(...)` on one line also works in JavaScript.)

   Write the remaining three the same way:
   - **`PUT`:** format check (`404`), validate the body (`400`), `updateUrl` (`404` if `null`), respond `200` with the record.
   - **`DELETE`:** format check, `deleteShortUrl`, `404` if nothing was deleted, otherwise `204` with no body.
   - **`GET .../stats`:** format check, `getStats`, `404` if `null`, otherwise `200`.

   Should `PUT` check the format before or after validating the body? Decide, and keep it consistent.

2. **Create `src/app.js`:**
   ```js
   import express from 'express';
   import { shortUrlRoutes } from './routes/short-urls.js';

   export function createApp(pool) {
     const app = express();
     app.use(express.json({ limit: '10kb' }));
     app.use(shortUrlRoutes(pool));

     // Error middleware has four parameters; that's how Express recognizes it.
     app.use((err, req, res, next) => {
       // your logic: malformed JSON → 400; everything else → log and 500
     });
     return app;
   }
   ```
   `limit: '10kb'` rejects oversized bodies (a URL never needs more). Fill in the error handler: if `err.type === 'entity.parse.failed'` (or `'entity.too.large'`), respond with `err.status` and a readable message in the `errors` format; otherwise `console.error(err)` and respond `500`.

3. **Create `src/index.js`:**
   ```js
   import { createApp } from './app.js';
   import { config } from './config.js';
   import { migrate } from './db/migrate.js';
   import { createPool } from './db/pool.js';

   const pool = createPool(config.databaseUrl);
   await migrate(pool);                       // the schema is always current before serving
   const app = createApp(pool);
   app.listen(config.port, () => console.log(`Snip API on http://localhost:${config.port}`));
   ```
   Running migrations at startup means a fresh database (like Neon in Phase 9) is set up automatically.

4. **Try every endpoint from PowerShell.** Start the server with `npm run dev`, then in a second window:
   ```powershell
   $created = Invoke-RestMethod -Method Post -Uri http://localhost:3000/shorten `
     -ContentType 'application/json' -Body '{"url":"https://www.example.com/some/long/url"}'
   $created
   $code = $created.shortCode

   Invoke-RestMethod "http://localhost:3000/shorten/$code"
   Invoke-RestMethod "http://localhost:3000/shorten/$code/stats"

   Invoke-RestMethod -Method Put -Uri "http://localhost:3000/shorten/$code" `
     -ContentType 'application/json' -Body '{"url":"https://example.org/changed"}'

   Invoke-WebRequest -Method Delete -Uri "http://localhost:3000/shorten/$code"
   ```
   `Invoke-RestMethod` parses JSON responses into objects; `Invoke-WebRequest` shows the status code (use it to see the `204`). A backtick at the end of a line continues the command. For error cases, PowerShell reports non-2xx responses as errors; the response body appears in the message. Check: invalid URL → `400`; unknown code → `404`; broken JSON (`-Body '{"url":'`) → `400`; deleting twice → `404` the second time; stats after two retrieves → `accessCount: 2`.

5. **Commit.**

## Checkpoint

- [ ] All five endpoints return the spec's status codes and shapes
- [ ] Every error response has the { "errors": [...] } shape, including malformed JSON
- [ ] Retrieving increments accessCount; viewing stats doesn't
- [ ] PUT changes updatedAt but not createdAt
- [ ] No stack trace is ever sent to a client

## Common mistakes

- Returning `200` for a create (the spec says `201`) or a body with `204`.
- Forgetting `return` after sending a `400`, so the handler carries on and tries to respond twice.
- Letting Express's default error page answer malformed JSON with HTML.

## 🛠 Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `req.body` is `undefined` | `express.json()` missing, or the request lacks `application/json`. |
| `Cannot set headers after they are sent` | A missing `return` after an early response. |
| `/shorten/abc1234/stats` returns the plain record | Check the route paths; the stats route must be registered with the `/stats` suffix. |
| PowerShell shows a red error for an expected `404` | That's how `Invoke-RestMethod` reports non-2xx responses; read the body in the message. |

## 🗣 Explain it back

1. Why does `createApp` take the pool as a parameter?
2. Why answer `404` for a badly formatted code without querying the database?
3. Why does the server run migrations before listening?

---

# Phase 6 – Integration tests

## Goal

Automatically check every endpoint against a **real** database: status codes, response shapes, counting and edge cases. After this phase, one command tells you whether a change broke the API.

## Concepts

### Unit vs integration tests

Unit tests (Phase 3) check pure functions alone. **Integration tests** check several parts together: here, an HTTP request going through Express, your routes, the repository and a real Postgres. They're slower (a few milliseconds per request instead of microseconds) but catch problems unit tests can't: a wrong SQL column, a missing `return`, a status code typo.

### Supertest

**Supertest** sends HTTP requests straight to an Express app object, without starting a server or choosing a port:

```js
const res = await request(app).post('/shorten').send({ url: 'https://example.com' });
expect(res.status).toBe(201);
expect(res.body.shortCode).toMatch(/^[0-9A-Za-z]{7}$/);
```

This is where `createApp(pool)` pays off: tests build the app with a pool connected to `snip_test`.

### Keeping tests independent

All tests share one test database, so one test's rows could break another's expectations. Two rules:

- **Reset before each test:** `TRUNCATE short_urls RESTART IDENTITY` empties the table and restarts ids at 1.
- **Run test files one at a time**, so two files never truncate each other's data mid-test (Vitest's `fileParallelism: false`).

Vitest's hooks run setup code: `beforeAll` (once per file: create the pool, run migrations), `beforeEach` (before every test: truncate), `afterAll` (close the pool, or the test process won't exit).

### Mocks

A **mock** replaces a real dependency with a fake one you control. Most of these tests deliberately use the real database. One case needs a mock: proving that `createShortUrl` retries on a collision. Real collisions are far too rare to wait for, so the test replaces `generateShortCode` with a fake that returns the same code twice, then a new one. Vitest's `vi.mock` replaces a whole module for one test file.

## Implementation plan

1. **Install Supertest.**
   ```powershell
   npm install -D supertest
   ```

2. **Create `vitest.config.js`** in the project root:
   ```js
   import { defineConfig } from 'vitest/config';

   export default defineConfig({
     test: {
       fileParallelism: false,   // integration tests share one database
       testTimeout: 10_000,
     },
   });
   ```

3. **Create `test/helpers.js`** with shared setup:
   ```js
   import 'dotenv/config';
   import { afterAll, beforeAll, beforeEach } from 'vitest';
   import { createApp } from '../src/app.js';
   import { migrate } from '../src/db/migrate.js';
   import { createPool } from '../src/db/pool.js';

   export function useTestApp() {
     const url = process.env.TEST_DATABASE_URL;
     if (!url) throw new Error('TEST_DATABASE_URL is not set');
     const pool = createPool(url);
     const app = createApp(pool);

     beforeAll(async () => { await migrate(pool); });
     beforeEach(async () => { await pool.query('TRUNCATE short_urls RESTART IDENTITY'); });
     afterAll(async () => { await pool.end(); });

     return { app, pool };
   }
   ```
   A test file calls `const { app, pool } = useTestApp();` at the top.

4. **Create `test/api.test.js`** and write tests for each endpoint. The cases:

   **`POST /shorten`**
   - Valid URL → `201`, a body with exactly `id`, `url`, `shortCode`, `createdAt`, `updatedAt`; `id` is a string; `createdAt` is an ISO date string (`!Number.isNaN(Date.parse(body.createdAt))`).
   - Two creates give two different codes.
   - Missing `url`, non-string `url`, `javascript:` URL → `400` with an `errors` array.
   - Malformed JSON (`request(app).post('/shorten').set('Content-Type', 'application/json').send('{"url":')`) → `400` in your error format.

   **`GET /shorten/:shortCode`**
   - Existing code → `200` with the record and **no** `accessCount` field.
   - Unknown code and badly formatted code → `404`.

   **`PUT /shorten/:shortCode`**
   - Changes `url`; `createdAt` stays the same; `updatedAt` changes. To make the timestamp check reliable (two requests can land in the same millisecond), first move the row's timestamps an hour into the past with SQL in the test: `UPDATE short_urls SET created_at = now() - interval '1 hour', updated_at = now() - interval '1 hour'`.
   - Invalid URL → `400`; unknown code → `404`.

   **`DELETE /shorten/:shortCode`**
   - Existing → `204` with an empty body; a following `GET` → `404`; deleting again → `404`.

   **`GET /shorten/:shortCode/stats`**
   - New link → `accessCount: 0`; after three `GET`s → `3`; viewing stats twice doesn't change it.
   - **Concurrency:** 50 `GET`s at once (`Promise.all`) → `accessCount: 50`. This is the lost-update fix, proven through the API.

5. **Create `test/collision.test.js`** to prove the retry logic:
   ```js
   import { describe, it, expect, vi } from 'vitest';

   const codes = ['Dupe123', 'Dupe123', 'Fresh45'];
   vi.mock('../src/domain/short-code.js', async (importOriginal) => {
     const original = await importOriginal();
     return { ...original, generateShortCode: () => codes.shift() ?? 'Spare99' };
   });
   ```
   `vi.mock` calls are moved to the top of the file automatically, before the imports, so every module importing `short-code.js` gets the fake. Then, using `useTestApp()`: create one link (gets `Dupe123`), create a second (the fake returns `Dupe123` again, the insert is rejected, the retry gets `Fresh45`) and assert the second response is `201` with `shortCode: 'Fresh45'`.

6. **Run everything:** `npm run test:run`. Then break things on purpose and watch the right tests fail: change the create status to `200`; remove `updated_at = now()`; replace `findAndCountAccess` with the naive read-then-write version from Phase 4. Put each back.

7. **Commit.**

## Checkpoint

- [ ] npm run test:run runs unit and integration tests and passes
- [ ] Every endpoint's success and error cases are covered
- [ ] The 50-concurrent-GETs test gives accessCount 50
- [ ] The collision test proves a retry happens
- [ ] Each deliberate break in step 6 makes at least one test fail

## Common mistakes

- Forgetting `afterAll(() => pool.end())`: the test process hangs at the end.
- Tests that depend on running in a particular order, or on rows left by another test.
- Running integration tests against the development database and wiping your data.

## 🛠 Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `TEST_DATABASE_URL is not set` | Add it to `.env`; `test/helpers.js` must import `dotenv/config`. |
| `database "snip_test" does not exist` | Create it (Phase 1, step 8). |
| Tests pass alone but fail together | Shared data: check the `beforeEach` truncate and `fileParallelism: false`. |
| The collision test uses real random codes | The path in `vi.mock` must match the path the repository imports, relative to the test file. |
| Vitest hangs after the tests finish | A pool wasn't closed. |

## 🗣 Explain it back

1. What can an integration test catch that a unit test can't?
2. Why does each test start with `TRUNCATE`?
3. Why is mocking right for the collision test but wrong for the rest?

---

# Phase 7 – Custom aliases

## Goal

Let people choose their own name for a link, such as `https://your-app/summer-sale`, instead of a random code, while keeping random codes as the default when they don't. Before submitting, the person can check whether the name is free; when the link is saved, the database makes the final decision. This feature isn't in the roadmap.sh specification, so this phase is also practice at the real-world job of **adding a feature to a working, tested system** without breaking it.

## Concepts

### What an alias is, and the rules

An **alias** is a short code the person chose. It lives in the same `short_code` column as random codes, so every other part of the system (retrieving, counting, stats, updating, deleting, the redirect page) works for aliases without changes. A link with an alias *is* just a link whose code wasn't random.

The rules for an alias:

| Rule | Why |
|---|---|
| 3–30 characters | Short enough to type, long enough to be meaningful |
| Only `a–z`, `0–9` and `-` | Safe in any URL with no escaping, and easy to read aloud |
| Converted to lowercase before checking or saving | `Summer-Sale` and `summer-sale` should be the same name, not two different links that people mix up |
| Can't start or end with `-` | `-sale-` looks like a typo |
| Not a reserved word (`stats`, `aliases`, `api`, ...) | Those paths belong to the app itself |

Random codes stay mixed-case (`aZ3kP9q`), since they're generated, not typed. Aliases are always lowercase, so a person who types their alias in capitals on the create form gets the lowercase version, and the result screen shows them exactly what was saved.

### One namespace, one rule

Because aliases and random codes share the `short_code` column, the existing `UNIQUE` constraint covers both: an alias can't take a code that's already in use, random or chosen, and a new random code can never take an existing alias (the insert would be rejected and retried, as in Phase 4).

### Checking isn't reserving

The live availability check ("is `summer-sale` free?") is a convenience, not a guarantee. Between the check and the submit, someone else may take the name:

```text
You:      check "summer-sale" → available
Someone:  create "summer-sale" → 201
You:      create "summer-sale" → ?
```

This gap between checking something and acting on it has a name: **time-of-check to time-of-use (TOCTOU)**. As with random codes, the only reliable check is the insert itself. If it's rejected with `23505`, the API answers **`409 Conflict`** ("your request conflicts with the current state: that name is taken"). Unlike random codes, there's **no retry**: the person asked for that exact name, so the right response is to tell them and let them choose another.

### Why aliases can't be changed later

`PUT /shorten/:shortCode` changes where a link points (`url`), as the specification says. Changing the code itself would silently break every place the old link was shared: printed posters, messages, QR codes. So an alias is fixed at creation, and a `PUT` body containing an `alias` field is answered with `400`.

### The availability endpoint

`GET /aliases/:alias` answers `{ "alias": "summer-sale", "available": true }`. It lives under `/aliases` rather than `/shorten` deliberately: a path like `/shorten/availability/stats` could be confused with `/shorten/:shortCode/stats` depending on route order, while `/aliases/...` can't clash with anything. Invalid names (wrong characters, reserved, too short) get `400` with the reasons, because there's nothing to look up.

Anyone can use this endpoint to discover whether a name exists. That's no more than opening `https://your-app/that-name` would reveal, but it's quicker to automate, so Phase 9 adds a rate limit to it.

### Recognizing a possible code in a route

Phase 5's routes answer `404` straight away for codes that can't exist, using `isValidShortCodeFormat`, which only accepts 7-character random codes. That would now wrongly reject every alias. It's replaced by `isPossibleShortCode`, which accepts either shape.

## Implementation plan

1. **Widen the column with a new migration.** Aliases can be up to 30 characters, but `short_code` is `VARCHAR(16)`. Don't edit `001`, which has already been applied to your databases; add `migrations/002_longer_short_codes.sql`:
   ```sql
   ALTER TABLE short_urls ALTER COLUMN short_code TYPE VARCHAR(32);
   ```
   Run `npm run migrate` (it applies only `002`), then check with `\d short_urls` in `psql`. The test database gets it automatically the next time the tests run `migrate`. This is migrations doing their job: one new file, and every database catches up.

2. **Create `src/domain/alias.js`:**
   ```js
   import { isReserved } from './reserved.js';

   export const ALIAS_MIN = 3;
   export const ALIAS_MAX = 30;
   export const ALIAS_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

   // Returns { ok: true, alias } or { ok: false, errors: [...] }
   export function validateAlias(input) {
     // your logic
   }
   ```
   `ALIAS_PATTERN` reads: starts with a letter or digit, then any mix of letters, digits and hyphens, and ends with a letter or digit (the `(?: ... )?` part is optional, so a single character also matches the pattern; the length rule handles minimums). Your `validateAlias` must:
   1. Require a string (`'alias must be a string'`).
   2. Trim spaces and convert to lowercase.
   3. Check the length (`'alias must be 3–30 characters'`).
   4. Check the pattern (`'alias can only contain letters, numbers and hyphens, and can't start or end with a hyphen'`).
   5. Check it isn't reserved (`'that name is reserved'`).
   6. Return `{ ok: true, alias }` with the cleaned value.

3. **Replace the route format check.** In `src/domain/short-code.js`, add:
   ```js
   import { ALIAS_MAX, ALIAS_MIN, ALIAS_PATTERN } from './alias.js';

   /** True if value could be a stored code: a random code or a valid alias. */
   export function isPossibleShortCode(value) {
     if (/^[0-9A-Za-z]{7}$/.test(value)) return true;
     return value.length >= ALIAS_MIN && value.length <= ALIAS_MAX && ALIAS_PATTERN.test(value);
   }
   ```
   In `src/routes/short-urls.js`, replace every `isValidShortCodeFormat(...)` with `isPossibleShortCode(...)`. Keep `isValidShortCodeFormat` for its existing tests, or delete it along with them.

4. **Validate the create body as a whole.** Create `src/domain/validate-create.js` with `validateCreateInput(body)`, returning `{ ok: true, url, alias }` (with `alias` left out when none was given) or `{ ok: false, errors }`. It runs `validateUrlInput` and, only if the body has an `alias` field that isn't `undefined`, `null` or an empty string, `validateAlias`. Collect the errors from both, so a person who got both fields wrong sees both messages at once. An empty alias field means "give me a random code", which is what the form sends when the field is left blank.

   In the `PUT` route, reject a body that contains an `alias` field with `400` and `['alias can't be changed after a link is created']`.

5. **Update the repository** in `src/db/short-urls.js`:
   ```js
   export class AliasTakenError extends Error {
     constructor(alias) {
       super(`Alias "${alias}" is already taken`);
       this.alias = alias;
     }
   }
   ```
   - Change `createShortUrl(pool, url)` to `createShortUrl(pool, url, alias)`, where `alias` is optional. With an alias: one `INSERT` using the alias as `short_code`; if it fails with `23505`, throw `AliasTakenError`; any other error, rethrow. Without an alias: the existing random-code loop, unchanged.
   - Add `isShortCodeTaken(pool, code)`, which resolves to `true` or `false`:
     ```sql
     SELECT EXISTS (SELECT 1 FROM short_urls WHERE short_code = $1) AS taken
     ```
     `EXISTS` stops at the first match and returns one boolean, cheaper than fetching a row. The unique index makes it a fast lookup.

6. **Update the routes.**
   - **`POST /shorten`:** use `validateCreateInput`; call `createShortUrl(pool, url, alias)`; catch `AliasTakenError` and respond `409` with `['That name is already taken']`; let other errors go to the error handler.
   - **`GET /aliases/:alias`:** run `validateAlias(req.params.alias)`; if invalid, `400` with the errors; otherwise respond `200` with `{ alias, available: !(await repo.isShortCodeTaken(pool, alias)) }`.

   Nothing else changes: `GET`, stats, `PUT` and `DELETE` already work with aliases.

7. **Add unit tests** in `test/alias.test.js`, table-driven:
   - **Accepted** (with the cleaned result): `summer-sale`, `abc`, `a1b2c3`, a 30-character name, `  Summer-Sale  ` → `summer-sale`.
   - **Rejected** (with the right message): `ab` (too short), 31 characters, `-sale`, `sale-`, `summer sale`, `summer_sale`, `héllo`, `stats`, `STATS`, `42` (not a string), `null`.
   - **`isPossibleShortCode`:** true for `aZ3kP9q` and `summer-sale`; false for `ab`, `-x-`, `a b c`, and a 40-character string.

8. **Add integration tests** in `test/api.test.js`:
   - Create with `{ url, alias: 'my-link' }` → `201`, `shortCode: 'my-link'`; then `GET /shorten/my-link` → `200` and the right `url`, and stats count it.
   - `alias: 'My-Link'` → saved and returned as `my-link`.
   - The same alias twice → the second gets `409`.
   - An alias identical to an existing random code (insert a row directly with a 7-character lowercase code first, so it's a valid alias) → `409`.
   - Reserved, too short and invalid-character aliases → `400`, with no row created.
   - Both a bad URL and a bad alias → `400` with both messages.
   - `alias: ''` → `201` with a random 7-character code.
   - `PUT` with an `alias` field → `400`.
   - `GET /aliases/free-name` → `available: true`; after creating it → `available: false`; `GET /aliases/x` → `400`.
   - **The race, proven:** ten concurrent creates with the same alias (`Promise.all`) → exactly one `201` and nine `409`s, and exactly one row in the table. This is the TOCTOU concept made concrete: the database, not your code, picks the winner.

9. **Try it from PowerShell:**
   ```powershell
   Invoke-RestMethod http://localhost:3000/aliases/summer-sale
   Invoke-RestMethod -Method Post -Uri http://localhost:3000/shorten -ContentType 'application/json' `
     -Body '{"url":"https://example.com/sale","alias":"summer-sale"}'
   Invoke-RestMethod http://localhost:3000/aliases/summer-sale
   Invoke-RestMethod http://localhost:3000/shorten/summer-sale
   ```
   The availability answer should flip from `True` to `False`, and the last command should return the record.

10. **Update `DECISIONS.md`** with the alias rules, the shared namespace, `409` without retry, and why aliases can't be changed. Then commit.

## Checkpoint

- [ ] Migration 002 applied with npm run migrate; 001 was not edited
- [ ] A link can be created with a custom name, opened, counted, updated, deleted, like any other
- [ ] Leaving the name out (or empty) still gives a random code
- [ ] Taken names get 409; invalid or reserved names get 400 with clear messages
- [ ] GET /aliases/:alias reports availability correctly
- [ ] Ten concurrent creates of one alias give exactly one 201 and nine 409s
- [ ] PUT can't change a code
- [ ] All earlier tests still pass

## Common mistakes

- Checking availability with a `SELECT` before inserting and trusting the answer: two requests can both see "free".
- Retrying with a different code when an alias is taken: the person asked for that name.
- Forgetting to update the route format check, so every alias gets `404`.
- Editing migration `001` instead of adding `002`.

## 🛠 Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Every alias returns `404` | The routes still use `isValidShortCodeFormat`. Switch to `isPossibleShortCode`. |
| `value too long for type character varying(16)` | Migration `002` hasn't run on this database. Run `npm run migrate` (tests run it themselves). |
| A taken alias gives `500` instead of `409` | `AliasTakenError` isn't thrown for `23505`, or the route doesn't catch it before the error handler. |
| The race test sometimes gives two `201`s | The code checks availability and then inserts, instead of relying on the insert. |
| `Summer-Sale` and `summer-sale` create two links | The alias isn't lowercased before saving. |

## 🗣 Explain it back

1. Why is the availability check only a convenience?
2. Why does a taken alias get `409` with no retry, when a taken random code is retried silently?
3. Why can't a `PUT` change the code?
4. Why does the availability endpoint live under `/aliases` instead of `/shorten`?

---

# Phase 8 – The React frontend

## Goal

Build the optional frontend from the specification: a page to create short links, a page to view statistics and edit or delete a link, and the short links themselves, which look up the original URL through the API and redirect the visitor.

## Concepts

### 🔁 Refresher: React and React Router

- `useState` holds data that re-renders the component when changed. `useEffect` runs code after render for things outside React (fetching data); the function it returns is the cleanup.
- **React Router** maps addresses to components. With `createBrowserRouter`, you list routes (`/`, `/stats/:code`, `/:code`, `*`); `useParams()` reads `:code`; `useNavigate()` moves to another page in code; `<Link to="...">` makes in-app links without reloading the page.
- A controlled form keeps the input's value in state and updates it in `onChange`.

### The client-side redirect

The page at `/:code`:

1. Reads `code` from the URL.
2. Calls `GET /shorten/:code`, which also counts the access.
3. On success, sends the browser on with `window.location.replace(record.url)`. `replace` (instead of setting `location.href`) means the short-link page isn't kept in history, so the Back button doesn't bounce the visitor straight back into the redirect.
4. On `404`, shows a friendly "link not found" page.

As a second line of defense against the XSS risk from Phase 3, check the URL's protocol is `http:` or `https:` in the browser too before redirecting.

### Strict Mode runs effects twice in development

In development, React's Strict Mode deliberately mounts components twice to expose effects without proper cleanup. On the redirect page, that would call `GET /shorten/:code` twice and **count every visit twice**. A `useRef` guard makes the effect run its request only once:

```jsx
const started = useRef(false);
useEffect(() => {
  if (started.current) return;
  started.current = true;
  // fetch and redirect
}, []);
```

This only happens in development; production builds don't double-mount. It's still worth fixing, so your local testing shows real numbers.

### One API module

All `fetch` calls live in `web/src/api.js`, each a typed function (`createShortUrl(url)`, `getStats(code)`, …). Components never build URLs or parse errors themselves. When the API answers with an error, the module throws an `ApiError` carrying the status and the `errors` array, so every page can show the server's messages the same way.

### Checking a custom name as the person types

The create form has an optional **Custom name** field, shown with the site address in front of it (`your-app/` `[ summer-sale ]`), so people see exactly what their link will be. As they type, the form shows whether the name is free. Three ideas make this work well:

- **Validate locally first.** If the text breaks the alias rules (too short, a space, a capital that will be lowercased), say so immediately, without asking the server. Show the lowercased version they'll get.
- **Debounce.** Sending a request on every keystroke would fire ten requests while someone types `summer-sale`. **Debouncing** waits until typing pauses (about 400 ms) and only then sends one request. In React: a `useEffect` that depends on the field's value starts a `setTimeout`, and its cleanup clears the timeout, so each keystroke cancels the previous timer.
- **Ignore stale answers.** If the person types `summer`, pauses, then types `summer-sale`, the answer for `summer` might arrive *after* the one for `summer-sale` and show the wrong result. An **`AbortController`** cancels the earlier request: create one per check, pass its `signal` to `fetch`, and call `abort()` in the effect's cleanup. An aborted `fetch` rejects with an error named `AbortError`; ignore that one.

The indicator is a hint, not a promise (Phase 7's "checking isn't reserving"). If the name is taken by the time the form is submitted, the API answers `409`, and the form shows that message next to the field.

### The Vite proxy

In development, the React app runs on Vite's server (port 5173) and the API on port 3000. Vite's **proxy** forwards any request starting with `/shorten` or `/aliases` to port 3000, so the app can call relative paths (`/shorten/abc1234`) and the browser sees one origin: no CORS setup needed. In production (Phase 9), Express serves both, so the same relative paths keep working.

## Implementation plan

1. **Create the app.**
   ```powershell
   npm create vite@latest web -- --template react
   cd web
   npm install
   npm install react-router-dom
   cd ..
   ```

2. **Add the proxy** in `web/vite.config.js`:
   ```js
   export default defineConfig({
     plugins: [react()],
     server: {
       proxy: {
         '/shorten': 'http://localhost:3000',
         '/aliases': 'http://localhost:3000',
       },
     },
   });
   ```
   From now on, run the API (`npm run dev`) and the frontend (`npm --prefix web run dev`) in two terminals and open the address Vite prints.

3. **Create `web/src/api.js`.** The shared request helper:
   ```js
   // Records from the API: { id, url, shortCode, createdAt, updatedAt } (+ accessCount for stats)

   export class ApiError extends Error {
     constructor(status, errors) {
       super(errors.join(', '));
       this.status = status;
       this.errors = errors;
     }
   }

   async function request(path, init = {}) {
     const res = await fetch(path, {
       ...init,
       headers: { 'Content-Type': 'application/json', ...init.headers },
     });
     if (res.status === 204) return undefined;
     const body = await res.json().catch(() => ({}));
     if (!res.ok) {
       const errors = Array.isArray(body.errors) ? body.errors : [`Request failed (${res.status})`];
       throw new ApiError(res.status, errors);
     }
     return body;
   }
   ```
   Then write six small functions with it: `createShortUrl(url, alias)` (`alias` is optional; send it only if one was entered), `resolveShortCode(code)` (the counting `GET`), `getStats(code)`, `updateShortUrl(code, url)`, `deleteShortUrl(code)`, and `checkAlias(alias, signal)`, which calls `GET /aliases/:alias` and returns `{ alias, available }`. `request` already accepts `signal` through its `init` argument. Use `encodeURIComponent(...)` when putting a code or alias in a path.

4. **Set up the routes** in `web/src/main.jsx`:
   ```jsx
   import { StrictMode } from 'react';
   import { createRoot } from 'react-dom/client';
   import { createBrowserRouter, RouterProvider } from 'react-router-dom';
   import HomePage from './pages/HomePage';
   import StatsPage from './pages/StatsPage';
   import RedirectPage from './pages/RedirectPage';
   import NotFoundPage from './pages/NotFoundPage';
   import './index.css';

   const router = createBrowserRouter([
     { path: '/', element: <HomePage /> },
     { path: '/stats/:code', element: <StatsPage /> },
     { path: '/:code', element: <RedirectPage /> },
     { path: '*', element: <NotFoundPage /> },
   ]);

   createRoot(document.getElementById('root')).render(
     <StrictMode><RouterProvider router={router} /></StrictMode>,
   );
   ```
   Delete Vite's demo `App.jsx` and its CSS if you don't use them.

5. **Create `web/src/pages/HomePage.jsx`:**
   - A form with a labelled URL input, an optional **Custom name** input showing `` `${location.host}/` `` in front of it, and a "Shorten" button. While the request runs, disable the button and show "Shortening…".
   - **The live name check**, following the concepts above. Keep a `nameStatus` state with the values `'empty' | 'invalid' | 'checking' | 'available' | 'taken'`, plus a message. On each change of the field: if empty, status `empty`; if it breaks the alias rules, status `invalid` with the reason (write a small `checkAliasFormat` function in the frontend mirroring the server's rules; the server still validates, this is only for speed); otherwise status `checking`, then after a 400 ms pause call `checkAlias` with an `AbortController` and set `available` or `taken`. Show the status next to the field in words, not only colour ("✓ available", "✗ already taken"), and disable "Shorten" while the status is `invalid` or `taken`.
   - On a `409` from the create request, set the status to `taken` and show the server's message next to the field.
   - On success, show a result card: the short link (`` `${location.origin}/${record.shortCode}` ``), a **Copy** button (`navigator.clipboard.writeText(...)`, then briefly show "Copied!"), and a `<Link>` to `/stats/<code>`.
   - On an `ApiError`, show its `errors` list under the input.
   - Optional: keep the last 10 links the visitor created in `localStorage` and list them below the form (there's no "list all" endpoint, and that's deliberate). Wrap `localStorage` access in `try/catch`, since it can be unavailable (some privacy modes).

6. **Create `web/src/pages/StatsPage.jsx`:**
   - Read `code` with `useParams`, load `getStats(code)` in an effect, and show loading, error and loaded states.
   - Show the original URL, the short link, `accessCount`, and the created and updated times formatted with `new Date(...).toLocaleString()`.
   - An **Edit** form that sends `updateShortUrl` and refreshes the displayed record (showing `400` messages if the new URL is invalid).
   - A **Delete** button that asks for confirmation (an "Are you sure?" second click is friendlier than `window.confirm`), calls `deleteShortUrl`, then `navigate('/')`.
   - A `404` shows "This link doesn't exist (or was deleted)" with a link home.

7. **Create `web/src/pages/RedirectPage.jsx`** following the concepts above: the `useRef` guard, `resolveShortCode(code)`, the client-side protocol check, `window.location.replace(record.url)`. While waiting, show a short "Redirecting…" message; on `404`, render the not-found message; on any other error, say something went wrong with a link home.

8. **Create `web/src/pages/NotFoundPage.jsx`:** a simple message and a link home.

9. **Style it** in `web/src/index.css`. Keep it restrained: one column, a clear heading, readable sizes. Give buttons visible feedback the moment they're pressed (an `:active` style) and visible keyboard focus rings (`:focus-visible`). Keep transitions short and respect `prefers-reduced-motion`. Put status messages (copied, errors, redirecting) in an element with `aria-live="polite"`, so screen readers announce them.

10. **Test it end to end by hand:** create a link, copy it, open it in a new tab (you land on the original site), open its stats page (count is 1, not 2: the Strict Mode guard works), edit it, open it again (you land on the new URL), delete it, open it again (not-found page).

11. **Commit.**

## Checkpoint

- [ ] Creating a link shows a copyable short link and a stats link
- [ ] Opening a short link redirects to the original URL, and the count goes up by exactly 1
- [ ] The Back button after a redirect doesn't bounce back into the redirect
- [ ] The stats page shows accurate numbers, and editing and deleting work
- [ ] Unknown codes show a friendly not-found page
- [ ] Typing a custom name shows invalid / checking / available / taken, with one request per pause in typing (check the Network tab)
- [ ] Creating with a free custom name gives a link ending in that name; leaving it blank gives a random code
- [ ] A name taken between checking and submitting shows the 409 message next to the field
- [ ] Server validation messages appear in the form

## Common mistakes

- Building API URLs as `http://localhost:3000/...` in components: breaks in production. Use relative paths through `api.js`.
- Redirecting with `location.href = ...` (Back-button loop) instead of `location.replace(...)`.
- Not guarding the redirect effect, so every visit is counted twice during development.

## 🛠 Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Fetches return Vite's HTML page or `404` | The proxy isn't configured, or the request path doesn't start with `/shorten`. Restart Vite after changing its config. |
| CORS errors | A component calls `http://localhost:3000` directly. Use relative paths. |
| Every visit counts twice in development | Strict Mode's double mount; add the `useRef` guard. |
| The name check sends a request on every keystroke | The timeout isn't cleared in the effect's cleanup, or the effect doesn't depend on the field's value. |
| The availability indicator sometimes shows the result for an older name | Earlier requests aren't aborted. Abort in the effect's cleanup, and ignore `AbortError`. |
| `navigator.clipboard` is undefined | The clipboard API only works on `localhost` or HTTPS pages; it will work in both places you use it. |
| Refreshing `/stats/abc1234` in development gives a 404 | Make sure you open Vite's address (5173), not the API's (3000). In production, Phase 9 handles it. |

## 🗣 Explain it back

1. Why does the redirect use `location.replace` instead of `location.href`?
2. Why does Strict Mode make the count go up twice, and why only in development?
3. Why do all `fetch` calls live in one module?

---

# Phase 9 – Hosting

## Goal

Put Snip online: one Render web service serving both the API and the built React app, backed by a Neon Postgres database, with the protections a public link shortener needs.

## Concepts

### One service, one origin

In production, Express serves the API *and* the built frontend (`web/dist`). Every path that isn't the API gets the React app's `index.html`, so short links like `/aZ3kP9q` and pages like `/stats/aZ3kP9q` load the app, which then routes in the browser. The frontend's relative API paths keep working unchanged.

### Public link shorteners attract abuse

A public service that turns any URL into a short, innocent-looking link is useful to spammers and phishers. Authentication is out of scope for this project, so the protections are:

- **Rate limiting** link creation and changes per visitor.
- The **`http`/`https`-only** validation you already have.
- A setting, **`ALLOW_CREATE`**, that turns off link creation entirely, so you can stop new links instantly if the demo is ever misused, without taking existing links down.

### Free-tier behavior

- **Render's free web services sleep** after 15 minutes without traffic and take about a minute to wake. For a link shortener, that means the first click on a short link after a quiet period waits for the server to wake. That's acceptable for a portfolio demo; say so in the README.
- **Neon's free databases scale to zero** after 5 minutes of inactivity and wake automatically on the next query, adding a short delay.

Don't add a timer that pings the site to keep it awake; Render discourages it, and it would use up the free allowance.

### Behind a proxy

On Render, requests arrive through a proxy, so Express sees the proxy's IP address for every visitor unless told to trust it with `app.set('trust proxy', 1)`. Rate limiting by IP depends on this.

### Graceful shutdown

When Render stops your service (deploys, restarts, sleep), it sends `SIGTERM`. Stop accepting connections, close the database pool, and exit.

## Implementation plan

1. **Install the rate limiter.**
   ```powershell
   npm install express-rate-limit
   ```

2. **Add the new settings** to `src/config.js`:
   ```js
   allowCreate: process.env.ALLOW_CREATE !== 'false',   // creation is on unless explicitly turned off
   ```
   Add `ALLOW_CREATE=true` to `.env.example`. In the `POST /shorten` route, when `config.allowCreate` is false, respond `503 Service Unavailable` with `{ errors: ['Creating new links is temporarily disabled'] }`. (Pass the setting into `createApp` and on to the routes, so tests can control it.)

3. **Add rate limiting and `trust proxy`** in `createApp`, before the routes:
   ```js
   import { rateLimit } from 'express-rate-limit';

   app.set('trust proxy', 1);
   app.post('/shorten', rateLimit({ windowMs: 60_000, limit: 10 }));
   app.put('/shorten/:shortCode', rateLimit({ windowMs: 60_000, limit: 20 }));
   app.delete('/shorten/:shortCode', rateLimit({ windowMs: 60_000, limit: 20 }));
   app.get('/aliases/:alias', rateLimit({ windowMs: 60_000, limit: 60 }));
   ```
   The name-check limit is higher because the form calls it while people type (once per pause, thanks to debouncing). Registering a middleware with `app.post(path, limiter)` applies it only to that method and path; the request then continues to your real route. Check the package's README for the current option names. Make sure rate-limited responses use your `{ errors: [...] }` format (the package lets you set the response message or handler).

4. **Add `GET /health`**, which runs `SELECT 1` and returns `{ ok: true }` (or `503` if the database query fails). Render uses it to know the service started.

5. **Serve the built frontend** in `createApp`, after the API routes and before the error handler:
   ```js
   import { existsSync } from 'node:fs';
   import path from 'node:path';

   const webDir = path.resolve('web', 'dist');
   if (existsSync(webDir)) {
     app.use(express.static(webDir));
     app.use((req, res, next) => {
       const isApi = req.path.startsWith('/shorten') || req.path.startsWith('/aliases') || req.path === '/health';
       if (req.method === 'GET' && !isApi) {
         res.sendFile(path.join(webDir, 'index.html'));
       } else {
         next();
       }
     });
   }
   ```
   `existsSync` keeps tests and development working when the frontend hasn't been built.

6. **Handle `SIGTERM`** in `src/index.js`: keep the server returned by `app.listen(...)`, and on `SIGTERM` (and `SIGINT`, for Ctrl+C) call `server.close()`, `await pool.end()`, then `process.exit(0)`.

7. **Test the production setup locally.**
   ```powershell
   npm --prefix web run build
   npm start
   ```
   Open `http://localhost:3000`: the React app is now served by Express. Check that short links, the stats page and a page refresh all work. Then check that the 11th create within a minute gets `429`, and that `$env:ALLOW_CREATE="false"; npm start` makes creation answer `503` (clear it afterwards with `Remove-Item Env:ALLOW_CREATE`). Add tests for the `503` case to `test/api.test.js`.

8. **Create the Neon database.** Sign up at neon.com, create a project, and copy its connection string. (This project doesn't use replication, so Neon's default pooled string is fine.) There's nothing else to set up: the server runs migrations at startup.

9. **Create the Render web service.**
   - Push your code to GitHub, then create a **Web Service** on render.com from the repository, on the free instance type.
   - **Build command:** `npm ci && npm --prefix web ci && npm --prefix web run build`
   - **Start command:** `npm start`
   - **Environment variables:** `DATABASE_URL` (the Neon string) and `ALLOW_CREATE=true`. Don't set `NODE_ENV=production` for the build, or `npm ci` skips development dependencies such as Vite, which the frontend build needs.
   - **Health check path:** `/health`.
   - Render provides `PORT`; your config already reads it.

10. **Commit**, push, and let Render deploy. Watch the logs for the migration message and "Snip API on…".

## Checkpoint

- [ ] Locally, npm start serves the React app and the API together; refreshing any page works
- [ ] The 11th create in a minute gets 429; ALLOW_CREATE=false gives 503; both have tests
- [ ] The public URL works: create, open, stats, edit, delete
- [ ] A short link opened on your phone (on mobile data) redirects correctly
- [ ] The Neon database has the short_urls and schema_migrations tables, created automatically
- [ ] No secrets are in the repository

## Common mistakes

- Serving the frontend fallback *before* the API routes, so API requests get `index.html`.
- Forgetting `trust proxy`, so every visitor shares one rate limit.
- Hard-coding `localhost` anywhere in the frontend.

## 🛠 Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `vite: not found` during the Render build | Dev dependencies weren't installed (`NODE_ENV=production` set at build time). |
| Render says the service failed to start | Wrong start command, or the server isn't listening on `PORT`. Read the logs. |
| The app loads but API calls return HTML | The frontend fallback is registered before the API routes, or its `/shorten` check is wrong. |
| Connection errors mentioning SSL | Use the connection string exactly as Neon gives it (it includes `sslmode=require`). |
| The first request after a while is slow | The free service (or the free database) was asleep. Expected. |
| Everyone is rate-limited together | `trust proxy` isn't set. |

## 🗣 Explain it back

1. Why must the frontend fallback come after the API routes?
2. Why add `ALLOW_CREATE` when there's already rate limiting?
3. What happens to a short-link click after Snip has been idle for 20 minutes?

---

# Phase 10 – README and interview preparation

## Goal

Make the project easy to understand in 30 seconds and easy to discuss for 30 minutes.

## Implementation plan

1. **Record a short GIF** (for example with ScreenToGif): create a link, copy it, open it, land on the original page, show the stats page with the count. Keep it under 20 seconds at 10–15 fps.

2. **Write `README.md`** with:
   - A one-line pitch, the **live link** (noting the first visit may take about a minute while the free server wakes) and the GIF.
   - **API reference:** the five endpoints with request and response examples and status codes (the table from Phase 0 plus examples).
   - **Design decisions:** random codes from `crypto` with a `UNIQUE` constraint and retry; custom aliases sharing the same column, `409` without retry, and the live check being only a hint (with the ten-concurrent-creates test as proof); what counts as an access and why; atomic counting (with the numbers from `counter-race`); the client-side redirect and its trade-offs versus `301`/`302`; URL validation as an XSS defense; migrations.
   - **Indexing:** the `EXPLAIN ANALYZE` comparison from Phase 2.
   - **Testing:** unit tests, integration tests against a real database, the concurrency test and the mocked collision test.
   - **Running locally:** Docker Desktop and Node; `docker compose up -d`; create `snip_test`; copy `.env.example` to `.env`; `npm install` and `npm --prefix web install`; `npm run dev` and `npm --prefix web run dev`; `npm run test:run`.
   - **Limitations and next steps:** no accounts (anyone with a code can edit or delete it, as the spec allows); free-tier cold starts; ideas such as click history over time, link expiry, case-insensitive lookups for aliases typed in capitals, and QR codes.

3. **Follow your own README** in a fresh clone to catch missing steps.

4. **Practise the questions below** until you can answer each in a few sentences.

## Interview preparation: questions you should be able to answer

1. Walk me through what happens when someone opens a short link, from the browser to the database and back.
2. How do you generate codes? Why not `Math.random()`? Why not sequential ids?
3. How do you guarantee uniqueness? Why not check first and then insert?
4. What's the chance of a collision, and what happens when one occurs?
5. How do you count accesses without losing any under concurrency?
6. Why does `GET /shorten/:code` count as an access but stats doesn't?
7. 301, 302 or a client-side redirect: what are the trade-offs, and which did you use?
8. How does your URL validation protect visitors?
9. How does the index on `short_code` help, and how did you measure it?
10. How do your tests stay independent of each other?
11. How do custom names work? What happens if two people claim the same name at the same moment?
12. Why does the name check debounce, and why does it abort earlier requests?
13. Why can't a link's code be changed after creation?
14. What would you add to handle a million links a day? (Caching hot codes in memory, server-side redirects, moving counting out of the request path.)

## Checkpoint

- [ ] The README has the live link, GIF, API reference, design decisions, testing and limitations
- [ ] Someone following it in a fresh clone can run Snip
- [ ] I can answer every interview question without notes

---

# Final reference

## Folder structure

```text
snip/
├── docker-compose.yml / package.json / vitest.config.js
├── .env.example / .gitignore / README.md / DECISIONS.md
├── migrations/
│   ├── 001_create_short_urls.sql
│   └── 002_longer_short_codes.sql
├── src/
│   ├── index.js              # migrate, create app, listen, graceful shutdown
│   ├── app.js                # createApp(pool): middleware, routes, frontend, errors
│   ├── config.js
│   ├── domain/               # short-code.js, reserved.js, alias.js, validate-url.js,
│   │                         # validate-create.js (pure)
│   ├── db/                   # pool.js, migrate.js, short-urls.js (all SQL)
│   └── routes/
│       └── short-urls.js     # the five endpoints + alias availability
├── scripts/                  # ping.js, migrate.js, seed-many.js, counter-race.js
├── test/                     # helpers.js, unit tests, api.test.js, collision.test.js
└── web/                      # Vite + React app
    └── src/
        ├── main.jsx          # routes
        ├── api.js            # every fetch call
        └── pages/            # HomePage, StatsPage, RedirectPage, NotFoundPage
```

## Request walkthroughs

**Create:** form submit → `POST /shorten` → validate (`400` on failure) → insert with a random code (retry on `23505`) → `201` with the record → the page shows the short link.

**Create with a custom name:** the person types a name → the form validates it locally → after a pause, `GET /aliases/:alias` (hint only) → submit `POST /shorten` with `alias` → validate both fields (`400`) → one insert using the alias → `201`, or `409` if the unique constraint rejects it.

**Open a short link:** browser loads `/aZ3kP9q` → Express serves `index.html` → the router shows the redirect page → `GET /shorten/aZ3kP9q` → `UPDATE ... access_count + 1 RETURNING *` (`404` if no row) → the page checks the protocol → `location.replace(url)`.

**Stats:** `/stats/aZ3kP9q` → `GET /shorten/aZ3kP9q/stats` → `SELECT` (no counting) → the page shows the numbers.

**Update / delete:** `PUT` validates and runs `UPDATE ... SET url = $2, updated_at = now()`; `DELETE` runs `DELETE` and answers `204`, or `404` if no row matched.

## API reference

| Method and path | Body | Success | Errors |
|---|---|---|---|
| `POST /shorten` | `{ "url": string, "alias"?: string }` | `201` record | `400`, `409` (alias taken), `429`, `503` |
| `GET /shorten/:shortCode` | none | `200` record (counts an access) | `404` |
| `PUT /shorten/:shortCode` | `{ "url": string }` (an `alias` field is rejected) | `200` record | `400`, `404`, `429` |
| `DELETE /shorten/:shortCode` | none | `204` | `404`, `429` |
| `GET /shorten/:shortCode/stats` | none | `200` record + `accessCount` | `404` |
| `GET /aliases/:alias` | none | `200 { alias, available }` | `400` (invalid name), `429` |
| `GET /health` | none | `200 { ok: true }` | `503` |

All errors: `{ "errors": ["message", ...] }`.

## Completion checklist

- [ ] Postgres in Docker; migrations applied by your own runner
- [ ] Index measured with EXPLAIN ANALYZE
- [ ] crypto-random codes with reserved words, UNIQUE constraint and retry
- [ ] URL validation (http/https only) with table-driven unit tests
- [ ] Repository with all SQL; atomic access counting proven by counter-race
- [ ] Five endpoints matching the spec, consistent error format
- [ ] Integration tests against a real test database, including concurrency and collision tests
- [ ] Custom aliases with migration 002, validation, 409 on conflicts, availability endpoint and the concurrent-claim test
- [ ] React frontend: create (random or custom name with a debounced live check), stats/edit/delete, client-side redirect
- [ ] Deployed on Render + Neon with rate limits, ALLOW_CREATE and graceful shutdown
- [ ] README and interview questions done

## Glossary

| Term | Meaning in Snip |
|---|---|
| **REST** | Designing an API around resources addressed by URLs, with HTTP methods for actions. |
| **Idempotent** | Repeating the request has the same effect as doing it once (`PUT`, `DELETE`). |
| **Short code** | The random 7-character identifier, such as `aZ3kP9q`. |
| **Collision** | Two links generated with the same code; prevented by `UNIQUE` and retry. |
| **Custom alias** | A code the person chose instead of a random one, such as `summer-sale`. |
| **`409 Conflict`** | The request clashes with the current state; here, the chosen name is taken. |
| **TOCTOU** | Time-of-check to time-of-use: something changes between checking it and acting on it. |
| **Debouncing** | Waiting for a pause in input before acting, so one request is sent instead of many. |
| **`AbortController`** | Cancels an in-flight `fetch`, so stale answers can't overwrite newer ones. |
| **`23505`** | Postgres's error code for a unique-constraint violation. |
| **Race condition** | A bug that depends on the timing of concurrent operations. |
| **Lost update** | Two concurrent read-modify-writes where one overwrites the other. |
| **Index** | A structure (a B-tree) that lets Postgres find rows without reading the whole table. |
| **Migration** | A numbered SQL file describing one schema change, applied once per database. |
| **Repository** | The module containing all SQL for one table. |
| **Dependency injection** | Passing dependencies (like the pool) into a function instead of importing them. |
| **XSS** | Cross-site scripting: running an attacker's code in a visitor's browser, for example via a `javascript:` URL. |
| **Client-side redirect** | The browser app looks up the URL and navigates with `location.replace`. |
| **301 / 302** | Permanent (cached) / temporary server redirects. |
| **Unit / integration test** | One piece alone / several pieces together with a real database. |
| **Table-driven test** | One test body run over a list of cases (`it.each`). |
| **Mock** | A fake replacement for a dependency, used here to force a code collision. |
| **Rate limiting** | Capping requests per visitor per time window. |
| **`SIGTERM`** | The signal a host sends to ask a process to shut down cleanly. |
