import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PASSPHRASE, call, resetDb, setupAndSignIn, sql, uuid } from './helpers.js';
import { closePool } from '../server/db.js';
import type { AppState } from '../shared/types.js';

afterAll(closePool);

describe('facilitator sign-in', () => {
  beforeEach(resetDb);

  it('requires setup first, then refuses a second setup', async () => {
    const status = await call('GET', '/api/auth/status');
    expect(status.body).toMatchObject({ setupRequired: true, signedIn: false });

    const badCode = await call('POST', '/api/auth/setup', { setupCode: 'nope', passphrase: PASSPHRASE });
    expect(badCode.status).toBe(401);
    const short = await call('POST', '/api/auth/setup', { setupCode: 'test-setup-code', passphrase: 'short' });
    expect(short.status).toBe(400);

    const cookie = await setupAndSignIn();
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);

    const again = await call('POST', '/api/auth/setup', { setupCode: 'test-setup-code', passphrase: PASSPHRASE });
    expect(again.status).toBe(409);
  });

  it('stores only a hash of the passphrase', async () => {
    await setupAndSignIn();
    const rows = await sql<{ passphrase_hash: string }>('select passphrase_hash from facilitator');
    expect(rows[0].passphrase_hash.startsWith('scrypt$')).toBe(true);
    expect(rows[0].passphrase_hash).not.toContain(PASSPHRASE);
  });

  it('rejects wrong passphrases and locks after repeated failures', async () => {
    await setupAndSignIn();
    for (let i = 0; i < 8; i++) {
      const r = await call('POST', '/api/auth/login', { passphrase: 'wrong passphrase' });
      expect(r.status).toBe(401);
    }
    const locked = await call('POST', '/api/auth/login', { passphrase: PASSPHRASE });
    expect(locked.status).toBe(429);
  });

  it('refuses data requests without sign-in and with a forged cookie', async () => {
    await setupAndSignIn();
    expect((await call('GET', '/api/state')).status).toBe(401);
    expect((await call('GET', '/api/state', undefined, 'ssa_session=abc.def')).status).toBe(401);
  });

  it('signs out', async () => {
    const cookie = await setupAndSignIn();
    expect((await call('GET', '/api/state', undefined, cookie)).status).toBe(200);
    await call('POST', '/api/auth/logout', {}, cookie);
    expect((await call('GET', '/api/state', undefined, cookie)).status).toBe(401);
  });
});

describe('teams and session-team separation', () => {
  let cookie: string;
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
    // Give Team 2 some progress so there is something to protect.
    await sql(`insert into progression_events (id, team_id, kind, xp, traits, reason) values ($1, 2, 'bonus', 15, '{"empathy":2}', 'Seed for tests')`, [uuid()]);
  });

  it('shows all five teams with equal starting values outside a session', async () => {
    const r = await call('GET', '/api/state', undefined, cookie);
    const state = r.body as AppState;
    expect(state.teams).toHaveLength(5);
    expect(state.session).toBeNull();
    const t1 = state.teams[0].progress!;
    expect(t1).toMatchObject({ xp: 0, level: 1, stage: 1, lessonsCompleted: 0, abilities: [] });
    expect(Object.values(t1.traits).every((v) => v === 10)).toBe(true);
    expect(state.teams[1].progress!.xp).toBe(15);
  });

  it('during a session returns other teams as identity only', async () => {
    const start = await call('POST', '/api/session/start', { id: uuid(), teamId: 1 }, cookie);
    expect(start.status).toBe(200);
    const state = (await call('GET', '/api/state', undefined, cookie)).body as AppState;
    expect(state.session?.teamId).toBe(1);
    expect(state.teams[0].progress).not.toBeNull();
    for (const t of state.teams.slice(1)) {
      expect(t.progress).toBeNull();
      expect(Object.keys(t).sort()).toEqual(['characterId', 'characterName', 'departmentId', 'id', 'inSession', 'paletteKey', 'progress', 'pronouns', 'teamName']);
    }
  });

  it('refuses another team by ID during a session (S1)', async () => {
    await call('POST', '/api/session/start', { id: uuid(), teamId: 1 }, cookie);
    const r = await call('GET', '/api/teams/2', undefined, cookie);
    expect(r.status).toBe(403);
    expect(JSON.stringify(r.body)).not.toContain('"xp"');
  });

  it('refuses all-team edits during a session (S3)', async () => {
    await call('POST', '/api/session/start', { id: uuid(), teamId: 1 }, cookie);
    const r = await call('PUT', '/api/teams/1/identity', {
      teamName: 'X', characterName: 'Y', pronouns: { subject: 'they', object: 'them', possessive: 'their' }, paletteKey: 'teal',
    }, cookie);
    expect(r.status).toBe(409);
  });

  it('database rejects writes for another team during a session (S4)', async () => {
    await call('POST', '/api/session/start', { id: uuid(), teamId: 1 }, cookie);
    await expect(
      sql(`insert into progression_events (id, team_id, kind, xp, reason) values ($1, 2, 'bonus', 5, 'tamper')`, [uuid()]),
    ).rejects.toThrow(/not in the active training session/);
  });

  it('database views return no rows for another team during a session (S6)', async () => {
    await call('POST', '/api/session/start', { id: uuid(), teamId: 1 }, cookie);
    const rows = await sql('select * from scoped_progression_events where team_id = 2');
    expect(rows).toHaveLength(0);
  });

  it('ending a session needs a signed-in facilitator, no passphrase (S7, S8)', async () => {
    await call('POST', '/api/session/start', { id: uuid(), teamId: 1 }, cookie);
    const signedOut = await call('POST', '/api/session/end', {});
    expect(signedOut.status).toBe(401);
    expect(((await call('GET', '/api/state', undefined, cookie)).body as AppState).session).not.toBeNull();
    const right = await call('POST', '/api/session/end', {}, cookie);
    expect(right.status).toBe(200);
    const after = (await call('GET', '/api/teams/2', undefined, cookie)).body as { team: { progress: { xp: number } } };
    expect(after.team.progress.xp).toBe(15);
  });

  it('only one session can run, and retrying the same start is harmless', async () => {
    const id = uuid();
    expect((await call('POST', '/api/session/start', { id, teamId: 1 }, cookie)).status).toBe(200);
    expect((await call('POST', '/api/session/start', { id, teamId: 1 }, cookie)).status).toBe(200);
    expect((await call('POST', '/api/session/start', { id: uuid(), teamId: 3 }, cookie)).status).toBe(409);
  });

  it('saves identity edits outside a session', async () => {
    const r = await call('PUT', '/api/teams/3/identity', {
      teamName: 'Team Phoenix', characterName: 'Sam', pronouns: { subject: 'they', object: 'them', possessive: 'their' }, paletteKey: 'rose',
    }, cookie);
    expect(r.status).toBe(200);
    const state = r.body as AppState;
    expect(state.teams[2]).toMatchObject({ teamName: 'Team Phoenix', paletteKey: 'rose' });
  });

  it('keeps history add-only', async () => {
    await expect(sql('update progression_events set xp = 999')).rejects.toThrow(/add-only/);
    await expect(sql('delete from progression_events')).rejects.toThrow(/add-only/);
  });
});
