// Redo and retake (migration 010): a decision voided in a completed lesson is answered again at the
// team's next training session (later questions reopen only if their variant changes), and a whole
// completed lesson can be set aside to be played again and scored afresh, its first run kept as history.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { LESSONS } from '../shared/generated/lessons.js';
import { call, resetDb, setupAndSignIn, sql, uuid, asLegacyRun } from './helpers.js';
import { closePool } from '../server/db.js';
import type { CohortResults, TeamCard, TeamHistory, TeamLessonState } from '../shared/types.js';
import { resultsToHtml } from '../shared/results.js';

afterAll(closePool);

let cookie: string;
const start = (teamId = 1, purpose: 'training' | 'corrections' = 'training') => call('POST', '/api/session/start', { id: uuid(), teamId, purpose }, cookie);
const end = () => call('POST', '/api/session/end', {}, cookie);
const begin = (teamId = 1, week = 1) => call('POST', `/api/teams/${teamId}/attempts`, { id: uuid(), week, replay: false }, cookie);
const lock = (attemptId: string, decisionKey: string, choiceKey: string, id = uuid()) => call('POST', `/api/attempts/${attemptId}/decisions`, { id, decisionKey, choiceKey }, cookie);
const complete = (attemptId: string) => call('POST', `/api/attempts/${attemptId}/complete`, {}, cookie);
const redo = (week: number, teamId = 1) => call('POST', `/api/teams/${teamId}/redo`, { week }, cookie);
const retake = (attemptId: string, reason = 'Half the team was out sick') => call('POST', `/api/attempts/${attemptId}/retake`, { reason }, cookie);
const voidIt = (decisionId: string, reason = 'The team asked to answer it again') => call('POST', `/api/decisions/${decisionId}/void`, { reason }, cookie);
const team = async (id = 1) => ((await call('GET', `/api/teams/${id}`, undefined, cookie)).body as { team: TeamCard }).team;
const history = async (id = 1) => (await call('GET', `/api/teams/${id}/history`, undefined, cookie)).body as TeamHistory;
const state = (r: { body?: unknown }) => r.body as TeamLessonState;
const live = (h: TeamHistory, attemptId: string, key: string) => h.attempts.find((a) => a.id === attemptId)!.decisions.find((d) => d.decisionKey === key && !d.voided)!;

async function play(week: number, picks: string[], teamId = 1) {
  const r = await begin(teamId, week);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const id = state(r).attempt!.id;
  if (picks.length === 3) await asLegacyRun(id); // a run from before four decisions per lesson
  for (const [i, k] of picks.entries()) expect((await lock(id, `d${i + 1}`, k)).status).toBe(200);
  expect((await complete(id)).status).toBe(200);
  return id;
}

describe('redo a voided decision', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });

  it('opens the lesson at the voided question in the next training session and scores the new answer', async () => {
    await start();
    const id = await play(1, ['B', 'D', 'A']); // Week 1 strongest: B D C, so D3 is a miss
    const xpBefore = (await team()).progress!.xp;
    await end();

    // Between sessions, in Admin: the record opened for corrections, D3 voided.
    await start(1, 'corrections');
    expect((await voidIt(live(await history(), id, 'd3').id)).status).toBe(200);
    expect((await history()).attempts[0].redoPending).toEqual(['d3']);
    expect((await team()).progress!.redoWeeks).toEqual([1]);
    expect((await redo(1)).body).toMatchObject({ error: 'corrections_session' }); // no lesson runs there
    await end();

    await start();
    expect((await redo(2)).body).toMatchObject({ error: 'not_redoable' }); // Week 2 not played
    const opened = state(await redo(1));
    expect(opened.attempt).toMatchObject({ id, status: 'completed', redo: ['d3'] });
    expect(opened.attempt!.progress.step).toBe('d3:present');
    expect((await lock(id, 'd1', 'A')).body).toMatchObject({ error: 'attempt_closed' }); // only the voided question
    const r = await lock(id, 'd3', 'C');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await team()).progress).toMatchObject({ xp: xpBefore + 30, redoWeeks: [] });
    const h = await history();
    expect(h.attempts[0].redoPending).toEqual([]);
    // The first answer stays in the history, struck through; the new one counts.
    expect(h.attempts[0].decisions.filter((d) => d.decisionKey === 'd3').map((d) => [d.choiceKey, !!d.voided])).toEqual([
      ['A', true],
      ['C', false],
    ]);
    expect(state(await redo(1)).attempt!.redo).toEqual(['d3']); // same session: opens again on its summary
    await end();
    await start();
    expect((await redo(1)).body).toMatchObject({ error: 'nothing_to_redo' });
  });

  it('reopens a later question only when the new answer changes its variant, and an undo takes the new answer back', async () => {
    await start();
    const id = await play(1, ['A', 'D', 'C']); // D2's variant depends on D1 being A or C
    // A miss, then two strongest moves in a row win the step back: 0 + 30 + 30 + 20 + 30 recovery.
    expect((await team()).progress).toMatchObject({ xp: 110, outcomes: ['miss', 'hit', 'hit'] });
    expect((await voidIt(live(await history(), id, 'd1').id)).status).toBe(200);
    expect(state(await redo(1)).attempt!.redo).toEqual(['d1']);
    const r = state(await lock(id, 'd1', 'B'));
    expect(r.attempt!.redo).toEqual(['d1', 'd2']); // D2 is now a different question
    const h = await history();
    expect(h.attempts[0].decisions.find((d) => d.decisionKey === 'd2')!.voided).toMatchObject({ reason: expect.stringMatching(/^Reopened: Decision 1/) });
    expect(live(h, id, 'd3').choiceKey).toBe('C'); // D3 has no variant on D1: it stays
    expect((await team()).progress!.redoWeeks).toEqual([1]);

    const d2 = uuid();
    expect((await lock(id, 'd2', 'D', d2)).status).toBe(200);
    // Three strongest moves: D1 now earns 30 and the recovery step is no longer owed, so a perfect 110.
    expect((await team()).progress).toMatchObject({ xp: 110, outcomes: ['hit', 'hit', 'hit'], redoWeeks: [] });
    expect((await call('POST', `/api/decisions/${d2}/undo`, {}, cookie)).status).toBe(200);
    const undone = (await team()).progress!;
    expect(undone).toMatchObject({ redoWeeks: [1] });
    expect(undone.xp).toBe(80); // D2's 30 is offset
    expect((await lock(id, 'd2', 'D')).status).toBe(200);
    expect((await team()).progress!.xp).toBe(110);
    // The recovery step no longer owed is offset by a void row, never edited.
    const offset = await sql<{ n: string }>(`select count(*) as n from progression_events v join progression_events r on r.id = v.ref_event_id where v.kind = 'void' and r.kind = 'recovery'`);
    expect(Number(offset[0].n)).toBeGreaterThan(0);
  });

  it('never blocks later weeks, and a redo opens while another lesson waits in progress', async () => {
    await start();
    const id = await play(1, ['B', 'D', 'A']);
    await voidIt(live(await history(), id, 'd3').id);
    const w2 = await begin(1, 2);
    expect(w2.status).toBe(200);
    const w2id = state(w2).attempt!.id;
    expect(state(w2).running).toEqual({ id: w2id, week: 2 });
    await lock(w2id, 'd1', 'C');
    await call('PUT', `/api/attempts/${w2id}/progress`, { progress: { ...state(w2).attempt!.progress, step: 'd2:present' } }, cookie);

    // Week 1's voided question opens while Week 2 waits, saved where it was.
    const opened = await redo(1);
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    expect(state(opened).attempt).toMatchObject({ id, redo: ['d3'] });
    expect(state(opened).running).toEqual({ id: w2id, week: 2 });
    // A refresh shows the lesson worked on last (the redo); asking for Week 2 shows Week 2.
    expect(state(await call('GET', '/api/teams/1/lesson', undefined, cookie)).attempt!.id).toBe(id);
    const waiting = state(await call('GET', `/api/teams/1/lesson?attempt=${w2id}`, undefined, cookie));
    expect(waiting.attempt).toMatchObject({ id: w2id, status: 'active', week: 2 });
    expect(waiting.attempt!.progress.step).toBe('d2:present');
    expect(waiting.decisions.map((d) => d.decisionKey)).toEqual(['d1']);
    // Each answer's reply describes its own lesson.
    const answered = await lock(id, 'd3', 'C');
    expect(state(answered).attempt!.id).toBe(id);
    expect((await team()).progress!.redoWeeks).toEqual([]);
    // Nothing else starts while Week 2 is in progress (not even practice); Week 2 carries on and completes.
    expect((await call('POST', '/api/teams/1/attempts', { id: uuid(), week: 1, replay: true }, cookie)).body).toMatchObject({ error: 'attempt_active' });
    expect(state(await lock(w2id, 'd2', 'A')).attempt!.id).toBe(w2id);
    await lock(w2id, 'd3', 'D');
    await lock(w2id, 'd4', 'B'); // Week 2 is a new run: four decisions, while Week 1's redo was a three-decision lesson
    const done = state(await complete(w2id));
    expect(done.attempt).toMatchObject({ id: w2id, status: 'completed' });
    expect(done.running).toBeNull();
    expect((await team()).progress!.completedWeeks).toEqual([1, 2]);
  });
});

describe('an unfinished practice run never holds anything back', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });
  const practise = async (week: number) => state(await call('POST', '/api/teams/1/attempts', { id: uuid(), week, replay: true }, cookie)).attempt!.id;
  const closed = async (attemptId: string) => (await history()).attempts.find((a) => a.id === attemptId)!;

  it('closes when the team starts a lesson, answers a voided question again, or the week is retaken', async () => {
    await start();
    const w1 = await play(1, ['B', 'D', 'A']);

    // A practice run of Week 1 left open: starting the next lesson closes it.
    const p0 = await practise(1);
    const w2 = await begin(1, 2);
    expect(w2.status, JSON.stringify(w2.body)).toBe(200);
    expect(await closed(p0)).toMatchObject({ status: 'abandoned', abandonReason: 'Practice closed unfinished' });
    // A lesson that counts still has to be finished (or abandoned) first.
    expect((await call('POST', '/api/teams/1/attempts', { id: uuid(), week: 1, replay: true }, cookie)).body).toMatchObject({ error: 'attempt_active' });
    for (const [k, c] of [['d1', 'C'], ['d2', 'A'], ['d3', 'D'], ['d4', 'B']]) await lock(state(w2).attempt!.id, k, c);
    await complete(state(w2).attempt!.id);

    // A practice run of Week 1 left open, then a Week 1 answer voided: answering again closes the practice.
    const p1 = await practise(1);
    await voidIt(live(await history(), w1, 'd3').id);
    expect((await team()).progress).toMatchObject({ redoWeeks: [1], redoQuestions: { 1: 1 } });
    expect(state(await redo(1)).attempt).toMatchObject({ id: w1, redo: ['d3'] });
    expect(await closed(p1)).toMatchObject({ status: 'abandoned', abandonReason: 'Practice closed unfinished' });
    expect((await lock(w1, 'd3', 'C')).status).toBe(200);
    expect((await team()).progress).toMatchObject({ redoWeeks: [], redoQuestions: {} });

    // A practice run of Week 2, then Week 2 retaken: the practice closes with it.
    const p2 = await practise(2);
    expect((await retake(state(w2).attempt!.id)).status).toBe(200);
    expect(await closed(p2)).toMatchObject({ status: 'abandoned', abandonReason: 'Practice closed unfinished' });
    expect((await team()).progress).toMatchObject({ retakenWeeks: [2] });
    // Practice earned nothing, so closing it changes nothing but its status.
    expect((await sql<{ n: string }>(`select count(*) as n from progression_events where attempt_id = any($1::uuid[])`, [[p0, p1, p2]]))[0].n).toBe('0');
  });
});

describe('retake a lesson', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });

  it('sets a completed lesson aside: its earnings stop counting, its answers stay as history, and the new run is scored', async () => {
    await start();
    const first = await play(1, ['B', 'D', 'C']);
    await play(2, ['C', 'A', 'D']);
    const both = (await team()).progress!;
    expect(both.abilities).toHaveLength(2);
    const running = state(await call('POST', '/api/teams/1/attempts', { id: uuid(), week: 2, replay: true }, cookie)).attempt!.id;
    expect((await retake(running)).body).toMatchObject({ error: 'not_retakeable' }); // a running replay: abandon instead
    expect((await retake(first, 'no')).status).toBe(400); // a reason is needed
    await call('POST', `/api/attempts/${running}/abandon`, { reason: 'Out of time today' }, cookie);

    expect((await retake(first)).status).toBe(200);
    expect((await retake(first)).status).toBe(200); // retried: once
    const p = (await team()).progress!;
    expect(p).toMatchObject({ retakenWeeks: [1], completedWeeks: [2], lessonsApproved: 1 });
    expect(p.xp).toBeLessThan(both.xp);
    expect(p.abilities).toHaveLength(1);
    const h = await history();
    const old = h.attempts.find((a) => a.id === first)!;
    expect(old).toMatchObject({ status: 'retaken', retakeReason: 'Half the team was out sick', retakenAt: expect.any(String) });
    expect(old.decisions.every((d) => d.voided?.reason === 'Lesson retaken: Half the team was out sick')).toBe(true);
    // Corrections and voids belong to the new run now.
    expect((await call('POST', '/api/teams/1/corrections', { id: uuid(), xp: 5, traits: {}, reason: 'Late bonus', attemptId: first }, cookie)).status).toBe(409);

    // Later weeks were never locked (where Week 3 is published: the showcase publishes Weeks 1–2 only).
    const week3 = LESSONS.find((l) => l.week === 3)?.status === 'published';
    if (week3) {
      expect((await begin(1, 3)).status).toBe(200);
      await call('POST', `/api/attempts/${state(await call('GET', '/api/teams/1/lesson', undefined, cookie)).attempt!.id}/abandon`, { reason: 'Wrong week opened' }, cookie);
    }
    // Week 1 plays again from the start, as an original, scored afresh.
    const again = await play(1, ['B', 'D', 'C']);
    expect((await team()).progress).toMatchObject({ xp: both.xp, retakenWeeks: [], completedWeeks: [1, 2], lessonsApproved: 2 });
    expect((await history()).attempts.length).toBe(h.attempts.length + (week3 ? 2 : 1)); // the new Week 1 (and the abandoned Week 3)
    expect((await history()).attempts.find((a) => a.id === again)!.kind).toBe('original');
    // The ledger only grew: nothing was edited or deleted.
    await expect(sql(`delete from decisions`)).rejects.toThrow();
    // The results show the first run as retaken (no XP), with its reason, and the new run counted.
    await end();
    const results = (await call('GET', '/api/results', undefined, cookie)).body as CohortResults;
    const week1 = results.teams.find((t) => t.id === 1)!.lessons.filter((l) => l.week === 1);
    expect(week1.map((l) => l.status).sort()).toEqual(['completed', 'retaken']);
    expect(week1.find((l) => l.status === 'retaken')).toMatchObject({ retakeReason: 'Half the team was out sick' });
    expect(resultsToHtml(results)).toContain('Retaken (first run, no longer counted): Half the team was out sick');
  });

  it('is for the facilitator only and needs the team in a session', async () => {
    await start();
    const id = await play(1, ['B', 'D', 'C']);
    await end();
    expect((await retake(id)).status).toBe(409); // no session: open the record for corrections first
    await start(2);
    expect((await retake(id)).status).toBe(403); // not the session team
    await end();
    await start(1, 'corrections');
    expect((await retake(id)).status).toBe(200);
    expect((await team()).progress!.retakenWeeks).toEqual([1]);
  });
});
