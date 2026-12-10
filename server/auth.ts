import { createHmac, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { getPool, query } from './db.js';
import { HttpError, type ApiRequest, type ApiResult } from './http.js';
import type { AuthStatus, Role } from '../shared/types.js';

const scrypt = promisify(scryptCb) as (p: string, s: Buffer, len: number, o: object) => Promise<Buffer>;

const COOKIE = 'ssa_session';
const SESSION_HOURS = 12;
const LOCK_WINDOW_MIN = 15;
const MAX_FAILURES = 8;
/** A backstop across all clients, so a guess attack spread over many addresses still stops. */
const MAX_FAILURES_ALL = 50;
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

/** The lockout key for a request: an HMAC of its address, so no address is ever stored. */
export function clientKey(req: Pick<ApiRequest, 'clientAddress'>): string {
  return createHmac('sha256', secret()).update(`login-client:${req.clientAddress || 'unknown'}`).digest('base64url');
}

/**
 * Failed sign-ins are counted per scope (migration 016): 'staff' for the facilitator's and presenter's
 * passphrases and the setup code; 'seat:<tag>' for one seat's code; 'seat' for codes that match no seat.
 * A learner's wrong codes never lock the facilitator out. Staff failures are also counted per client
 * (migration 015).
 */
/** When the newest `max` failures of a scope (of this client, or of everyone) stop counting; null while under the limit. */
async function lockFrom(max: number, client: string | null, scope = 'staff'): Promise<Date | null> {
  const rows = await query<{ at: Date }>(
    getPool(),
    `select at from login_failures
      where at > now() - interval '${LOCK_WINDOW_MIN} minutes' and scope = $2 and ($1::text is null or client = $1)
      order by at desc offset ${max - 1} limit 1`,
    [client, scope],
  );
  return rows.length ? new Date(rows[0].at.getTime() + LOCK_WINDOW_MIN * 60_000) : null;
}

/** The caller's lock on the staff sign-in: its own 8 failures in 15 minutes, or 50 from everyone together. */
async function lockedUntil(req: Pick<ApiRequest, 'clientAddress'>): Promise<Date | null> {
  const [mine, all] = await Promise.all([lockFrom(MAX_FAILURES, clientKey(req)), lockFrom(MAX_FAILURES_ALL, null)]);
  if (mine && all) return mine > all ? mine : all;
  return mine ?? all;
}

async function refuseIfLocked(req: Pick<ApiRequest, 'clientAddress'>) {
  const until = await lockedUntil(req);
  if (until) throw new HttpError(429, 'locked', `Too many attempts. Try again after ${until.toLocaleTimeString('en-US')}.`);
}

/** A seat scope's lock ('seat:<tag>' or 'seat'): counted for the code, whoever typed it. */
export function scopeLockedUntil(scope: string, max: number): Promise<Date | null> {
  return lockFrom(max, null, scope);
}

export async function recordScopeFailure(scope: string) {
  const db = getPool();
  await query(db, 'insert into login_failures (scope) values ($1)', [scope]);
  await query(db, `delete from login_failures where at < now() - interval '1 day'`);
}

async function recordFailure(req: Pick<ApiRequest, 'clientAddress'>) {
  const db = getPool();
  await query(db, 'insert into login_failures (client) values ($1)', [clientKey(req)]);
  await query(db, `delete from login_failures where at < now() - interval '1 day'`);
}

export async function startAuthSession(req: ApiRequest, role: Role | 'learner' = 'facilitator', seatId: string | null = null): Promise<string> {
  const id = randomUUID();
  await query(getPool(), `insert into auth_sessions (id, expires_at, role, seat_id) values ($1, now() + interval '${SESSION_HOURS} hours', $2, $3)`, [id, role, seatId]);
  await query(getPool(), `delete from auth_sessions where expires_at < now() - interval '7 days'`);
  return cookieFor(req, `${id}.${sign(id)}`, SESSION_HOURS * 3600);
}

export interface AuthSession {
  id: string;
  role: Role;
}

/** Whoever is signed in: the facilitator, the presenter or a learner seat. Throws 401. */
export async function sessionOf(req: ApiRequest): Promise<{ id: string; role: Role | 'learner'; seatId: string | null }> {
  const raw = req.cookies[COOKIE];
  if (!raw) throw new HttpError(401, 'signed_out', 'Please sign in.');
  const [id, sig] = raw.split('.');
  if (!id || !sig || !safeEqualText(sig, sign(id))) throw new HttpError(401, 'signed_out', 'Please sign in.');
  const rows = await query<{ role: Role | 'learner'; seat_id: string | null }>(getPool(), 'select role, seat_id from auth_sessions where id = $1 and revoked_at is null and expires_at > now()', [id]);
  if (!rows.length) throw new HttpError(401, 'signed_out', 'Your sign-in has expired. Please sign in again.');
  return { id, role: rows[0].role, seatId: rows[0].seat_id };
}

/** Returns the signed-in facilitator's or presenter's session (id and role), or throws 401. A learner seat gets 403. */
export async function requireAuth(req: ApiRequest): Promise<AuthSession> {
  const s = await sessionOf(req);
  if (s.role === 'learner') throw new HttpError(403, 'staff_only', 'A learner seat can open only its own pages.');
  return { id: s.id, role: s.role };
}

/**
 * A learner seat's own sign-in (Academy Stage 4): returns its seat, or throws. The seat must still exist,
 * not be removed, and its team must be on the ring.
 */
export async function requireSeat(req: ApiRequest): Promise<{ id: string; seatId: string }> {
  const s = await sessionOf(req);
  if (s.role !== 'learner' || !s.seatId) throw new HttpError(403, 'learner_only', 'This page is for learner seats.');
  const ok = await query(getPool(), 'select 1 from seats s join teams t on t.id = s.team_id where s.id = $1 and s.removed_at is null and t.archived_at is null', [s.seatId]);
  if (!ok.length) throw new HttpError(401, 'signed_out', 'This seat is closed. Ask your facilitator.');
  return { id: s.id, seatId: s.seatId };
}

/** For timing only: a wrong code for a seat that doesn't exist takes as long as one for a seat that does. */
let dummyHash: Promise<string> | null = null;
export async function verifyAgainstNothing(text: string): Promise<void> {
  dummyHash ??= hashPassphrase(randomBytes(16).toString('hex'));
  await verifyPassphrase(text, await dummyHash);
}

/** Facilitator-only actions (teams, data, corrections, sign-in settings). */
export async function requireFacilitator(req: ApiRequest): Promise<AuthSession> {
  const s = await requireAuth(req);
  if (s.role !== 'facilitator') throw new HttpError(403, 'facilitator_only', 'Only the facilitator can do this. The presenter sign-in runs sessions and lessons.');
  return s;
}

const passphraseText = z.string().min(1).max(200);
const newPassphrase = z.string().min(12).max(200);

/** Checks a passphrase against the facilitator's, then the presenter's, counting failures toward the lockout. */
async function roleForPassphrase(req: ApiRequest, passphrase: unknown): Promise<Role> {
  const p = passphraseText.safeParse(passphrase);
  await refuseIfLocked(req);
  const rows = await query<{ passphrase_hash: string; presenter_hash: string | null }>(getPool(), 'select passphrase_hash, presenter_hash from facilitator where id = 1');
  if (!rows.length) throw new HttpError(409, 'setup_required', 'Set up the facilitator passphrase first.');
  if (p.success) {
    if (await verifyPassphrase(p.data, rows[0].passphrase_hash)) return 'facilitator';
    if (rows[0].presenter_hash && (await verifyPassphrase(p.data, rows[0].presenter_hash))) return 'presenter';
  }
  await recordFailure(req);
  throw new HttpError(401, 'wrong_passphrase', 'That passphrase is not correct.');
}

async function checkSetupCode(req: ApiRequest, code: unknown) {
  const expected = process.env.SETUP_CODE;
  if (!expected || expected.length < 8) throw new HttpError(503, 'setup_disabled', 'SETUP_CODE is not configured on the server.');
  await refuseIfLocked(req);
  if (typeof code !== 'string' || !safeEqualText(code, expected)) {
    await recordFailure(req);
    throw new HttpError(401, 'wrong_setup_code', 'That setup code is not correct.');
  }
}

export async function authStatus(req: ApiRequest): Promise<ApiResult> {
  const fac = await query<{ presenter: boolean }>(getPool(), 'select presenter_hash is not null as presenter from facilitator where id = 1');
  let role: Role | 'learner' | null = null;
  try {
    const s = await sessionOf(req);
    role = s.role;
    if (role === 'learner') await requireSeat(req);
  } catch {
    role = null;
  }
  const until = await lockedUntil(req);
  const body: AuthStatus = {
    setupRequired: fac.length === 0,
    signedIn: role !== null,
    role,
    presenterEnabled: role === 'facilitator' ? !!fac[0]?.presenter : undefined,
    // A learner's page never learns about the facilitator's sign-in.
    lockedUntil: until && role !== 'learner' ? until.toISOString() : null,
  };
  return { status: 200, body };
}

const setupSchema = z.object({ setupCode: z.string().min(1).max(200), passphrase: newPassphrase });

export async function setup(req: ApiRequest): Promise<ApiResult> {
  const parsed = setupSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'The passphrase must be at least 12 characters.');
  await checkSetupCode(req, parsed.data.setupCode);
  const hash = await hashPassphrase(parsed.data.passphrase);
  const inserted = await query(getPool(), 'insert into facilitator (id, passphrase_hash) values (1, $1) on conflict (id) do nothing returning id', [hash]);
  if (!inserted.length) throw new HttpError(409, 'already_set_up', 'A facilitator passphrase already exists.');
  return { status: 200, body: { ok: true }, setCookies: [await startAuthSession(req)] };
}

export async function login(req: ApiRequest): Promise<ApiResult> {
  const body = (req.body ?? {}) as { passphrase?: unknown };
  const role = await roleForPassphrase(req, body.passphrase);
  return { status: 200, body: { ok: true, role }, setCookies: [await startAuthSession(req, role)] };
}

export async function logout(req: ApiRequest): Promise<ApiResult> {
  const raw = req.cookies[COOKIE];
  const id = raw?.split('.')[0];
  if (id) await query(getPool(), 'update auth_sessions set revoked_at = now() where id = $1', [id]).catch(() => undefined);
  return { status: 200, body: { ok: true }, setCookies: [cookieFor(req, '', 0)] };
}

/** Forgotten passphrase: the setup code (from the server settings) sets a new one. Every browser is signed out. */
export async function resetPassphrase(req: ApiRequest): Promise<ApiResult> {
  const parsed = setupSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'The passphrase must be at least 12 characters.');
  await checkSetupCode(req, parsed.data.setupCode);
  const fac = await query<{ presenter_hash: string | null }>(getPool(), 'select presenter_hash from facilitator where id = 1');
  if (!fac.length) throw new HttpError(409, 'setup_required', 'Set up the facilitator passphrase first.');
  if (fac[0].presenter_hash && (await verifyPassphrase(parsed.data.passphrase, fac[0].presenter_hash))) {
    throw new HttpError(400, 'same_as_presenter', 'Choose a passphrase different from the presenter passphrase.');
  }
  const hash = await hashPassphrase(parsed.data.passphrase);
  await query(getPool(), 'update facilitator set passphrase_hash = $1, updated_at = now() where id = 1', [hash]);
  await query(getPool(), `update auth_sessions set revoked_at = now() where revoked_at is null and role <> 'learner'`);
  return { status: 200, body: { ok: true }, setCookies: [await startAuthSession(req)] };
}

/** Change the facilitator passphrase (needs the current one). Every other browser is signed out. */
export async function changePassphrase(req: ApiRequest): Promise<ApiResult> {
  const me = await requireFacilitator(req);
  const parsed = z.object({ current: passphraseText, passphrase: newPassphrase }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'The new passphrase must be at least 12 characters.');
  if ((await roleForPassphrase(req, parsed.data.current)) !== 'facilitator') {
    await recordFailure(req);
    throw new HttpError(401, 'wrong_passphrase', 'The current passphrase is not correct.');
  }
  const fac = await query<{ presenter_hash: string | null }>(getPool(), 'select presenter_hash from facilitator where id = 1');
  if (fac[0]?.presenter_hash && (await verifyPassphrase(parsed.data.passphrase, fac[0].presenter_hash))) {
    throw new HttpError(400, 'same_as_presenter', 'Choose a passphrase different from the presenter passphrase.');
  }
  await query(getPool(), 'update facilitator set passphrase_hash = $1, updated_at = now() where id = 1', [await hashPassphrase(parsed.data.passphrase)]);
  await query(getPool(), `update auth_sessions set revoked_at = now() where revoked_at is null and role <> 'learner' and id <> $1`, [me.id]);
  return { status: 200, body: { ok: true } };
}

/** Set or change the presenter passphrase, or turn it off (passphrase null). Presenters are signed out. */
export async function setPresenter(req: ApiRequest): Promise<ApiResult> {
  await requireFacilitator(req);
  const parsed = z.object({ passphrase: newPassphrase.nullable() }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'The presenter passphrase must be at least 12 characters.');
  const next = parsed.data.passphrase;
  if (next !== null) {
    const fac = await query<{ passphrase_hash: string }>(getPool(), 'select passphrase_hash from facilitator where id = 1');
    if (await verifyPassphrase(next, fac[0].passphrase_hash)) {
      throw new HttpError(400, 'same_as_facilitator', 'The presenter passphrase must be different from the facilitator passphrase.');
    }
  }
  await query(getPool(), 'update facilitator set presenter_hash = $1, updated_at = now() where id = 1', [next === null ? null : await hashPassphrase(next)]);
  await query(getPool(), `update auth_sessions set revoked_at = now() where revoked_at is null and role = 'presenter'`);
  return { status: 200, body: { ok: true, presenterEnabled: next !== null } };
}
