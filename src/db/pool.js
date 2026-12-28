import pg from 'pg';

export function createPool(connectionString) {
  return new pg.Pool({ connectionString, max: 10, statement_timeout: 5_000 });
}