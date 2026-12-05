// Applies migrations once each, in order, under an advisory lock. No side effects on import, so
// the nightly backup bundle can carry it with its own copy of the migration files.
import pg from 'pg';

export interface MigrationFile {
  name: string;
  sql: string;
}

/** Applies the given migrations (the nightly backup bundle carries its own copy). */
export async function migrateWith(connectionString: string, migrations: MigrationFile[], log = console.log) {
  const files = migrations.map((m) => m.name);
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query('select pg_advisory_lock(424242)');
    await client.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
    const done = new Set((await client.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name));
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = migrations.find((m) => m.name === f)!.sql;
      await client.query('begin');
      try {
        await client.query(sql);
        await client.query('insert into schema_migrations (name) values ($1)', [f]);
        await client.query('commit');
        log(`applied ${f}`);
      } catch (e) {
        await client.query('rollback');
        throw new Error(`Migration ${f} failed: ${(e as Error).message}`);
      }
    }
    await client.query('select pg_advisory_unlock(424242)');
  } finally {
    await client.end();
  }
}
