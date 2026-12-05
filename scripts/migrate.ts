// Applies db/migrations/*.sql in order, once each. Safe to run on every deploy.
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv, migrationUrl } from './env.js';
import { migrateWith, type MigrationFile } from './migrate-core.js';

export { migrateWith, type MigrationFile };
loadEnv();

/** The migration files in db/migrations, in order. */
export function readMigrations(dir = join(dirname(fileURLToPath(import.meta.url)), '../db/migrations')): MigrationFile[] {
  return readdirSync(dir)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
}

export function migrate(connectionString: string, log = console.log) {
  return migrateWith(connectionString, readMigrations(), log);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const url = migrationUrl();
  if (!url) {
    console.log('DATABASE_URL_UNPOOLED / DATABASE_URL not set: skipping migrations.');
    process.exit(0);
  }
  console.log(`Migrating ${new URL(url).hostname} (${process.env.DATABASE_URL_UNPOOLED ? 'direct' : 'DATABASE_URL'})`);
  migrate(url)
    .then(() => console.log('Database is up to date.'))
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
