// Day 4 (approval dropped 2026-12-08): growth at completion, discussion bonus, levels/stages/abilities, voids, abandon,
// order override, replay without XP, and history, including session-team separation.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { LESSONS } from '../shared/generated/lessons.js';
import { call, resetDb, setupAndSignIn, softSkillsOnly, sql, uuid, asLegacyRun } from './helpers.js';
import { closePool } from '../server/db.js';
import type { TeamCard, TeamHistory, TeamLessonState } from '../shared/types.js';

afterAll(closePool);

let cookie: string;
const start = (teamId: number) => call('POST', '/api/session/start', { id: uuid(), teamId }, cookie);
const end = () => call('POST', '/api/session/end', {}, cookie);
const begin = (teamId = 1, week = 1, replay = false) => call('POST', `/api/teams/${teamId}/attempts`, { id: uuid(), week, replay }, cookie);
const lock = (attemptId: string, decisionKey: string, choiceKey: string) => call('POST', `/api/attempts/${attemptId}/decisions`, { id: uuid(), decisionKey, choiceKey }, cookie);
const complete = (attemptId: string) => call('POST', `/api/attempts/${attemptId}/complete`, {}, cookie);
const approve = (attemptId: string, body: unknown = {}) => call('POST', `/api/attempts/${attemptId}/approve`, body, cookie);
const bonus = (attemptId: string, award: unknown, id = uuid()) => call('POST', `/api/attempts/${attemptId}/bonus`, { id, ...(award as object) }, cookie);
/** Marks a lesson completed the way the code before 2026-12-08 did: growth not yet recorded. */
const completeWithoutGrowth = (attemptId: string) => sql(`update attempts set status = 'completed', completed_at = now(), progress = '{"step":"summary"}' where id = $1`, [attemptId]);
const team = async (id = 1) => ((await call('GET', `/api/teams/${id}`, undefined, cookie)).body as { team: TeamCard }).team;
const history = async (id = 1) => (await call('GET', `/api/teams/${id}/history`, undefined, cookie)).body as TeamHistory;
const state = (r: { body?: unknown }) => r.body as TeamLessonState;

/** Plays a whole lesson with the given picks and completes it. Returns the attempt id. */
async function play(week: number, picks: string[], teamId = 1, replay = false) {
  const r = await begin(teamId, week, replay);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const id = state(r).attempt!.id;
  if (picks.length === 3) await asLegacyRun(id); // a run from before four decisions per lesson
  for (const [i, k] of picks.entries()) expect((await lock(id, `d${i + 1}`, k)).status).toBe(200);
  expect((await complete(id)).status).toBe(200);
  return id;
}

describe('growth and progression', () => {
  beforeEach(async () => {
    await resetDb();
    await softSkillsOnly(); // the stage follows the eight lessons alone (Academy Stage 3)
    cookie = await setupAndSignIn();
  });

  it('records the growth as soon as the lesson is completed (Revision 3 worked example, a three-decision run)', async () => {
    await start(1);
    const id = state(await begin()).attempt!.id;
    await asLegacyRun(id);
    for (const [k, c] of [['d1', 'B'], ['d2', 'A'], ['d3', 'C']]) await lock(id, k, c);
    expect((await team()).progress).toMatchObject({ xp: 0, abilities: [], lessonsApproved: 0 }); // nothing before completing
    const r = await complete(id);
    expect(r.status).toBe(200);
    expect(state(r).attempt).toMatchObject({ id, status: 'completed', approvedAt: expect.any(String) }); // summary still shown this session
    const p = (await team()).progress!;
    // B, A, C: strongest, almost there (no points), strongest; + 20 for completing.
    expect(p).toMatchObject({ xp: 80, level: 1, abilities: ['Timekeeper'], awaitingApproval: [], lessonsApproved: 1, stage: 1 });
    // one step behind (the strongest move after the miss is no streak yet): one stage lower is still New
    // Hire, and the look stays a little messy until the team catches up
    expect(p).toMatchObject({ outcomes: ['hit', 'miss', 'hit'], steps: 2, par: 3, rough: true, mess: 1 });
    expect(p.traits).toMatchObject({ prioritization: 15, communication: 15, composure: 12, judgment: 11, empathy: 10 });
    // A retried completion, and an approval queued by an older page, write nothing twice.
    expect((await complete(id)).status).toBe(200);
    expect((await approve(id)).status).toBe(200);
    expect((await team()).progress!.xp).toBe(80);
    const kinds = (await sql<{ kind: string }>('select kind from progression_events order by created_at, kind')).map((e) => e.kind).sort();
    expect(kinds).toEqual(['ability', 'completion', 'decision', 'decision', 'decision', 'focus']);
    // The next lesson can start straight away.
    expect((await begin(1, 2)).status).toBe(200);
  });

  it('records a lesson completed by an older page (no growth yet) when the team next starts a session or a lesson', async () => {
    await start(1);
    const first = state(await begin()).attempt!.id;
    await asLegacyRun(first); // older pages played three decisions
    for (const [k, c] of [['d1', 'B'], ['d2', 'D'], ['d3', 'C']]) await lock(first, k, c);
    await completeWithoutGrowth(first);
    expect((await team()).progress).toMatchObject({ xp: 0, awaitingApproval: [1] });
    expect((await begin(1, 2)).status).toBe(200); // starting the next lesson records it first
    expect((await team()).progress).toMatchObject({ xp: 110, awaitingApproval: [], lessonsApproved: 1 });
    await end();
    // The same when the next session starts.
    await start(2);
    const other = state(await begin(2)).attempt!.id;
    await asLegacyRun(other);
    for (const [k, c] of [['d1', 'A'], ['d2', 'A'], ['d3', 'A']]) await lock(other, k, c);
    await completeWithoutGrowth(other);
    await end();
    expect((await team(2)).progress).toMatchObject({ xp: 0, awaitingApproval: [1] });
    await start(2);
    expect((await team(2)).progress).toMatchObject({ xp: 20, awaitingApproval: [], lessonsApproved: 1 });
    expect((await call('POST', `/api/attempts/${other}/approve`, {}, cookie)).status).toBe(200); // nothing twice
    expect((await team(2)).progress!.xp).toBe(20);
  });

  it('adds a discussion bonus once, within its limits, only from the facilitator, and a retry adds it once', async () => {
    await start(1);
    const notDone = state(await begin()).attempt!.id;
    expect((await bonus(notDone, { xp: 5, traits: {}, reason: 'Great debate' })).body).toMatchObject({ error: 'not_completed' });
    for (const [k, c] of [['d1', 'A'], ['d2', 'A'], ['d3', 'A'], ['d4', 'B']]) await lock(notDone, k, c); // no strongest move: 20 for completing
    await complete(notDone);
    const id = notDone;
    const bad = [
      { xp: 16, traits: {}, reason: 'Great debate' },
      { xp: 5, traits: { empathy: 2, judgment: 1 }, reason: 'Great debate' },
      { xp: 5, traits: {}, reason: '' },
      { xp: 0, traits: { empathy: -1 }, reason: 'Great debate' },
      { xp: 0, traits: {}, reason: 'Nothing at all' },
    ];
    for (const body of bad) expect((await bonus(id, body)).status, JSON.stringify(body)).toBe(400);
    expect((await team()).progress!.xp).toBe(20);
    const write = uuid();
    const award = { xp: 15, traits: { empathy: 1, judgment: 1 }, reason: 'Strong reasoning in the D2 discussion' };
    const r = await bonus(id, award, write);
    expect(r.status).toBe(200);
    expect(state(r).awards).toEqual([{ kind: 'bonus', ...award }]);
    expect((await bonus(id, award, write)).status).toBe(200); // the same write again: added once
    expect((await bonus(id, { xp: 5, traits: {}, reason: 'Another one' })).body).toMatchObject({ error: 'bonus_exists' });
    expect((await team()).progress).toMatchObject({ xp: 20 + 15, rough: true, steps: 0, par: 4 });
    expect((await team()).progress!.traits).toMatchObject({ empathy: 11, judgment: 11 });
  });

  it('still checks a bonus and an adjustment sent with an approval queued by an older page', async () => {
    await start(1);
    const id = state(await begin()).attempt!.id;
    await asLegacyRun(id);
    for (const [k, c] of [['d1', 'A'], ['d2', 'A'], ['d3', 'A']]) await lock(id, k, c);
    await completeWithoutGrowth(id);
    const bad = [
      { bonus: { xp: 16, traits: {}, reason: 'Great debate' } },
      { adjustment: { xp: -31, traits: {}, reason: 'Correction' } },
      { adjustment: { xp: 0, traits: { judgment: 4 }, reason: 'Correction' } },
      { adjustment: { xp: 0, traits: { charisma: 1 }, reason: 'Correction' } },
    ];
    for (const body of bad) expect((await approve(id, body)).status, JSON.stringify(body)).toBe(400);
    const r = await approve(id, {
      bonus: { xp: 15, traits: { empathy: 1, judgment: 1 }, reason: 'Strong reasoning in the D2 discussion' },
      adjustment: { xp: -10, traits: { prioritization: -1 }, reason: 'D1 was locked in by mistake' },
    });
    expect(r.status).toBe(200);
    expect(state(r).awards.map((a) => a.kind)).toEqual(['bonus', 'adjustment']);
    expect((await team()).progress!.xp).toBe(20 + 15 - 10);
  });

  it('reaches the Developing stage after two approved lessons, with both abilities', async () => {
    await start(1);
    await play(1, ['B', 'D', 'C', 'A']); // 140
    expect((await team()).progress).toMatchObject({ xp: 140, level: 2, stage: 1, stageName: 'New Hire' });
    await play(2, ['C', 'A', 'D', 'B']); // 140
    expect((await team()).progress).toMatchObject({ xp: 280, level: 3, stage: 2, stageName: 'Developing', abilities: ['Timekeeper', 'Connector'], lessonsApproved: 2 });
  });
});

describe('growth and setbacks', () => {
  beforeEach(async () => {
    await resetDb();
    await softSkillsOnly(); // the stage follows the eight lessons alone (Academy Stage 3)
    cookie = await setupAndSignIn();
  });

  it('a missed lesson leaves the character rough; a streak in the next lesson wins a step back with a recovery entry', async () => {
    await start(1);
    await play(1, ['A', 'A', 'A']); // three misses: completion only
    expect((await team()).progress).toMatchObject({ xp: 20, rough: true, mess: 3, steps: 0, par: 3, stage: 1 });
    await play(2, ['C', 'A', 'D']); // three strongest moves in a row
    const p = (await team()).progress!;
    // 90 for the strongest moves + 20 completion + 30 for the step won back at two in a row;
    // still two steps behind (four in a row would win back the rest), so two approved lessons still
    // show one stage lower (New Hire, not Developing) and the messy look.
    expect(p).toMatchObject({ xp: 20 + 110 + 30, rough: true, mess: 2, steps: 4, par: 6, stage: 1, stageName: 'New Hire' });
    const kinds = (await history()).attempts.find((a) => a.week === 2)!.events.map((e) => [e.kind, e.xp]);
    expect(kinds).toContainEqual(['recovery', 30]);
  });

  it('with four decisions, a perfect lesson is a full pace streak: every missed step is won back', async () => {
    await start(1);
    await play(1, ['A', 'A', 'A', 'B']); // four misses: completion only
    expect((await team()).progress).toMatchObject({ xp: 20, rough: true, mess: 3, steps: 0, par: 4, stage: 1 });
    await play(2, ['C', 'A', 'D', 'B']); // four strongest moves in a row
    // 120 for the strongest moves + 20 completion; two in a row wins one step (30), four in a row the other three (90).
    expect((await team()).progress).toMatchObject({ xp: 20 + 140 + 120, rough: false, mess: 0, steps: 8, par: 8, stage: 2, stageName: 'Developing' });
    const rec = (await history()).attempts.find((a) => a.week === 2)!.events.filter((e) => e.kind === 'recovery');
    expect(rec.reduce((n, e) => n + e.xp, 0)).toBe(120);
  });

  it('with four decisions, a miss in the middle is won back by the two strongest moves after it', async () => {
    await start(1);
    await play(1, ['B', 'A', 'C', 'A']); // strongest, miss, strongest, strongest
    expect((await team()).progress).toMatchObject({ xp: 90 + 20 + 30, outcomes: ['hit', 'miss', 'hit', 'hit'], steps: 4, par: 4, rough: false, mess: 0 });
  });

  it('never wins the same miss back twice, even after a void', async () => {
    await start(1);
    await play(1, ['C', 'D', 'C']); // miss, then two strongest moves: the step is won back
    expect((await call('GET', '/api/teams/1/lesson', undefined, cookie)).body).toMatchObject({ recoveryXp: 30 });
    expect((await team()).progress).toMatchObject({ xp: 0 + 30 + 30 + 20 + 30, steps: 3, par: 3 });
    const d3 = (await history()).attempts[0].decisions.find((d) => d.decisionKey === 'd3')!;
    // The void breaks the streak, so the step is no longer won back: its recovery row is voided too.
    expect((await call('POST', `/api/decisions/${d3.id}/void`, { reason: 'Team asked to reconsider' }, cookie)).status).toBe(200);
    expect((await team()).progress).toMatchObject({ xp: 30 + 20, steps: 1, par: 2, rough: true });
    await play(2, ['C', 'A', 'D']); // a fresh streak wins the step back once
    expect((await call('GET', '/api/teams/1/lesson', undefined, cookie)).body).toMatchObject({ recoveryXp: 30 });
    const events = (await history()).attempts.flatMap((a) => a.events);
    const recovery = events.filter((e) => e.kind === 'recovery');
    const voided = new Set(events.filter((e) => e.kind === 'void').map((e) => e.refEventId));
    expect(recovery.filter((e) => !voided.has(e.id)).reduce((n, e) => n + e.xp, 0)).toBe(30);
    expect((await team()).progress).toMatchObject({ xp: 50 + 90 + 20 + 30, steps: 5, par: 5 });
  });

  it('a void after approval cuts a two-step recovery to one with a correcting entry', async () => {
    await start(1);
    await play(1, ['A', 'A', 'C']); // miss, miss, strongest
    await play(2, ['C', 'A', 'D']); // three more in a row: four in a row wins back both steps
    expect((await team()).progress).toMatchObject({ xp: 30 + 20 + 90 + 20 + 60, steps: 6, par: 6, rough: false });
    const d3 = (await history()).attempts.find((a) => a.week === 2)!.decisions.find((d) => d.decisionKey === 'd3')!;
    expect((await call('POST', `/api/decisions/${d3.id}/void`, { reason: 'Facilitator misread the vote' }, cookie)).status).toBe(200);
    // Without the last decision the streak is three: one step won back, not two.
    expect((await team()).progress).toMatchObject({ xp: 30 + 20 + 60 + 20 + 30, steps: 4, par: 5 });
    const events = (await history()).attempts.find((a) => a.week === 2)!.events;
    const correction = events.find((e) => e.kind === 'recovery' && e.reason);
    expect(correction).toMatchObject({ xp: 30, reason: 'Recovery recalculated after a void: Facilitator misread the vote' });
    expect(events.filter((e) => e.kind === 'void').map((e) => events.find((x) => x.id === e.refEventId)?.kind).sort()).toEqual(['decision', 'recovery']);
  });

  it('a void after approval that joins a streak writes the step it now wins back', async () => {
    await start(1);
    await play(1, ['A', 'D', 'A']); // miss, strongest, miss
    await play(2, ['C', 'B', 'D']); // strongest, miss, strongest: never two in a row
    expect((await team()).progress).toMatchObject({ xp: 30 + 20 + 60 + 20, steps: 3, par: 6 });
    const d3 = (await history()).attempts.find((a) => a.week === 1)!.decisions.find((d) => d.decisionKey === 'd3')!;
    expect((await call('POST', `/api/decisions/${d3.id}/void`, { reason: 'Recorded the wrong choice' }, cookie)).status).toBe(200);
    // miss, strongest, strongest (two in a row: one step back), miss, strongest
    expect((await team()).progress).toMatchObject({ xp: 130 + 30, steps: 4, par: 5 });
    const rec = (await history()).attempts.find((a) => a.week === 1)!.events.filter((e) => e.kind === 'recovery');
    expect(rec).toMatchObject([{ xp: 30, reason: 'Recovery recalculated after a void: Recorded the wrong choice' }]);
  });

  it('after the upgrade, a void moves recovery only by what it changes, and a replay void changes nothing', async () => {
    await start(1);
    const original = await play(1, ['A', 'D', 'C']); // miss, strongest, strongest: one step won back
    // A lesson approved before recovery existed has no recovery row: remove it to stand in for one.
    await sql(`begin; set local ssa.reset = 'on'; delete from progression_events where kind = 'recovery'; commit`);
    const xp = (await team()).progress!.xp;
    expect(xp).toBe(60 + 20);
    const recovery = async () => (await sql<{ xp: number }>(`select xp from progression_events where kind = 'recovery'`)).map((r) => Number(r.xp));
    // A replay's decisions never count, so voiding one recounts nothing (and pays no old shortfall).
    const replay = await play(1, ['B', 'D', 'C'], 1, true);
    const rd = (await history()).attempts.find((a) => a.id === replay)!.decisions[0];
    expect((await call('POST', `/api/decisions/${rd.id}/void`, { reason: 'Practice pick recorded twice' }, cookie)).status).toBe(200);
    expect(await recovery()).toEqual([]);
    // Voiding the old miss would take the step away, but the team never got it: nothing to pay back.
    const d1 = (await history()).attempts.find((a) => a.id === original)!.decisions.find((d) => d.decisionKey === 'd1')!;
    expect((await call('POST', `/api/decisions/${d1.id}/void`, { reason: 'Recorded the wrong choice' }, cookie)).status).toBe(200);
    expect(await recovery()).toEqual([]);
    expect((await team()).progress).toMatchObject({ xp, mess: 0 });
  });

  it('counts each approved lesson in lesson order, even after a void and re-lock', async () => {
    await start(1);
    const id = state(await begin()).attempt!.id;
    await asLegacyRun(id);
    const d1 = state(await lock(id, 'd1', 'B')).decisions[0].id;
    await lock(id, 'd2', 'D');
    await lock(id, 'd3', 'C');
    expect((await call('POST', `/api/decisions/${d1}/void`, { reason: 'Team changed its mind' }, cookie)).status).toBe(200);
    await lock(id, 'd1', 'A'); // made last, but it is Decision 1: miss, strongest, strongest
    expect((await complete(id)).status).toBe(200);
    expect((await team()).progress).toMatchObject({ steps: 3, par: 3, rough: false, mess: 0, xp: 60 + 20 + 30 });
  });
});

describe('voids, abandon, order override and replay', () => {
  beforeEach(async () => {
    await resetDb();
    await softSkillsOnly(); // the stage follows the eight lessons alone (Academy Stage 3)
    cookie = await setupAndSignIn();
  });

  it('voids a decision during the lesson with a reason, so it can be locked in again', async () => {
    await start(1);
    const id = state(await begin()).attempt!.id;
    const d1 = state(await lock(id, 'd1', 'C')).decisions[0].id;
    expect((await call('POST', `/api/decisions/${d1}/void`, { reason: '' }, cookie)).status).toBe(400);
    const r = await call('POST', `/api/decisions/${d1}/void`, { reason: 'Wrong key pressed' }, cookie);
    expect(state(r).decisions).toEqual([]);
    expect((await call('POST', `/api/decisions/${d1}/void`, { reason: 'Wrong key pressed' }, cookie)).status).toBe(200); // retry
    expect((await call('POST', `/api/decisions/${d1}/void`, { reason: 'Something else' }, cookie)).body).toMatchObject({ error: 'already_voided' });
    expect(state(await lock(id, 'd1', 'B')).decisions).toMatchObject([{ decisionKey: 'd1', choiceKey: 'B' }]);
  });

  it('offsets a decision of a completed lesson with a void entry, and history shows the original and the void', async () => {
    await start(1);
    await play(1, ['B', 'D', 'C']);
    expect((await team()).progress!.xp).toBe(110);
    const h = await history();
    const d3 = h.attempts[0].decisions.find((d) => d.decisionKey === 'd3')!;
    await call('POST', `/api/decisions/${d3.id}/void`, { reason: 'The team asked to redo this one' }, cookie);
    expect((await team()).progress!.xp).toBe(80);
    const after = await history();
    expect(after.attempts[0].decisions.find((d) => d.id === d3.id)!.voided).toMatchObject({ reason: 'The team asked to redo this one' });
    const voidEvent = after.attempts[0].events.find((e) => e.kind === 'void')!;
    expect(voidEvent).toMatchObject({ reason: 'The team asked to redo this one' });
    expect(after.attempts[0].events.find((e) => e.id === voidEvent.refEventId)).toMatchObject({ kind: 'decision', decisionId: d3.id, xp: 30 });
    // History rows can never be edited or deleted.
    await expect(sql(`update progression_events set xp = 0`)).rejects.toThrow(/add-only/);
  });

  it('abandons a lesson still running with a reason: nothing is awarded and the week opens again', async () => {
    await start(1);
    const id = state(await begin()).attempt!.id;
    for (const [k, c] of [['d1', 'B'], ['d2', 'D']]) await lock(id, k, c);
    expect((await call('POST', `/api/attempts/${id}/abandon`, {}, cookie)).status).toBe(400);
    expect((await call('POST', `/api/attempts/${id}/abandon`, { reason: 'Ran out of time; replaying next week' }, cookie)).status).toBe(200);
    expect((await team()).progress).toMatchObject({ xp: 0, completedWeeks: [], awaitingApproval: [] });
    expect((await begin(1, 1)).status).toBe(200);
    const fresh = state(await call('GET', '/api/teams/1/lesson', undefined, cookie)).attempt!.id;
    expect(fresh).not.toBe(id);
  });

  it('refuses to abandon a completed lesson', async () => {
    await start(1);
    const id = await play(1, ['B', 'D', 'C']);
    expect((await call('POST', `/api/attempts/${id}/abandon`, { reason: 'Changed my mind' }, cookie)).body).toMatchObject({ error: 'already_approved' });
  });

  it('opens a week early only with a reason, then lets it start out of order', async () => {
    await start(1);
    expect((await begin(1, 2)).body).toMatchObject({ error: 'out_of_order' });
    expect((await call('POST', '/api/teams/1/unlocks', { week: 2 }, cookie)).status).toBe(400);
    expect((await call('POST', '/api/teams/1/unlocks', { week: 9, reason: 'Team asked' }, cookie)).status).toBe(400); // eight weeks only
    // An unpublished week can't be opened early (Week 3 is made a draft for this check when it has a lesson).
    const week3 = LESSONS.find((l) => l.week === 3);
    if (week3) week3.status = 'draft';
    try {
      expect((await call('POST', '/api/teams/1/unlocks', { week: 3, reason: 'Team asked' }, cookie)).body).toMatchObject({ error: 'not_published' });
    } finally {
      if (week3) week3.status = 'published';
    }
    expect((await call('POST', '/api/teams/1/unlocks', { week: 2, reason: 'Team missed Week 1; catching up later' }, cookie)).status).toBe(200);
    expect((await call('POST', '/api/teams/1/unlocks', { week: 2, reason: 'Again' }, cookie)).status).toBe(200); // no duplicate
    expect((await team()).progress!.unlockedWeeks).toEqual([2]);
    expect((await begin(1, 2)).status).toBe(200);
    expect((await history()).unlocks).toMatchObject([{ week: 2, reason: 'Team missed Week 1; catching up later' }]);
  });

  it('replays a completed lesson as practice: no XP, completion, focus or ability again, only an optional bonus', async () => {
    await start(1);
    expect((await begin(1, 1, true)).body).toMatchObject({ error: 'not_completed' });
    await play(1, ['A', 'A', 'A']); // 20: completion only
    const replay = await play(1, ['B', 'D', 'C'], 1, true);
    expect(state(await call('GET', '/api/teams/1/lesson', undefined, cookie)).attempt).toMatchObject({ id: replay, kind: 'replay', status: 'completed' });
    expect((await bonus(replay, { xp: 10, traits: { composure: 1 }, reason: 'Much stronger second time' })).status).toBe(200);
    const p = (await team()).progress!;
    expect(p).toMatchObject({ xp: 30, abilities: ['Timekeeper'], lessonsCompleted: 1, completedWeeks: [1] });
    expect(p).toMatchObject({ rough: true, steps: 0 }); // a replay is practice: it doesn't change the character either
    const h = await history();
    expect(h.attempts.map((a) => a.kind)).toEqual(['replay', 'original']);
    expect(h.attempts[0].events.map((e) => e.kind)).toEqual(['bonus']);
    expect(h.attempts[0].decisions).toHaveLength(3);
  });

  it('keeps history and every new write to the session team', async () => {
    await start(1);
    await play(1, ['B', 'D', 'C']);
    await end();
    await start(2);
    expect((await call('GET', '/api/teams/1/history', undefined, cookie)).status).toBe(403);
    expect((await call('POST', '/api/teams/1/unlocks', { week: 2, reason: 'Not allowed' }, cookie)).status).toBe(403);
    const t1 = await sql<{ id: string }>(`select id from decisions where team_id = 1 limit 1`);
    expect((await call('POST', `/api/decisions/${t1[0].id}/void`, { reason: 'Not allowed' }, cookie)).status).toBe(403);
    const a1 = await sql<{ id: string }>(`select id from attempts where team_id = 1 limit 1`);
    expect((await bonus(a1[0].id, { xp: 5, traits: {}, reason: 'Not allowed' })).status).toBe(403);
    expect((await history(2)).attempts).toEqual([]);
    // Between sessions the facilitator can read any team's history, but not change it.
    await end();
    expect((await history(1)).attempts).toHaveLength(1);
    expect((await call('POST', '/api/teams/1/unlocks', { week: 2, reason: 'No session' }, cookie)).body).toMatchObject({ error: 'no_session' });
  });
});
