import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { call, resetDb, setupAndSignIn, sql, uuid } from './helpers.js';
import { closePool } from '../server/db.js';
import type { TeamLessonState } from '../shared/types.js';
import { LESSONS } from '../shared/generated/lessons.js';

/** Runs fn with Week 3 as a draft (when it has a lesson at all), the way an unpublished week behaves. */
async function withDraftWeek3(fn: () => Promise<void>) {
  const lesson = LESSONS.find((l) => l.week === 3);
  const before = lesson?.status;
  if (lesson) lesson.status = 'draft';
  try {
    await fn();
  } finally {
    if (lesson && before) lesson.status = before;
  }
}

afterAll(closePool);

let cookie: string;
const start = async (teamId: number) => call('POST', '/api/session/start', { id: uuid(), teamId }, cookie);
const end = async () => call('POST', '/api/session/end', {}, cookie);
const begin = async (teamId = 1, week = 1, id = uuid()) => call('POST', `/api/teams/${teamId}/attempts`, { id, week }, cookie);
const lock = async (attemptId: string, decisionKey: string, choiceKey: string, id = uuid()) =>
  call('POST', `/api/attempts/${attemptId}/decisions`, { id, decisionKey, choiceKey }, cookie);
const state = (r: { body?: unknown }) => r.body as TeamLessonState;

describe('lesson attempts', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });

  it('serves lessons only to the signed-in facilitator', async () => {
    expect((await call('GET', '/api/lessons/1')).status).toBe(401);
    const r = await call('GET', '/api/lessons/1', undefined, cookie);
    expect(r.status).toBe(200);
    expect((r.body as { lesson: { title: string } }).lesson.title).toBe('The Saturday Scramble');
    await withDraftWeek3(async () => expect((await call('GET', '/api/lessons/3', undefined, cookie)).status).toBe(404));
  });

  it('needs a session for the team, and refuses unpublished weeks', async () => {
    expect((await begin()).body).toMatchObject({ error: 'no_session' });
    await start(1);
    expect((await begin(2)).status).toBe(403);
    await withDraftWeek3(async () => expect((await begin(1, 3)).body).toMatchObject({ error: 'not_published' }));
  });

  it('plays a lesson end to end: start, save the step, lock three decisions, complete', async () => {
    await start(1);
    const id = uuid();
    const s = state(await begin(1, 1, id));
    expect(s.attempt).toMatchObject({ id, week: 1, kind: 'original', status: 'active', progress: { step: 'intro' } });
    // A retried start returns the same attempt.
    expect(state(await begin(1, 1, id)).attempt!.id).toBe(id);
    expect((await begin(1, 1)).body).toMatchObject({ error: 'attempt_active' });

    const progress = { step: 'd1:present', selected: { d1: 'B' }, revealed: [], exploring: null };
    expect((await call('PUT', `/api/attempts/${id}/progress`, { progress }, cookie)).status).toBe(200);
    expect((await call('PUT', `/api/attempts/${id}/progress`, { progress: { ...progress, step: 'nowhere' } }, cookie)).status).toBe(400);
    expect(state(await call('GET', '/api/teams/1/lesson', undefined, cookie)).attempt!.progress).toEqual(progress);

    expect((await lock(id, 'd2', 'A')).body).toMatchObject({ error: 'out_of_order' });
    const did = uuid();
    const after1 = state(await lock(id, 'd1', 'B', did));
    expect(after1.decisions).toMatchObject([{ decisionKey: 'd1', choiceKey: 'B', rating: 'strongest', xp: 30, traits: { prioritization: 3, composure: 1, communication: 1 } }]);
    expect(state(await lock(id, 'd1', 'B', did)).decisions).toHaveLength(1); // retry: no duplicate
    expect((await lock(id, 'd1', 'A')).body).toMatchObject({ error: 'already_locked' });
    expect((await call('POST', `/api/attempts/${id}/complete`, {}, cookie)).body).toMatchObject({ error: 'decisions_missing' });

    await lock(id, 'd2', 'A');
    await lock(id, 'd3', 'C');
    expect((await call('POST', `/api/attempts/${id}/complete`, {}, cookie)).body).toMatchObject({ error: 'decisions_missing' }); // four decisions now
    await lock(id, 'd4', 'B');
    const done = await call('POST', `/api/attempts/${id}/complete`, {}, cookie);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ attempt: { status: 'completed', decisionCount: 4, approvedAt: expect.any(String) }, proposal: { xp: 80 } }); // B, A, C, B: only the two strongest moves earn
    expect((await call('POST', `/api/attempts/${id}/complete`, {}, cookie)).status).toBe(200); // idempotent

    // Completing records the growth at once (no approval step since 2026-12-08), only once.
    const team = (await call('GET', '/api/teams/1', undefined, cookie)).body as { team: { progress: { xp: number; lessonsCompleted: number } } };
    expect(team.team.progress).toMatchObject({ xp: 80, lessonsCompleted: 1 });
    expect((await begin(1, 1)).body).toMatchObject({ error: 'already_completed' }); // week 1 is done; replay it as practice instead
    const snap = await sql<{ scenario_snapshot: string; choice_snapshot: string }>(`select scenario_snapshot, choice_snapshot from decisions where decision_key = 'd2'`);
    expect(snap[0].scenario_snapshot).toMatch(/^9:40\. Marcus hands over a call/);
    expect(snap[0].scenario_snapshot).not.toContain('emailed again');
  });

  it('records the Decision 2 variant in the snapshot when Decision 1 was C', async () => {
    await start(1);
    const id = state(await begin()).attempt!.id;
    await lock(id, 'd1', 'C');
    await lock(id, 'd2', 'D');
    const snap = await sql<{ scenario_snapshot: string }>(`select scenario_snapshot from decisions where decision_key = 'd2'`);
    expect(snap[0].scenario_snapshot).toMatch(/Meanwhile two weekend clients have emailed again, wondering whether anyone read their first message\.$/);
  });

  it('undo within 5 seconds voids the decision and keeps the original row', async () => {
    await start(1);
    const id = state(await begin()).attempt!.id;
    const did = uuid();
    await lock(id, 'd1', 'C', did);
    const undone = await call('POST', `/api/decisions/${did}/undo`, {}, cookie);
    expect(undone.status).toBe(200);
    expect(state(undone).decisions).toEqual([]);
    expect((await call('POST', `/api/decisions/${did}/undo`, {}, cookie)).status).toBe(200); // retried
    expect(await sql(`select reason from decision_voids`)).toEqual([{ reason: 'Undone within 5 seconds' }]);
    expect(await sql(`select choice_key from decisions`)).toEqual([{ choice_key: 'C' }]);
    // The decision can be locked again with another choice.
    expect(state(await lock(id, 'd1', 'B')).decisions).toMatchObject([{ choiceKey: 'B' }]);
    // Too late to undo.
    const late = uuid();
    await lock(id, 'd2', 'D', late);
    await sql(`alter table decisions disable trigger decisions_add_only`);
    await sql(`update decisions set created_at = now() - interval '2 minutes' where id = $1`, [late]);
    await sql(`alter table decisions enable trigger decisions_add_only`);
    expect((await call('POST', `/api/decisions/${late}/undo`, {}, cookie)).body).toMatchObject({ error: 'undo_expired' });
  });

  it('keeps lessons separate between teams during a session', async () => {
    await start(1);
    const id = state(await begin()).attempt!.id;
    await lock(id, 'd1', 'B');
    await end();
    await start(2);
    // Team 2's session can't read or change team 1's lesson, by request or by attempt id.
    expect((await call('GET', '/api/teams/1/lesson', undefined, cookie)).status).toBe(403);
    expect((await call('PUT', `/api/attempts/${id}/progress`, { progress: { step: 'intro', selected: {}, revealed: [], exploring: null } }, cookie)).status).toBe(403);
    expect((await lock(id, 'd2', 'A')).status).toBe(403);
    expect((await call('POST', `/api/attempts/${id}/complete`, {}, cookie)).status).toBe(403);
    // The database refuses it too, even without the server's checks.
    await expect(sql(`update attempts set progress = '{}' where id = $1`, [id])).rejects.toMatchObject({ code: 'P0002' });
    expect(await sql(`select count(*)::int as n from scoped_decisions`)).toEqual([{ n: 0 }]);
    // Team 2 starts its own Week 1 independently.
    const own = state(await begin(2)).attempt!;
    expect(own.teamId).toBe(2);
    await end();
    // Back with team 1: the lesson resumes where it was.
    await start(1);
    const resumed = state(await call('GET', '/api/teams/1/lesson', undefined, cookie));
    expect(resumed.attempt!.id).toBe(id);
    expect(resumed.decisions).toMatchObject([{ decisionKey: 'd1', choiceKey: 'B' }]);
  });
});
