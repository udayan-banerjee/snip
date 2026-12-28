# Snip

A URL shortener: paste a long link, get a short one, optionally with a custom name, and see how many times it has been opened.

**Live demo: https://snip-0at9.onrender.com/**

> Snip runs on Render's free tier, which sleeps after 15 minutes without traffic. The first visit after a quiet period can take about a minute while the server wakes up.

## Features

- Shorten any `http`/`https` URL to a random 7-character code
- Optional custom name (`/summer-sale`), checked live as you type
- Stats page per link: visit count, created and updated times
- Edit a link's destination or delete it
- Rate limiting, and a switch (`ALLOW_CREATE`) to turn off new links without taking existing ones down

## Tech stack

- **API:** Node.js, Express 5, PostgreSQL (`pg`), plain SQL migrations
- **Frontend:** React, React Router, Vite, plain CSS
- **Tests:** Vitest and Supertest, against a real database
- **Hosting:** Render (web service) and Neon (Postgres)

## API

All bodies are JSON. Errors always look like `{ "errors": ["..."] }`.

| Method | Path | What it does | Success | Errors |
|---|---|---|---|---|
| `POST` | `/shorten` | Create a link: `{ "url": "...", "alias": "optional" }` | `201` record | `400` invalid, `409` name taken, `429` too many, `503` creation off |
| `GET` | `/shorten/:code` | Get the original URL (counts as a visit) | `200` record | `404` |
| `PUT` | `/shorten/:code` | Change the destination: `{ "url": "..." }` | `200` record | `400`, `404` |
| `DELETE` | `/shorten/:code` | Delete the link | `204` | `404` |
| `GET` | `/shorten/:code/stats` | Record plus `accessCount` (doesn't count as a visit) | `200` | `404` |
| `GET` | `/aliases/:alias` | Is a custom name free? | `200` `{ "alias", "available" }` | `400` |
| `GET` | `/health` | Database check | `200` `{ "ok": true }` | `503` |

Example:

```http
POST /shorten
{ "url": "https://example.com/very/long/link" }

201 Created
{
  "id": "1",
  "url": "https://example.com/very/long/link",
  "shortCode": "aZ3kP9q",
  "createdAt": "2026-12-28T17:30:45.471Z",
  "updatedAt": "2026-12-28T17:30:45.471Z"
}
```

## Running locally

You need Node.js and Docker Desktop.

```powershell
docker compose up -d                                  # Postgres on port 5433
docker compose exec db createdb -U snip snip_test     # database for the tests
copy .env.example .env                                # then fill in DATABASE_URL and TEST_DATABASE_URL
npm install
npm --prefix web install
npm run migrate
```

With Docker Compose the connection strings are `postgres://snip:snip@localhost:5433/snip` and `postgres://snip:snip@localhost:5433/snip_test`.

**Development** (two terminals):

```powershell
npm run dev                 # API on http://localhost:3000
npm --prefix web run dev    # app on http://localhost:5173
```

**Production build** (Express serves the API and the built app together):

```powershell
npm --prefix web run build
npm start                   # http://localhost:3000
```

**Tests:**

```powershell
npm run test:run
```

## Environment variables

| Name | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `TEST_DATABASE_URL` | Separate database used by the tests |
| `PORT` | Port to listen on (default `3000`; Render sets it) |
| `ALLOW_CREATE` | Set to `false` to disable creating new links |

## Deployment

Render web service, free instance:

- **Build command:** `npm ci && npm --prefix web ci && npm --prefix web run build`
- **Start command:** `npm start`
- **Health check path:** `/health`
- **Environment:** `DATABASE_URL` (Neon connection string) and `ALLOW_CREATE=true`

Migrations run automatically when the server starts.

## Limitations

- No accounts: anyone with a link's code can edit or delete it.
- Free-tier cold starts on the first visit after a quiet period.
- Ideas for later: click history over time, link expiry, QR codes.
