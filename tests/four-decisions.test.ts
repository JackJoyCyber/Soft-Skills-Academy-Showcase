// Four decisions per lesson (migration 011, 2026-12-09): runs started before keep their three decisions and
// their scores; new runs and retakes play four. History, redo, retake, results and the CSV work for both.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { call, resetDb, setupAndSignIn, sql, uuid, asLegacyRun } from './helpers.js';
import { closePool } from '../server/db.js';
import type { CohortResults, TeamCard, TeamHistory, TeamLessonState } from '../shared/types.js';
import { resultsToCsv, resultsToHtml } from '../shared/results.js';
import { LESSONS } from '../shared/generated/lessons.js';
import { lessonWithDecisions } from '../shared/lessons.js';

const week1 = LESSONS.find((l) => l.week === 1)!;

afterAll(closePool);

let cookie: string;
const start = () => call('POST', '/api/session/start', { id: uuid(), teamId: 1 }, cookie);
const end = () => call('POST', '/api/session/end', {}, cookie);
const begin = (week: number) => call('POST', '/api/teams/1/attempts', { id: uuid(), week, replay: false }, cookie);
const lock = (attemptId: string, decisionKey: string, choiceKey: string) => call('POST', `/api/attempts/${attemptId}/decisions`, { id: uuid(), decisionKey, choiceKey }, cookie);
const complete = (attemptId: string) => call('POST', `/api/attempts/${attemptId}/complete`, {}, cookie);
const team = async () => ((await call('GET', '/api/teams/1', undefined, cookie)).body as { team: TeamCard }).team;
const history = async () => (await call('GET', '/api/teams/1/history', undefined, cookie)).body as TeamHistory;
const state = (r: { body?: unknown }) => r.body as TeamLessonState;
const live = (h: TeamHistory, attemptId: string, key: string) => h.attempts.find((a) => a.id === attemptId)!.decisions.find((d) => d.decisionKey === key && !d.voided)!;

async function play(week: number, picks: string[]) {
  const r = await begin(week);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const id = state(r).attempt!.id;
  if (picks.length === 3) await asLegacyRun(id);
  for (const [i, k] of picks.entries()) expect((await lock(id, `d${i + 1}`, k)).status).toBe(200);
  expect((await complete(id)).status).toBe(200);
  return id;
}

describe('a history with three-decision and four-decision lessons', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });

  it('new runs play four decisions; a run from before keeps three, its score and its maximum', async () => {
    await start();
    const fresh = state(await begin(1));
    expect(fresh.attempt).toMatchObject({ decisionCount: 4 });
    // The browser shows each run the lesson it plays (lessonWithDecisions in the lesson store).
    const four = lessonWithDecisions(week1, fresh.attempt!.decisionCount);
    expect(four.decisions.map((d) => d.key)).toEqual(['d1', 'd2', 'd3', 'd4']);
    expect(four.timing.map((t) => t.segment)).toContain('Decision 4');
    // A run from before four decisions: Decision 4 is not part of it, and it completes with three.
    await asLegacyRun(fresh.attempt!.id);
    const legacy = state(await call('GET', '/api/teams/1/lesson', undefined, cookie));
    expect(legacy.attempt).toMatchObject({ decisionCount: 3 });
    const three = lessonWithDecisions(week1, legacy.attempt!.decisionCount);
    expect(three.decisions.map((d) => d.key)).toEqual(['d1', 'd2', 'd3']);
    expect(three.timing.map((t) => t.segment)).not.toContain('Decision 4');
    expect(three.timing.reduce((n, t) => n + t.minutes, 0)).toBe(25 - 3.5); // the plan without Decision 4
    for (const [k, c] of [['d1', 'B'], ['d2', 'D'], ['d3', 'C']]) await lock(fresh.attempt!.id, k, c);
    expect((await lock(fresh.attempt!.id, 'd4', 'A')).status).toBe(400); // no Decision 4 in a three-decision run
    expect((await complete(fresh.attempt!.id)).status).toBe(200);
    const w2 = await play(2, ['C', 'A', 'D', 'B']);
    expect((await team()).progress).toMatchObject({ xp: 110 + 140, lessonsApproved: 2, steps: 7, par: 7 });

    const h = await history();
    const old = h.attempts.find((a) => a.week === 1)!;
    const now = h.attempts.find((a) => a.id === w2)!;
    expect(old).toMatchObject({ decisionCount: 3 });
    expect(now).toMatchObject({ decisionCount: 4 });
    expect(old.earnings!.max.xp).toBe(3 * 30 + 20 + 15);
    expect(now.earnings!.max.xp).toBe(4 * 30 + 20 + 15);
    expect(old.decisions).toHaveLength(3);
    expect(now.decisions).toHaveLength(4);
  });

  it('a voided answer is answered again in an old three-decision lesson and in a new four-decision one', async () => {
    await start();
    const w1 = await play(1, ['B', 'D', 'C']); // from before: three decisions
    const w2 = await play(2, ['C', 'A', 'D', 'B']);
    await call('POST', `/api/decisions/${live(await history(), w1, 'd3').id}/void`, { reason: 'Answer it again' }, cookie);
    await call('POST', `/api/decisions/${live(await history(), w2, 'd4').id}/void`, { reason: 'Answer it again' }, cookie);
    expect((await team()).progress).toMatchObject({ redoWeeks: [1, 2], redoQuestions: { 1: 1, 2: 1 } });

    const r1 = state(await call('POST', '/api/teams/1/redo', { week: 1 }, cookie));
    expect(r1.attempt).toMatchObject({ id: w1, redo: ['d3'], decisionCount: 3 });
    expect((await lock(w1, 'd4', 'A')).status).not.toBe(200); // the old run has no Decision 4
    expect((await lock(w1, 'd3', 'C')).status).toBe(200);
    const r2 = state(await call('POST', '/api/teams/1/redo', { week: 2 }, cookie));
    expect(r2.attempt).toMatchObject({ id: w2, redo: ['d4'], decisionCount: 4 });
    expect((await lock(w2, 'd4', 'B')).status).toBe(200);
    expect((await team()).progress).toMatchObject({ redoWeeks: [], xp: 110 + 140 });
  });

  it('a retake of an old three-decision lesson is played with four', async () => {
    await start();
    const w1 = await play(1, ['B', 'D', 'C']);
    expect((await call('POST', `/api/attempts/${w1}/retake`, { reason: 'Play it with the new Decision 4' }, cookie)).status).toBe(200);
    const again = state(await begin(1));
    expect(again.attempt).toMatchObject({ decisionCount: 4 });
    for (const [k, c] of [['d1', 'B'], ['d2', 'D'], ['d3', 'C'], ['d4', 'A']]) await lock(again.attempt!.id, k, c);
    expect((await complete(again.attempt!.id)).status).toBe(200);
    expect((await team()).progress).toMatchObject({ xp: 140, lessonsApproved: 1 });
  });

  it('results, the report and the table show three decisions for an old lesson and four for a new one', async () => {
    await start();
    await play(1, ['B', 'D', 'C']);
    await play(2, ['C', 'A', 'D', 'B']);
    await end();
    const results = (await call('GET', '/api/results', undefined, cookie)).body as CohortResults;
    const t1 = results.teams.find((t) => t.id === 1)!;
    const [l1, l2] = [1, 2].map((w) => t1.lessons.find((l) => l.week === w)!);
    expect(l1).toMatchObject({ decisionCount: 3, xp: 110 });
    expect(l2).toMatchObject({ decisionCount: 4, xp: 140 });
    expect(l1.decisions.map((d) => d.key)).toEqual(['d1', 'd2', 'd3']);
    expect(l2.decisions.map((d) => d.key)).toEqual(['d1', 'd2', 'd3', 'd4']);
    const html = resultsToHtml(results);
    expect(html).toContain('3 decisions (played before lessons had four)');
    expect(html.match(/played before lessons had four/g)).toHaveLength(1);
    expect(html).not.toMatch(/undefined|NaN/);
    const csv = resultsToCsv(results).split('\r\n');
    const head = csv[0].split(',');
    const row = csv.find((l) => l.startsWith(t1.teamName))!.split(',');
    expect(row[head.indexOf('Strongest moves')]).toBe('7');
    expect(row[head.indexOf('Decisions')]).toBe('7');
    // A file from before 011 has no decisionCount: still no gaps.
    const older: CohortResults = { ...results, teams: results.teams.map((t) => ({ ...t, lessons: t.lessons.map(({ decisionCount: _, ...l }) => l) })) };
    expect(resultsToHtml(older)).not.toMatch(/undefined|NaN|played before/);
    expect(Number((await sql<{ n: string }>('select count(*) as n from attempts where decision_count is null'))[0].n)).toBe(1);
  });
});
