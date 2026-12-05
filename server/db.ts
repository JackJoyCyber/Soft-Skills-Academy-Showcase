// Database connection for the app's requests.
// DATABASE_URL is Neon's pooled connection string (host ends in -pooler), which suits
// short serverless requests. Migrations use the direct string instead (scripts/env.ts).
// On Vercel, node-postgres plus attachDatabasePool is Neon's recommended setup: idle
// connections are closed before the function is suspended, so none are leaked.
import pg from 'pg';
import { attachDatabasePool } from '@vercel/functions';

let pool: pg.Pool | null = null;

export function getPool(): pg.Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is not set');
    pool = new pg.Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX ?? 3),
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 15_000, // allows for a Neon cold start after scale-to-zero
    });
    if (process.env.VERCEL) attachDatabasePool(pool);
  }
  return pool;
}

export type Db = pg.PoolClient | pg.Pool;

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  db: Db,
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await db.query<T>(text, params as never[]);
  return res.rows;
}

export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
