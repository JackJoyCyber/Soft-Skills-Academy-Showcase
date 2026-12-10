// Day 5 acceptance: session-team separation (Revision 3 §4, S1–S8), with Team A (1) in session and
// Team B (2) holding real progress. Adapted to the settled simplification in CLAUDE.md: the app has
// one database role, so S6 is shown with the scoped views and triggers (not role permissions), and
// there is no security log (S8 checks that Team B's record came through unchanged instead).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, resetDb, setupAndSignIn, sql, uuid, asLegacyRun } from './helpers.js';
import { closePool } from '../server/db.js';
import type { ApiResult } from '../server/http.js';
import type { AppState, TeamCard, TeamHistory, TeamLessonState } from '../shared/types.js';

afterAll(closePool);

let cookie: string;
const A = 1;
const B = 2;
const state = (r: { body?: unknown }) => r.body as TeamLessonState;
const SECRET = 'Team-B-private-reason';

/** Everything that identifies Team B's records: none of it may appear in any response during A's session. */
const bMarkers: string[] = [];
let bHistoryBefore: TeamHistory;
let bAttempt: string;
let bOpenAttempt: string;
let bDecision: string;

async function play(teamId: number, week: number, picks: string[]) {
  const id = state(await call('POST', `/api/teams/${teamId}/attempts`, { id: uuid(), week }, cookie)).attempt!.id;
  if (picks.length === 3) await asLegacyRun(id); // a run from before four decisions per lesson
  for (const [i, k] of picks.entries()) await call('POST', `/api/attempts/${id}/decisions`, { id: uuid(), decisionKey: `d${i + 1}`, choiceKey: k }, cookie);
  await call('POST', `/api/attempts/${id}/complete`, {}, cookie);
  return id;
}

function noTeamB(r: ApiResult) {
  const text = JSON.stringify(r.body ?? '');
  for (const m of bMarkers) expect(text, `response leaked ${m}`).not.toContain(m);
}

beforeAll(async () => {
  await resetDb();
  cookie = await setupAndSignIn();
  // Team B: a completed Week 1 with a bonus, a void after completion, an unlock, a note, and an open Week 2.
  await call('POST', '/api/session/start', { id: uuid(), teamId: B }, cookie);
  bAttempt = await play(B, 1, ['B', 'D', 'C']);
  await call('POST', `/api/attempts/${bAttempt}/bonus`, { id: uuid(), xp: 15, traits: { judgment: 2 }, reason: `${SECRET} bonus` }, cookie);
  const h = (await call('GET', `/api/teams/${B}/history`, undefined, cookie)).body as TeamHistory;
  bDecision = h.attempts[0].decisions[1].id;
  await call('POST', `/api/decisions/${bDecision}/void`, { reason: `${SECRET} void` }, cookie);
  bOpenAttempt = state(await call('POST', `/api/teams/${B}/attempts`, { id: uuid(), week: 2 }, cookie)).attempt!.id;
  await call('POST', `/api/attempts/${bOpenAttempt}/decisions`, { id: uuid(), decisionKey: 'd1', choiceKey: 'C' }, cookie);
  await sql(`insert into notes (id, team_id, week, body) values ($1, $2, 1, $3)`, [uuid(), B, `${SECRET} note`]);
  await call('POST', '/api/session/end', {}, cookie);

  bHistoryBefore = (await call('GET', `/api/teams/${B}/history`, undefined, cookie)).body as TeamHistory;
  const ids = await sql<{ id: string }>(
    `select id::text from attempts where team_id = $1 union all select id::text from decisions where team_id = $1
     union all select id::text from progression_events where team_id = $1`,
    [B],
  );
  bMarkers.push(SECRET, ...ids.map((r) => r.id));
  expect(bMarkers.length).toBe(15); // 2 attempts, 4 decisions, 8 ledger rows and the reason marker

  // Team A in session with a lesson under way.
  await call('POST', '/api/session/start', { id: uuid(), teamId: A }, cookie);
});

describe('session-team separation with Team A in session and Team B holding progress', () => {
  it('S1: refuses every request for Team B data, and no response carries any of it', async () => {
    for (const path of [`/api/teams/${B}`, `/api/teams/${B}/lesson`, `/api/teams/${B}/history`]) {
      const r = await call('GET', path, undefined, cookie);
      expect(r.status, path).toBe(403);
      expect(r.body).toMatchObject({ error: 'team_not_in_session' });
      noTeamB(r);
    }
  });

  it('S2: a Team B id slipped into a Team A request is ignored', async () => {
    const r = await call('GET', `/api/teams/${A}?teamId=${B}&team_id=${B}`, undefined, cookie);
    expect((r.body as { team: TeamCard }).team.id).toBe(A);
    noTeamB(r);
    const started = await call('POST', `/api/teams/${A}/attempts`, { id: uuid(), week: 1, teamId: B, team_id: B }, cookie);
    expect(started.status).toBe(200);
    const aAttempt = state(started).attempt!.id;
    const locked = await call('POST', `/api/attempts/${aAttempt}/decisions`, { id: uuid(), decisionKey: 'd1', choiceKey: 'B', teamId: B, team_id: B }, cookie);
    expect(locked.status).toBe(200);
    noTeamB(locked);
    const rows = await sql<{ team_id: number }>('select distinct team_id from decisions where attempt_id = $1 union select team_id from attempts where id = $1', [aAttempt]);
    expect(rows.map((x) => Number(x.team_id))).toEqual([A]);
  });

  it('S3: export, restore and team editing are refused while the session runs', async () => {
    const identity = { teamName: 'Hacked', characterName: 'Theo', pronouns: { subject: 'he', object: 'him', possessive: 'his' }, paletteKey: 'mustard' };
    for (const [method, path, body] of [
      ['GET', '/api/export', undefined],
      ['POST', '/api/import', { format: 'ssa-export' }],
      ['PUT', `/api/teams/${B}/identity`, identity],
      ['PUT', `/api/teams/${A}/identity`, identity],
    ] as const) {
      const r = await call(method, path, body, cookie);
      expect(r.status, path).toBe(409);
      expect(r.body).toMatchObject({ error: 'session_active' });
      noTeamB(r);
    }
  });

  it('S4: every write labelled or aimed at Team B is refused by the server', async () => {
    const b = (x: string) => `/api/attempts/${x}`;
    for (const [method, path, body] of [
      ['POST', `/api/teams/${B}/attempts`, { id: uuid(), week: 2 }],
      ['POST', `/api/teams/${B}/unlocks`, { week: 2, reason: 'Not allowed' }],
      ['PUT', `${b(bOpenAttempt)}/progress`, { step: 3 }],
      ['POST', `${b(bOpenAttempt)}/decisions`, { id: uuid(), decisionKey: 'd2', choiceKey: 'A' }],
      ['POST', `${b(bOpenAttempt)}/complete`, {}],
      ['POST', `${b(bOpenAttempt)}/abandon`, { reason: 'Not allowed' }],
      ['POST', `${b(bAttempt)}/approve`, {}],
      ['POST', `${b(bAttempt)}/bonus`, { id: uuid(), xp: 5, traits: {}, reason: 'Not allowed' }],
      ['POST', `/api/decisions/${bDecision}/void`, { reason: 'Not allowed' }],
      ['POST', `/api/decisions/${bDecision}/undo`, {}],
    ] as const) {
      const r = await call(method, path, body, cookie);
      expect(r.status, `${method} ${path}`).toBeGreaterThanOrEqual(400);
      expect(r.status, `${method} ${path}`).toBeLessThan(500);
      noTeamB(r);
    }
  });

  it('S4: the database refuses the same writes with the server check out of the way', async () => {
    const refused = /not in the active training session/;
    await expect(sql(`insert into attempts (id, team_id, week, kind, content_version) values ($1, $2, 3, 'original', 'x')`, [uuid(), B])).rejects.toThrow(refused);
    await expect(sql(`update attempts set progress = '{"step": 9}' where id = $1`, [bOpenAttempt])).rejects.toThrow(refused);
    await expect(
      sql(
        `insert into decisions (id, attempt_id, team_id, week, decision_key, choice_key, rating, scenario_snapshot, choice_snapshot, xp)
         values ($1, $2, $3, 2, 'd2', 'A', 'strongest', 's', 'c', 30)`,
        [uuid(), bOpenAttempt, B],
      ),
    ).rejects.toThrow(refused);
    await expect(sql(`insert into progression_events (id, team_id, kind, xp, reason) values ($1, $2, 'bonus', 15, 'sneaky')`, [uuid(), B])).rejects.toThrow(refused);
    await expect(sql(`insert into notes (id, team_id, body) values ($1, $2, 'x')`, [uuid(), B])).rejects.toThrow(refused);
    await expect(sql(`insert into lesson_unlocks (id, team_id, week, reason) values ($1, $2, 3, 'x')`, [uuid(), B])).rejects.toThrow(refused);
    await expect(sql(`insert into decision_voids (decision_id, team_id, reason) values ($1, $2, 'sneaky')`, [bDecision, B])).rejects.toThrow(refused);
  });

  it('S5: the ring data for other teams holds identity only', async () => {
    const r = await call('GET', '/api/state', undefined, cookie);
    const s = r.body as AppState;
    noTeamB(r);
    for (const t of s.teams.filter((x) => x.id !== A)) {
      expect(t.progress, `team ${t.id}`).toBeNull();
      expect(Object.keys(t).sort()).toEqual(['characterId', 'characterName', 'departmentId', 'id', 'inSession', 'paletteKey', 'progress', 'pronouns', 'teamName']);
    }
    expect(s.teams.find((t) => t.id === A)!.progress).not.toBeNull();
  });

  it('S6: the scoped views return no Team B rows (and the history and team routes read only them)', async () => {
    for (const v of ['scoped_attempts', 'scoped_decisions', 'scoped_decision_voids', 'scoped_progression_events', 'scoped_notes', 'scoped_lesson_unlocks']) {
      const rows = await sql<{ n: number }>(`select count(*)::int as n from ${v} where team_id <> $1`, [A]);
      expect(rows[0].n, v).toBe(0);
    }
    // Team B's rows are still there underneath, untouched.
    expect((await sql<{ n: number }>('select count(*)::int as n from progression_events where team_id = $1', [B]))[0].n).toBeGreaterThan(5);
  });

  it('S7: the session cannot be ended when signed out (the stage asks for a press-and-hold)', async () => {
    expect((await call('POST', '/api/session/end', {})).status).toBe(401); // signed out
    expect(((await call('GET', '/api/state', undefined, cookie)).body as AppState).session).toMatchObject({ teamId: A });
  });

  it('S8: when the facilitator ends the session, full access returns, and Team B is exactly as it was', async () => {
    expect((await call('POST', '/api/session/end', {}, cookie)).status).toBe(200);
    const r = await call('GET', `/api/teams/${B}/history`, undefined, cookie);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(bHistoryBefore);
    const t = ((await call('GET', `/api/teams/${B}`, undefined, cookie)).body as { team: TeamCard }).team;
    expect(t.progress).toMatchObject({ lessonsApproved: 1, abilities: ['Timekeeper'] });
    expect(t.teamName).toBe('Team Summit');
  });
});
