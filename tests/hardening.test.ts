// Platform hardening (2026-12-10): the sign-in lockout per client, a cookie that doesn't decode, and the
// security headers the local runner sends.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { call, PASSPHRASE, resetDb, setupAndSignIn, sql } from './helpers.js';
import { closePool } from '../server/db.js';
import { clientKey } from '../server/auth.js';
import { handleNode, parseCookies } from '../server/http.js';
import { dispatch } from '../server/router.js';
import type { AuthStatus } from '../shared/types.js';

afterAll(closePool);

const A = '203.0.113.10';
const B = '198.51.100.20';
const login = (passphrase: string, client?: string) => call('POST', '/api/auth/login', { passphrase }, undefined, client);
const status = async (client?: string) => (await call('GET', '/api/auth/status', undefined, undefined, client)).body as AuthStatus;

describe('sign-in lockout per client', () => {
  beforeEach(async () => {
    await resetDb();
    await setupAndSignIn();
  });

  it('locks the client that keeps failing and lets another client sign in', async () => {
    for (let i = 0; i < 8; i++) expect((await login('wrong passphrase', A)).status).toBe(401);
    expect((await login(PASSPHRASE, A)).status).toBe(429);
    expect((await login(PASSPHRASE, B)).status).toBe(200);
  });

  it('shows the lock time only to the client that is locked', async () => {
    for (let i = 0; i < 8; i++) await login('wrong passphrase', A);
    const mine = await status(A);
    expect(mine.lockedUntil).not.toBeNull();
    expect(new Date(mine.lockedUntil!).getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
    expect((await status(B)).lockedUntil).toBeNull();
  });

  it('stops a guess attack spread over many clients at 50 failures in 15 minutes', async () => {
    for (let i = 0; i < 50; i++) expect((await login('wrong passphrase', `192.0.2.${i}`)).status).toBe(401);
    expect((await login(PASSPHRASE, B)).status).toBe(429);
    expect((await status(B)).lockedUntil).not.toBeNull();
  });

  it('counts wrong setup codes on a reset toward that client only', async () => {
    for (let i = 0; i < 8; i++) {
      const r = await call('POST', '/api/auth/reset', { setupCode: `nope ${i}`, passphrase: 'remembered at last ok' }, undefined, A);
      expect(r.status).toBe(401);
    }
    expect((await call('POST', '/api/auth/reset', { setupCode: 'test-setup-code', passphrase: 'remembered at last ok' }, undefined, A)).status).toBe(429);
    expect((await login(PASSPHRASE, A)).status).toBe(429);
    expect((await call('POST', '/api/auth/reset', { setupCode: 'test-setup-code', passphrase: 'remembered at last ok' }, undefined, B)).status).toBe(200);
  });

  it('stores a keyed hash of the address, never the address', async () => {
    await login('wrong passphrase', A);
    const rows = await sql<{ client: string }>('select client from login_failures');
    expect(rows).toHaveLength(1);
    expect(rows[0].client).toBe(clientKey({ clientAddress: A }));
    expect(rows[0].client).not.toContain('203.0.113');
    expect(clientKey({ clientAddress: A })).not.toBe(clientKey({ clientAddress: B }));
  });

  it('counts failures from before the change (no client) toward the global ceiling only', async () => {
    await sql(`insert into login_failures (at) select now() from generate_series(1, 20)`);
    expect((await login(PASSPHRASE, A)).status).toBe(200);
    await sql(`insert into login_failures (at) select now() from generate_series(1, 30)`);
    expect((await login(PASSPHRASE, A)).status).toBe(429);
  });
});

describe('a cookie that does not decode', () => {
  it('is skipped instead of throwing', () => {
    expect(parseCookies('ssa_session=%E0%A4%A; other=ok%20fine')).toEqual({ other: 'ok fine' });
  });

  it('answers 401 signed_out, not 500', async () => {
    await resetDb();
    await setupAndSignIn();
    const res = await viaNode('/api/state', { cookie: 'ssa_session=%E0%A4%A' });
    expect(res.status).toBe(401);
    expect(JSON.parse(res.body)).toMatchObject({ error: 'signed_out' });
  });
});

/** Runs one GET through the same Node adapter the local runner and Vercel use. */
async function viaNode(path: string, headers: Record<string, string>) {
  const { Readable } = await import('node:stream');
  const req = Object.assign(Readable.from([]), { method: 'GET', url: path, headers, socket: { remoteAddress: '127.0.0.1' } });
  let status = 0;
  let body = '';
  const res = {
    set statusCode(v: number) { status = v; },
    get statusCode() { return status; },
    setHeader() {},
    end(b: string) { body = b; },
  };
  await handleNode(req as never, res as never, dispatch);
  return { status, body };
}

describe('security headers', () => {
  it('vercel.json sends exactly the headers the local runner sends over HTTPS', async () => {
    const { readFileSync } = await import('node:fs');
    const { securityHeaderList } = await import('../server/headers.js');
    const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
    const all = vercel.headers.find((h) => h.source === '/(.*)')!.headers.map((h) => [h.key, h.value]);
    expect(Object.fromEntries(all)).toEqual(Object.fromEntries(securityHeaderList(true)));
  });

  it('sends HSTS only over HTTPS and keeps full screen and clipboard write for the app itself', async () => {
    const { securityHeaderList, PERMISSIONS_POLICY } = await import('../server/headers.js');
    expect(securityHeaderList(false).map(([k]) => k)).not.toContain('Strict-Transport-Security');
    expect(Object.fromEntries(securityHeaderList(true))['Strict-Transport-Security']).toBe('max-age=63072000; includeSubDomains');
    expect(PERMISSIONS_POLICY).toContain('fullscreen=(self)');
    expect(PERMISSIONS_POLICY).toContain('clipboard-write=(self)');
    for (const off of ['camera', 'microphone', 'geolocation', 'payment', 'usb']) expect(PERMISSIONS_POLICY).toContain(`${off}=()`);
  });
});
