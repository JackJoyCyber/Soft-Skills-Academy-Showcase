// Deleting runs that no longer count (practice, abandoned, retaken first runs): between sessions, after a
// full download, and only when deleting changes nothing that counts. Team totals stay exactly the same.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { call, resetDb, setupAndSignIn, sql, uuid, asLegacyRun } from './helpers.js';
import { closePool } from '../server/db.js';
import type { CohortResults, TeamCard, TeamHistory, TeamLessonState } from '../shared/types.js';

afterAll(closePool);

let cookie: string;
const start = () => call('POST', '/api/session/start', { id: uuid(), teamId: 1, purpose: 'training' }, cookie);
const end = () => call('POST', '/api/session/end', {}, cookie);
const begin = (week: number, replay = false) => call('POST', '/api/teams/1/attempts', { id: uuid(), week, replay }, cookie);
const lock = (attemptId: string, decisionKey: string, choiceKey: string) => call('POST', `/api/attempts/${attemptId}/decisions`, { id: uuid(), decisionKey, choiceKey }, cookie);
const complete = (attemptId: string) => call('POST', `/api/attempts/${attemptId}/complete`, {}, cookie);
const state = (r: { body?: unknown }) => r.body as TeamLessonState;
const history = async () => (await call('GET', '/api/teams/1/history', undefined, cookie)).body as TeamHistory;
const team = async () => ((await call('GET', '/api/teams/1', undefined, cookie)).body as { team: TeamCard }).team;
const del = (ids: string[]) => call('POST', '/api/teams/1/runs/delete', { ids }, cookie);
const download = () => call('GET', '/api/export', undefined, cookie);

async function play(week: number, picks: string[], replay = false) {
  const id = state(await begin(week, replay)).attempt!.id;
  if (picks.length === 3) await asLegacyRun(id); // a run from before four decisions per lesson
  for (const [i, k] of picks.entries()) expect((await lock(id, `d${i + 1}`, k)).status).toBe(200);
  expect((await complete(id)).status).toBe(200);
  return id;
}

describe('deleting runs that no longer count', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });

  it('deletes practice, abandoned and retaken first runs and leaves the team’s totals exactly as they were', async () => {
    await start();
    const w1 = await play(1, ['B', 'D', 'A']); // Week 1 strongest: B D C
    const practice = await play(1, ['A', 'A', 'A'], true);
    const practiceWithBonus = await play(1, ['B', 'D', 'C'], true);
    expect((await call('POST', `/api/attempts/${practiceWithBonus}/bonus`, { id: uuid(), xp: 5, traits: {}, reason: 'Great discussion' }, cookie)).status).toBe(200);
    const w2 = state(await begin(2)).attempt!.id;
    await lock(w2, 'd1', 'A');
    expect((await call('POST', `/api/attempts/${w2}/abandon`, { reason: 'Ran out of time' }, cookie)).status).toBe(200);
    expect((await call('POST', `/api/attempts/${w1}/retake`, { reason: 'Half the team was out' }, cookie)).status).toBe(200);

    let h = await history();
    const removable = (id: string) => h.attempts.find((a) => a.id === id)!.removable;
    expect(removable(practice)).toBe(true);
    expect(removable(w2)).toBe(true);
    expect(removable(practiceWithBonus)).toBe(false); // its bonus still counts
    expect(removable(w1)).toBe(false); // retaken, but its new run isn't completed yet

    const again = await play(1, ['B', 'D', 'C']);
    h = await history();
    expect(removable(w1)).toBe(true);
    expect(removable(again)).toBe(false); // the run that counts

    expect((await del([practice]))).toMatchObject({ status: 409, body: { error: 'session_active' } });
    await end();
    expect((await del([practice])).body).toMatchObject({ error: 'export_first' });
    expect((await download()).status).toBe(200);
    expect((await del([again])).body).toMatchObject({ error: 'not_removable' });
    expect((await del([practiceWithBonus])).body).toMatchObject({ error: 'not_removable' });
    expect((await call('POST', '/api/teams/2/runs/delete', { ids: [practice] }, cookie)).body).toMatchObject({ error: 'no_attempt' });

    const before = (await team()).progress!;
    const resultsBefore = ((await call('GET', '/api/results', undefined, cookie)).body as CohortResults).teams.find((t) => t.id === 1)!;
    const r = await del([practice, w2, w1]);
    expect(r.body).toEqual({ deleted: 3 });
    const after = (await team()).progress!;
    expect(after).toEqual(before);
    const left = (await history()).attempts.map((a) => a.id).sort();
    expect(left).toEqual([again, practiceWithBonus].sort());
    const resultsAfter = ((await call('GET', '/api/results', undefined, cookie)).body as CohortResults).teams.find((t) => t.id === 1)!;
    expect(resultsAfter.progress).toEqual(resultsBefore.progress);
    expect(resultsAfter.sessions).toBe(resultsBefore.sessions);
    // Nothing of theirs is left behind, and nothing else went.
    for (const t of ['decisions', 'progression_events']) {
      const n = await sql<{ n: string }>(`select count(*) as n from ${t} where attempt_id = any($1::uuid[])`, [[practice, w2, w1]]);
      expect(Number(n[0].n), t).toBe(0);
    }
    // Deleting needs no new download until history changes again; a second delete of the same runs finds nothing.
    expect((await del([practice])).body).toMatchObject({ error: 'no_attempt' });
    // History stays add-only outside a deletion.
    await expect(sql(`delete from attempts where id = $1`, [again])).rejects.toThrow(/cannot be deleted/);
  });
});
