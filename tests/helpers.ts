import pg from 'pg';
import { migrate } from '../scripts/migrate.js';
import { dispatch } from '../server/router.js';
import { errorResult, type ApiRequest, type ApiResult } from '../server/http.js';

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:54329/ssa_test';
// Tests wipe their database. Refuse anything but a local one, so a Neon URL pulled into
// .env.local can never be reset by accident.
if (!['127.0.0.1', 'localhost'].includes(new URL(TEST_DB).hostname) && process.env.ALLOW_REMOTE_TEST_DB !== 'yes') {
  throw new Error(`Refusing to run destructive tests against ${new URL(TEST_DB).hostname}`);
}
process.env.DATABASE_URL = TEST_DB;
delete process.env.DATABASE_URL_UNPOOLED;
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdefghijklmnop';
process.env.SETUP_CODE = 'test-setup-code';

export const PASSPHRASE = 'correct horse battery staple';

export async function resetDb() {
  const c = new pg.Client({ connectionString: TEST_DB });
  await c.connect();
  await c.query('drop schema public cascade; create schema public;');
  await c.end();
  await migrate(TEST_DB, () => undefined);
}

export async function sql<T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params: unknown[] = []) {
  const c = new pg.Client({ connectionString: TEST_DB });
  await c.connect();
  try {
    return (await c.query<T>(text, params as never[])).rows;
  } finally {
    await c.end();
  }
}

/** Calls the API as the local runner would. `client` is the caller's network address (default: one shared "unknown"). */
export async function call(method: string, path: string, body?: unknown, cookie?: string, client?: string): Promise<ApiResult> {
  const url = new URL(path, 'http://localhost');
  const cookies: Record<string, string> = {};
  if (cookie) {
    const [k, v] = cookie.split(';')[0].split('=');
    cookies[k] = v;
  }
  const req: ApiRequest = {
    method,
    path: url.pathname,
    query: url.searchParams,
    headers: {},
    body,
    cookies,
    secure: false,
    clientAddress: client,
  };
  try {
    return await dispatch(req);
  } catch (e) {
    return errorResult(e);
  }
}

export async function setupAndSignIn(): Promise<string> {
  const r = await call('POST', '/api/auth/setup', { setupCode: 'test-setup-code', passphrase: PASSPHRASE });
  if (r.status !== 200) throw new Error(`setup failed: ${JSON.stringify(r.body)}`);
  return r.setCookies![0];
}

export function uuid() {
  return crypto.randomUUID();
}

/**
 * Marks a run as one started before lessons had four decisions (decision_count null: it plays the first
 * three). Tests that play three picks use it, so the older runs a live database holds stay covered.
 */
export async function asLegacyRun(attemptId: string) {
  await sql('update attempts set decision_count = null where id = $1', [attemptId]);
}

/**
 * Academy Stage 3: puts every team in a department whose school has no courses, so Soft Skills is the
 * team's only course and the stage follows the eight lessons alone (as before the Academy).
 */
export async function softSkillsOnly() {
  await sql(`insert into departments (id, name, position) values ('events', 'Events', 2) on conflict do nothing`);
  await sql(`insert into schools (id, title, summary, department_id, position) values ('events', 'Events', '', 'events', 2) on conflict do nothing`);
  await sql(`update teams set department_id = 'events'`);
}
