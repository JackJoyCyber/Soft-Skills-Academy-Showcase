// Finishing a group of teams: the final results (and the report and table made from them), the
// reset for the next group (only after a full download taken since the last change), and starting
// one team over (its earlier run kept under Removed teams).
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { call, resetDb, setupAndSignIn, sql, uuid, asLegacyRun } from './helpers.js';
import { closePool } from '../server/db.js';
import { csvCell, resultsFileName, resultsToCsv, resultsToHtml, teamOnly } from '../shared/results.js';
import type { AppState, BackupStatus, CohortResults, TeamLessonState } from '../shared/types.js';

afterAll(closePool);

let cookie: string;
const start = (teamId: number) => call('POST', '/api/session/start', { id: uuid(), teamId }, cookie);
const end = () => call('POST', '/api/session/end', {}, cookie);
const state = (r: { body?: unknown }) => r.body as TeamLessonState;
const results = async () => (await call('GET', '/api/results', undefined, cookie)).body as CohortResults;
const status = async () => (await call('GET', '/api/backups', undefined, cookie)).body as BackupStatus;
const download = () => call('GET', '/api/export', undefined, cookie);
const reset = (teams: 'keep' | 'defaults') => call('POST', '/api/reset', { teams }, cookie);

async function play(week: number, picks: string[], teamId = 1) {
  const r = await call('POST', `/api/teams/${teamId}/attempts`, { id: uuid(), week, replay: false }, cookie);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const id = state(r).attempt!.id;
  if (picks.length === 3) await asLegacyRun(id); // a run from before four decisions per lesson
  for (const [i, k] of picks.entries()) expect((await call('POST', `/api/attempts/${id}/decisions`, { id: uuid(), decisionKey: `d${i + 1}`, choiceKey: k }, cookie)).status).toBe(200);
  expect((await call('POST', `/api/attempts/${id}/complete`, {}, cookie)).status).toBe(200);
  return id;
}

/** Team 1 completes Week 1 and gets a bonus; team 2's Week 1 was completed by the code before 2026-12-08 (growth not yet added). */
async function playGroup() {
  await start(1);
  const a = await play(1, ['B', 'A', 'C']);
  expect((await call('POST', `/api/attempts/${a}/bonus`, { id: uuid(), xp: 5, traits: {}, reason: 'Great debate about the queue' }, cookie)).status).toBe(200);
  await end();
  await start(2);
  const b = state(await call('POST', '/api/teams/2/attempts', { id: uuid(), week: 1 }, cookie)).attempt!.id;
  for (const [i, k] of ['A', 'D', 'B'].entries()) await call('POST', `/api/attempts/${b}/decisions`, { id: uuid(), decisionKey: `d${i + 1}`, choiceKey: k }, cookie);
  await sql(`update attempts set status = 'completed', completed_at = now() where id = $1`, [b]);
  await end();
}

describe('finishing a group of teams', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });

  it('reports every team: progress, lessons, decisions against the strongest move, awards', async () => {
    await playGroup();
    const r = await results();
    expect(r).toMatchObject({ format: 'ssa-results', sessions: 2, firstSessionAt: expect.any(String) });
    expect(r.teams.map((t) => t.teamName)).toEqual(['Team Harbor', 'Team Summit', 'Team Ember', 'Team Grove', 'Team Comet']);
    const harbor = r.teams[0];
    expect(harbor.progress).toMatchObject({ xp: 85, abilities: ['Timekeeper'], lessonsApproved: 1 });
    expect(harbor.lessons).toHaveLength(1);
    expect(harbor.lessons[0]).toMatchObject({ week: 1, title: 'The Saturday Scramble', status: 'completed', xp: 85, approvedAt: expect.any(String) });
    expect(harbor.lessons[0].decisions.map((d) => [d.choice, d.rating, d.strongest])).toEqual([
      ['B', 'strongest', 'B'],
      ['A', 'almost', 'D'],
      ['C', 'strongest', 'C'],
    ]);
    expect(harbor.lessons[0].awards).toEqual([{ kind: 'bonus', xp: 5, traits: {}, reason: 'Great debate about the queue' }]);
    expect(r.teams[1].progress).toMatchObject({ xp: 0, awaitingApproval: [1] });

    const html = resultsToHtml(r);
    expect(html).toContain('<h1>Soft Skills Academy: final results</h1>');
    expect(html).toContain('The Saturday Scramble');
    expect(html).toContain('Great debate about the queue');
    expect(html).toContain("growth added at the team's next session");
    expect(html).toContain('<td class="n"><span class="muted">pending</span></td>'); // team 2's XP is not shown as 0
    expect(html).not.toMatch(/<script/i);
    const csv = resultsToCsv(r).split('\r\n');
    expect(csv[0]).toMatch(/^Team,Character,Status,Level,XP,Stage,/);
    expect(csv[1]).toMatch(/^Team Harbor,Avery,Active,1,85,New Hire,1,1,1,Timekeeper,2,3,/);
  });

  it("gives one team its own report and table (Admin → Data → Results by team)", async () => {
    await playGroup();
    const r = await results();
    const one = teamOnly(r, 1);
    expect(one).toMatchObject({ team: 'Team Harbor', sessions: 1 });
    expect(one.teams.map((t) => t.id)).toEqual([1]);
    expect(resultsFileName(one, 'html')).toMatch(/^ssa-results-team-harbor-\d{4}-\d{2}-\d{2}\.html$/);
    expect(resultsFileName(r, 'csv')).toMatch(/^ssa-results-\d{4}-\d{2}-\d{2}\.csv$/); // the whole group's name is unchanged
    const html = resultsToHtml(one);
    expect(html).toContain('<h1>Soft Skills Academy: results for Team Harbor</h1>');
    expect(html).toContain('Great debate about the queue');
    expect(html).not.toContain('Team Summit');
    expect(html).not.toContain('By lesson');
    const csv = resultsToCsv(one).trim().split('\r\n');
    expect(csv).toHaveLength(2);
    expect(csv[1]).toMatch(/^Team Harbor,/);
    expect(() => teamOnly(r, 99)).toThrow();
    // Results include every team, so they stay closed during a session, like the export.
    await start(1);
    expect((await call('GET', '/api/results', undefined, cookie)).status).toBe(409);
  });

  it('escapes team names in the report and the table', async () => {
    const base = { characterName: 'Avery', pronouns: { subject: 'she', object: 'her', possessive: 'her' }, paletteKey: 'teal' };
    expect((await call('PUT', '/api/teams/1/identity', { ...base, teamName: 'Team <b>"Harbor", A&B' }, cookie)).status).toBe(200);
    const r = await results();
    expect(resultsToHtml(r)).toContain('Team &lt;b&gt;&quot;Harbor&quot;, A&amp;B');
    expect(resultsToCsv(r)).toContain('"Team <b>""Harbor"", A&B"');
    // A name that a spreadsheet would read as a formula is written as text.
    expect((await call('PUT', '/api/teams/1/identity', { ...base, teamName: '=HYPERLINK("x")' }, cookie)).status).toBe(200);
    expect(resultsToCsv(await results())).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('-5')).toBe("'-5");
    expect(csvCell('@team')).toBe("'@team");
    expect(csvCell(-5)).toBe('-5');
  });

  it('refuses results and a reset during a session', async () => {
    await start(1);
    expect((await call('GET', '/api/results', undefined, cookie)).body).toMatchObject({ error: 'session_active' });
    expect((await reset('keep')).body).toMatchObject({ error: 'session_active' });
  });

  it('resets only after a full download taken since the last change, then the app is empty', async () => {
    await playGroup();
    expect((await status()).resetReady).toBe(false);
    expect((await reset('keep')).body).toMatchObject({ error: 'export_first' });
    expect((await download()).status).toBe(200);
    expect((await status())).toMatchObject({ resetReady: true, lastChangeAt: expect.any(String) });
    // A change after the download needs a new download.
    await start(3);
    await end();
    expect((await reset('keep')).body).toMatchObject({ error: 'export_first' });
    expect((await download()).status).toBe(200);
    // A restore brings back rows with old timestamps, so it needs a download after it too.
    await sql(`insert into data_transfers (kind, rows, sha256) values ('restore', 1, '${'0'.repeat(64)}')`);
    expect((await status()).resetReady).toBe(false);
    expect((await download()).status).toBe(200);

    // Rename a team and remove another (archived: it has history), then reset keeping the teams.
    const base = { characterName: 'Avery', pronouns: { subject: 'she', object: 'her', possessive: 'her' }, paletteKey: 'teal', teamName: 'Team North' };
    expect((await call('PUT', '/api/teams/1/identity', base, cookie)).status).toBe(200);
    expect((await call('POST', '/api/teams/2/remove', {}, cookie)).body).toMatchObject({ outcome: 'archived' });
    const r = await reset('keep');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const s = (r.body as { removedRows: number; state: AppState }).state;
    expect((r.body as { removedRows: number }).removedRows).toBeGreaterThan(10);
    expect(s.teams.map((t) => t.teamName)).toEqual(['Team North', 'Team Ember', 'Team Grove', 'Team Comet']);
    expect(s.archivedTeams).toEqual([]);
    expect(s.teams.every((t) => t.progress!.xp === 0 && t.progress!.lessonsCompleted === 0)).toBe(true);
    for (const t of ['training_sessions', 'lesson_unlocks', 'attempts', 'decisions', 'decision_voids', 'progression_events', 'notes']) {
      expect(await sql(`select count(*)::int as n from ${t}`), t).toEqual([{ n: 0 }]);
    }
    expect(await status()).toMatchObject({ resetReady: true, lastChangeAt: null, lastReset: { kind: 'reset' } });

    // The next group starts normally, and history is add-only again.
    await start(1);
    await play(1, ['B', 'D', 'C']);
    await end();
    await expect(sql('delete from decisions')).rejects.toThrow(/add-only/);
    await expect(sql('delete from attempts')).rejects.toThrow(/cannot be deleted/);
  });

  it('can reset back to the five starting teams, and the download restores the previous group', async () => {
    await playGroup();
    const exported = (await download()).body;
    expect((await call('POST', '/api/teams', { teamName: 'Team Extra', characterName: 'Maya', pronouns: { subject: 'she', object: 'her', possessive: 'her' }, paletteKey: 'slate', characterId: 'maya' }, cookie)).status).toBe(200);
    const r = await reset('defaults');
    expect(r.status).toBe(200);
    expect((r.body as { state: AppState }).state.teams.map((t) => `${t.id} ${t.teamName} ${t.characterId}`)).toEqual([
      '1 Team Harbor avery',
      '2 Team Summit theo',
      '3 Team Ember sam',
      '4 Team Grove elena',
      '5 Team Comet kai',
    ]);
    const back = await call('POST', '/api/import', exported, cookie);
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect((await results()).teams[0].progress).toMatchObject({ xp: 85, abilities: ['Timekeeper'] });
  });

  it('resets an app with no history at all without a download', async () => {
    expect((await status()).resetReady).toBe(true);
    expect((await reset('keep')).status).toBe(200);
  });
});

describe('starting one team over', () => {
  beforeEach(async () => {
    await resetDb();
    cookie = await setupAndSignIn();
  });

  it('keeps the earlier run under Removed teams and puts a fresh copy on the ring', async () => {
    await playGroup();
    expect((await call('POST', '/api/teams/3/restart', {}, cookie)).body).toMatchObject({ error: 'nothing_to_restart' });
    await start(1);
    expect((await call('POST', '/api/teams/1/restart', {}, cookie)).body).toMatchObject({ error: 'session_active' });
    await end();
    const r = await call('POST', '/api/teams/1/restart', {}, cookie);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const { teamId, state: s } = r.body as { teamId: number; state: AppState };
    expect(teamId).toBe(6);
    const fresh = s.teams.find((t) => t.id === 6)!;
    expect(fresh).toMatchObject({ teamName: 'Team Harbor', characterName: 'Avery', characterId: 'avery', paletteKey: 'teal' });
    expect(fresh.progress).toMatchObject({ xp: 0, lessonsCompleted: 0, abilities: [] });
    expect(s.archivedTeams).toMatchObject([{ id: 1, teamName: 'Team Harbor', archivedAt: expect.any(String) }]);
    // The earlier run is in the results, marked removed.
    const res = await results();
    expect(res.teams.find((t) => t.id === 1)).toMatchObject({ removedAt: expect.any(String), progress: { xp: 85 } });
    // The fresh team can play Week 1 again from the start.
    await start(6);
    await play(1, ['B', 'D', 'C'], 6);
    await end();
  });
});
