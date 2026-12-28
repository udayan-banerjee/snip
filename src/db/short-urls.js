import { generateShortCode } from "../domain/short-code.js";

// A database row looks like:
// { id: '1', url, short_code, access_count: '0', created_at: Date, updated_at: Date }
// (BIGINT columns arrive as strings)

function toRecord(row) {
  return {
    id: row.id,
    url: row.url,
    shortCode: row.short_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toStats(row) {
  return { ...toRecord(row), accessCount: Number(row.access_count) };
}

function isUniqueViolation(err) {
  return err?.code === "23505";
}

export async function createShortUrl(pool, url, alias) {
  if (alias) {
    try {
      const { rows } = await pool.query(
        "INSERT INTO short_urls (url, short_code) VALUES ($1, $2) RETURNING *",
        [url, alias],
      );
      return toRecord(rows[0]);
    } catch (err) {
      if (isUniqueViolation(err)) throw new AliasTakenError(alias);
      else throw err;
    }
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const { rows } = await pool.query(
        "INSERT INTO short_urls (url, short_code) VALUES ($1, $2) RETURNING *",
        [url, generateShortCode()],
      );
      return toRecord(rows[0]);
    } catch (err) {
      if (isUniqueViolation(err)) continue; // the code was taken: try another
      throw err;
    }
  }
  throw new Error("Could not generate a unique short code after 5 attempts");
}

export async function findAndCountAccess(pool, code) {
  const { rows } = await pool.query(
    "UPDATE short_urls SET access_count = access_count + 1 WHERE short_code = $1 RETURNING *",
    [code],
  );
  if (rows[0]) return toRecord(rows[0]);
  return null;
}

export async function getStats(pool, code) {
  const { rows } = await pool.query(
    "SELECT * FROM short_urls WHERE short_code = $1",
    [code],
  );
  if (rows[0]) return toStats(rows[0]);
  return null;
}

export async function updateUrl(pool, code, url) {
  const { rows } = await pool.query(
    "UPDATE short_urls SET url = $2, updated_at = now() WHERE short_code = $1 RETURNING *",
    [code, url],
  );
  if (rows[0]) return toRecord(rows[0]);
  return null;
}

export async function deleteShortUrl(pool, code) {
  const { rowCount } = await pool.query(
    "DELETE FROM short_urls WHERE short_code = $1",
    [code],
  );
  return rowCount > 0;
}

export class AliasTakenError extends Error {
  constructor(alias) {
    super(`Alias "${alias}" is already taken`);
    this.alias = alias;
  }
}

export async function isShortCodeTaken(pool, code) {
  const { rows } = await pool.query(
    "SELECT EXISTS (SELECT 1 FROM short_urls WHERE short_code = $1) AS taken",
    [code],
  );
  return rows[0].taken;
}
