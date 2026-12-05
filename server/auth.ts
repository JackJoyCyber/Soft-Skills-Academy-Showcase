import { createHmac, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { getPool, query } from './db.js';
import { HttpError, type ApiRequest, type ApiResult } from './http.js';
import type { AuthStatus } from '../shared/types.js';

const scrypt = promisify(scryptCb) as (p: string, s: Buffer, len: number, o: object) => Promise<Buffer>;

const COOKIE = 'ssa_session';
const SESSION_HOURS = 12;
const LOCK_WINDOW_MIN = 15;
const MAX_FAILURES = 8;
const SCRYPT = { N: 16384, r: 8, p: 1 };

export async function hashPassphrase(passphrase: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(passphrase.normalize('NFKC'), salt, 32, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), hash.toString('base64')].join('$');
}

export async function verifyPassphrase(passphrase: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, saltB64, hashB64] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(passphrase.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET must be set (at least 32 characters)');
  return s;
}

function sign(id: string): string {
  return createHmac('sha256', secret()).update(id).digest('base64url');
}

function cookieFor(req: ApiRequest, value: string, maxAgeSeconds: number): string {
  const parts = [`${COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAgeSeconds}`];
  if (req.secure) parts.push('Secure');
  return parts.join('; ');
}

function safeEqualText(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

async function lockedUntil(): Promise<Date | null> {
  const rows = await query<{ n: string; oldest: Date | null }>(
    getPool(),
    `select count(*)::text as n, min(at) as oldest from login_failures where at > now() - interval '${LOCK_WINDOW_MIN} minutes'`,
  );
  const n = Number(rows[0].n);
  if (n >= MAX_FAILURES && rows[0].oldest) return new Date(rows[0].oldest.getTime() + LOCK_WINDOW_MIN * 60_000);
  return null;
}

async function recordFailure() {
  const db = getPool();
  await query(db, 'insert into login_failures default values');
  await query(db, `delete from login_failures where at < now() - interval '1 day'`);
}

async function startAuthSession(req: ApiRequest): Promise<string> {
  const id = randomUUID();
  await query(getPool(), `insert into auth_sessions (id, expires_at) values ($1, now() + interval '${SESSION_HOURS} hours')`, [id]);
  await query(getPool(), `delete from auth_sessions where expires_at < now() - interval '7 days'`);
  return cookieFor(req, `${id}.${sign(id)}`, SESSION_HOURS * 3600);
}

/** Returns the auth session id, or throws 401. */
export async function requireAuth(req: ApiRequest): Promise<string> {
  const raw = req.cookies[COOKIE];
  if (!raw) throw new HttpError(401, 'signed_out', 'Please sign in.');
  const [id, sig] = raw.split('.');
  if (!id || !sig || !safeEqualText(sig, sign(id))) throw new HttpError(401, 'signed_out', 'Please sign in.');
  const rows = await query(getPool(), 'select 1 from auth_sessions where id = $1 and revoked_at is null and expires_at > now()', [id]);
  if (!rows.length) throw new HttpError(401, 'signed_out', 'Your sign-in has expired. Please sign in again.');
  return id;
}

export async function checkPassphraseOrThrow(passphrase: unknown) {
  const p = z.string().min(1).max(200).safeParse(passphrase);
  const until = await lockedUntil();
  if (until) throw new HttpError(429, 'locked', `Too many attempts. Try again after ${until.toLocaleTimeString('en-US')}.`);
  const rows = await query<{ passphrase_hash: string }>(getPool(), 'select passphrase_hash from facilitator where id = 1');
  if (!rows.length) throw new HttpError(409, 'setup_required', 'Set up the facilitator passphrase first.');
  if (!p.success || !(await verifyPassphrase(p.data, rows[0].passphrase_hash))) {
    await recordFailure();
    throw new HttpError(401, 'wrong_passphrase', 'That passphrase is not correct.');
  }
}

export async function authStatus(req: ApiRequest): Promise<ApiResult> {
  const fac = await query(getPool(), 'select 1 from facilitator where id = 1');
  let signedIn = false;
  try {
    await requireAuth(req);
    signedIn = true;
  } catch {
    signedIn = false;
  }
  const until = await lockedUntil();
  const body: AuthStatus = { setupRequired: fac.length === 0, signedIn, lockedUntil: until ? until.toISOString() : null };
  return { status: 200, body };
}

const setupSchema = z.object({ setupCode: z.string().min(1).max(200), passphrase: z.string().min(12).max(200) });

export async function setup(req: ApiRequest): Promise<ApiResult> {
  const code = process.env.SETUP_CODE;
  if (!code || code.length < 8) throw new HttpError(503, 'setup_disabled', 'SETUP_CODE is not configured on the server.');
  const parsed = setupSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'The passphrase must be at least 12 characters.');
  const until = await lockedUntil();
  if (until) throw new HttpError(429, 'locked', 'Too many attempts. Try again later.');
  if (!safeEqualText(parsed.data.setupCode, code)) {
    await recordFailure();
    throw new HttpError(401, 'wrong_setup_code', 'That setup code is not correct.');
  }
  const hash = await hashPassphrase(parsed.data.passphrase);
  const inserted = await query(getPool(), 'insert into facilitator (id, passphrase_hash) values (1, $1) on conflict (id) do nothing returning id', [hash]);
  if (!inserted.length) throw new HttpError(409, 'already_set_up', 'A facilitator passphrase already exists.');
  return { status: 200, body: { ok: true }, setCookies: [await startAuthSession(req)] };
}

export async function login(req: ApiRequest): Promise<ApiResult> {
  const body = (req.body ?? {}) as { passphrase?: unknown };
  await checkPassphraseOrThrow(body.passphrase);
  return { status: 200, body: { ok: true }, setCookies: [await startAuthSession(req)] };
}

export async function logout(req: ApiRequest): Promise<ApiResult> {
  const raw = req.cookies[COOKIE];
  const id = raw?.split('.')[0];
  if (id) await query(getPool(), 'update auth_sessions set revoked_at = now() where id = $1', [id]).catch(() => undefined);
  return { status: 200, body: { ok: true }, setCookies: [cookieFor(req, '', 0)] };
}
