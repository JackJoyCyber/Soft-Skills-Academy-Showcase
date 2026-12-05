// Minimal .env loader for local use. On Vercel, environment variables come from project settings.
// The hosting integration writes DATABASE_URL (pooled) and DATABASE_URL_UNPOOLED (direct)
// into .env.local, or into .env when that file exists, so both are read. Values already set
// in the environment win.
import { existsSync, readFileSync } from 'node:fs';

export function loadEnv(files: string[] = ['.env.local', '.env']) {
  for (const file of files) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (!m || line.trim().startsWith('#')) continue;
      const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
      if (process.env[m[1]] === undefined) process.env[m[1]] = value;
    }
  }
}

/**
 * Connection string for schema migrations. Neon's guidance is to migrate over the direct
 * (non-pooled) connection; the migration lock is also a session-level advisory lock, which
 * a transaction pooler cannot hold reliably.
 */
export function migrationUrl(): string | undefined {
  return process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
}
