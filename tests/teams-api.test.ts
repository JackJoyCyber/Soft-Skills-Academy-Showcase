// Adding, removing and bringing back teams: up to 10 active teams, one look each, between
// sessions only; removing deletes a team with no history and archives one with history.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { call, resetDb, setupAndSignIn, sql, uuid } from './helpers.js';
import { closePool } from '../server/db.js';
import { checksumTables, exportAll, fileFingerprint, importAll } from '../server/backup-core.js';
import { getPool } from '../server/db.js';
import type { AppState } from '../shared/types.js';

afterAll(closePool);

let cookie: string;
const LOOKS = ['maya', 'jordan', 'noor', 'leo', 'ravi'];
const identity = (characterId: string, teamName = `Team ${characterId}`) => ({
  teamName,
  characterName: characterId[0].toUpperCase() + characterId.slice(1),
  pronouns: { subject: 'they', object: 'them', possessive: 'their' },
  paletteKey: 'slate',
  characterId,
});
const add = (characterId: string, teamName?: string) => call('POST', '/api/teams', identity(characterId, teamName), cookie);
const remove = (id: number) => call('POST', `/api/teams/${id}/remove`, {}, cookie);
const restore = (id: number) => call('POST', `/api/teams/${id}/restore`, {}, cookie);
const appState = async () => (await call('GET', '/api/state', undefined, cookie)).body as AppState;
const start = (teamId: number) => call('POST', '/api/session/start', { id: uuid(), teamId }, cookie);
const end = () => call('POST', '/api/session/end', {}, cookie);

describe('adding and removing teams', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });

  it('adds teams up to ten, each with its own look, and refuses an eleventh', async () => {
    for (const [i, look] of LOOKS.entries()) {
      const r = await add(look);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body).toMatchObject({ teamId: 6 + i });
    }
    const s = await appState();
    expect(s.teams.map((t) => t.characterId)).toEqual(['avery', 'theo', 'sam', 'elena', 'kai', ...LOOKS]);
    expect(s.teams[9].progress).toMatchObject({ xp: 0, level: 1, stage: 1 });
    expect((await add('avery')).body).toMatchObject({ error: 'teams_full' });
  });

  it('refuses a look another active team has, an unknown look and a bad body', async () => {
    expect((await add('theo')).body).toMatchObject({ error: 'look_taken' });
    expect((await add('nobody')).status).toBe(400);
    expect((await call('POST', '/api/teams', { teamName: 'X' }, cookie)).status).toBe(400);
  });

  it('changes a look in the identity editor only to a free one', async () => {
    const base = { teamName: 'Team Harbor', characterName: 'Avery', pronouns: { subject: 'she', object: 'her', possessive: 'her' }, paletteKey: 'teal' };
    expect((await call('PUT', '/api/teams/1/identity', { ...base, characterId: 'theo' }, cookie)).body).toMatchObject({ error: 'look_taken' });
    const r = await call('PUT', '/api/teams/1/identity', { ...base, characterId: 'maya' }, cookie);
    expect(r.status).toBe(200);
    expect((r.body as AppState).teams[0]).toMatchObject({ characterId: 'maya', characterName: 'Avery' });
    // A save without a look (queued by an older page) keeps the look.
    expect((await call('PUT', '/api/teams/1/identity', base, cookie)).status).toBe(200);
    expect((await appState()).teams[0].characterId).toBe('maya');
  });

  it('keeps every removed team for 14 days to bring back; after that one with no history is deleted, one with history stays listed', async () => {
    const added = await add('maya');
    expect(added.body).toMatchObject({ teamId: 6 });
    const gone = await remove(6);
    expect(gone.body).toMatchObject({ outcome: 'archived' });
    const listed = (gone.body as { state: AppState }).state.archivedTeams;
    expect(listed).toMatchObject([{ id: 6, characterId: 'maya', hasHistory: false }]);
    const until = new Date(listed[0].restorableUntil!).getTime() - new Date(listed[0].archivedAt!).getTime();
    expect(until).toBe(14 * 86_400_000);
    // Day 13: still offered, and it comes back.
    await sql(`update teams set archived_at = now() - interval '13 days' where id = 6`);
    expect((await restore(6)).status).toBe(200);
    // Removed again, and 14 days pass: with no history it is gone, its id free again.
    await remove(6);
    await sql(`update teams set archived_at = now() - interval '14 days 1 minute' where id = 6`);
    expect((await appState()).archivedTeams).toEqual([]);
    expect((await restore(6)).body).toMatchObject({ error: 'no_team' }) // cleared out on the spot;
    expect((await add('leo')).body).toMatchObject({ teamId: 6 }); // the next team change clears it out
    expect(await sql('select character_id from teams where id = 6')).toEqual([{ character_id: 'leo' }]);
    await remove(6); // (back to five teams for the rest of the test)
    await sql(`update teams set archived_at = now() - interval '15 days' where id = 6`);

    await start(2);
    await end();
    const r = await remove(2);
    expect(r.body).toMatchObject({ outcome: 'archived' });
    const s = (r.body as { state: AppState }).state;
    expect(s.teams.map((t) => t.id)).toEqual([1, 3, 4, 5]);
    expect(s.archivedTeams).toMatchObject([{ id: 2, teamName: 'Team Summit', characterId: 'theo' }]);
    expect(await sql('select count(*)::int as n from training_sessions where team_id = 2')).toEqual([{ n: 1 }]);
    // The archived team is off the ring: no session, no team card, no identity edits.
    expect((await start(2)).body).toMatchObject({ error: 'team_archived' });
    expect((await call('GET', '/api/teams/2', undefined, cookie)).status).toBe(404);
    // The database refuses a running session for it too.
    await expect(sql('insert into training_sessions (id, team_id) values ($1, 2)', [uuid()])).rejects.toMatchObject({ code: 'P0003' });
    // Its look is free for a new team; an id is never reused while archived.
    expect((await add('theo', 'Team Lantern')).body).toMatchObject({ teamId: 6 });
    expect((await add('noor', 'Team Delta')).body).toMatchObject({ teamId: 7 });
    // After 14 days a team with history stays listed (its results stay readable), without Bring back.
    await sql(`update teams set archived_at = now() - interval '20 days' where id = 2`);
    expect((await appState()).archivedTeams).toMatchObject([{ id: 2, hasHistory: true, restorableUntil: null }]);
    expect((await restore(2)).body).toMatchObject({ error: 'restore_closed' });
    expect(await sql('select id from teams where id = 2')).toHaveLength(1);
  });

  it('brings an archived team back with its history, taking a free look if its own is gone', async () => {
    await start(2);
    await end();
    await remove(2);
    await add('theo', 'Team Lantern');
    const r = await restore(2);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ lookChanged: true });
    const s = (r.body as { state: AppState }).state;
    expect(s.archivedTeams).toEqual([]);
    const summit = s.teams.find((t) => t.id === 2)!;
    expect(summit.teamName).toBe('Team Summit');
    expect(s.teams.filter((t) => t.characterId === summit.characterId)).toHaveLength(1);
    expect((await restore(2)).status).toBe(404);
  });

  it('refuses bringing back when ten teams are active, and keeps at least one team', async () => {
    await start(2);
    await end();
    await remove(2);
    for (const look of LOOKS) await add(look);
    await add('theo');
    expect((await restore(2)).body).toMatchObject({ error: 'teams_full' });
    for (const id of [1, 3, 4, 5, 6, 7, 8, 9, 10]) expect((await remove(id)).status).toBe(200);
    const last = (await appState()).teams;
    expect(last).toHaveLength(1);
    expect((await remove(last[0].id)).body).toMatchObject({ error: 'last_team' });
  });

  it('refuses every team change during a session', async () => {
    await start(1);
    expect((await add('maya')).body).toMatchObject({ error: 'session_active' });
    expect((await remove(3)).body).toMatchObject({ error: 'session_active' });
    await end();
    await remove(3);
    await start(1);
    expect((await restore(3)).body).toMatchObject({ error: 'session_active' });
  });

  it('a restore brings back exactly the exported teams, archived ones included', async () => {
    await start(2);
    await end();
    await remove(2);
    await remove(4); // no history, kept 14 days to bring back like any removed team
    await add('maya', 'Team Orchard');
    const c = await getPool().connect();
    const file = await exportAll(c, 'test').finally(() => c.release());
    expect(file.tables.teams.map((t) => t.id)).toEqual([1, 2, 3, 4, 5, 6]);
    await resetDb();
    const fresh = await getPool().connect();
    const report = await importAll(fresh, file).finally(() => fresh.release());
    expect(report.tables.every((t) => t.match)).toBe(true);
    cookie = await setupAndSignIn();
    const s = await appState();
    expect(s.teams.map((t) => t.teamName)).toEqual(['Team Harbor', 'Team Ember', 'Team Comet', 'Team Orchard']);
    expect(s.archivedTeams.map((t) => t.id)).toEqual([4, 2]);
  });

  it('an export from before teams could be removed (no archived_at, migrations 001-003) still restores', async () => {
    await start(1);
    await end();
    const c = await getPool().connect();
    const file = await exportAll(c, 'test').finally(() => c.release());
    file.tables.teams = file.tables.teams.map(({ archived_at: _drop, ...rest }) => rest);
    file.migrations = file.migrations.filter((m) => !m.startsWith('004'));
    file.checksums = checksumTables(file.tables);
    file.sha256 = fileFingerprint(file.checksums);
    await resetDb();
    const fresh = await getPool().connect();
    const report = await importAll(fresh, file).finally(() => fresh.release());
    expect(report.tables.every((t) => t.match)).toBe(true);
    expect(await sql('select count(*)::int as n from teams where archived_at is null')).toEqual([{ n: 5 }]);
  });
});
