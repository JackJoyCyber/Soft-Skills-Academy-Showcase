// Finishing a group of teams, and starting one team over. Between sessions only.
//
// - GET  /api/results          the final results of every team (active and removed) as one object;
//                              the browser turns it into a printable report and a spreadsheet table.
// - POST /api/reset            clears all learning history and removed teams so the app is empty for
//                              the next group. Allowed only after a full export was downloaded since
//                              the last saved change (nothing is lost: that file restores it all).
//                              { teams: 'keep' } keeps the current teams' names and looks;
//                              { teams: 'defaults' } goes back to the five starting teams.
// - POST /api/teams/:id/restart  the team's history moves to Removed teams (kept, can be brought
//                              back) and a fresh copy with the same name and look takes its place.
import { z } from 'zod';
import { getPool, query, tx, type Db } from './db.js';
import { HttpError, type ApiRequest, type ApiResult } from './http.js';
import { assertNoActiveSession, getActiveSession, parseTeamId } from './scope.js';
import { getState } from './handlers.js';
import { HAS_HISTORY, loadProgress, toIdentity } from './teams.js';
import { defaultDepartment, loadAcademy } from './academy.js';
import { loadSeatsAdmin } from './seats.js';
import { CONTENT, CONTENT_VERSION } from '../shared/generated/content.js';
import { LESSONS } from '../shared/generated/lessons.js';
import { LEGACY_DECISIONS } from '../shared/constants.js';
import { MAX_TEAM_ID } from '../shared/constants.js';
import { isCorrection } from '../shared/progression.js';
import type { AttemptStatus, CohortResults, ResultsLesson, ResultsTeam } from '../shared/types.js';

/** Every table that holds learning history, children first (the order a reset deletes them in). */
const HISTORY_DELETE_ORDER = ['seat_answers', 'seat_runs', 'module_answers', 'module_runs', 'notes', 'decision_voids', 'progression_events', 'decisions', 'attempts', 'lesson_unlocks', 'training_sessions'];

/** The five starting teams (the same as migration 001). */
const DEFAULT_TEAMS = [
  [1, 'Team Harbor', 'Avery', 'avery', 'she', 'her', 'her', 'teal'],
  [2, 'Team Summit', 'Theo', 'theo', 'he', 'him', 'his', 'mustard'],
  [3, 'Team Ember', 'Sam', 'sam', 'they', 'them', 'their', 'coral'],
  [4, 'Team Grove', 'Elena', 'elena', 'she', 'her', 'her', 'plum'],
  [5, 'Team Comet', 'Kai', 'kai', 'he', 'him', 'his', 'cobalt'],
] as const;

/** When learning history last changed (any team), or null if there is none. */
export async function lastHistoryChange(db: Db): Promise<Date | null> {
  const r = await query<{ at: Date | null }>(
    db,
    `select greatest(
       (select max(greatest(started_at, coalesce(ended_at, started_at))) from training_sessions),
       (select max(created_at) from lesson_unlocks),
       (select max(updated_at) from attempts),
       (select max(created_at) from decisions),
       (select max(created_at) from decision_voids),
       (select max(created_at) from progression_events),
       (select max(created_at) from notes),
       (select max(updated_at) from module_runs),
       (select max(created_at) from module_answers),
       -- solo play (Academy Stage 4): a run started, finished or closed, or an answer given (not each page turned)
       (select max(greatest(started_at, coalesce(completed_at, started_at), coalesce(closed_at, started_at))) from seat_runs),
       (select max(created_at) from seat_answers),
       -- a restore brings back rows with their old timestamps, so it counts as a change itself
       (select max(r.at) from data_transfers r where r.kind = 'restore'
          and r.at > coalesce((select max(x.at) from data_transfers x where x.kind = 'reset'), '-infinity'))) as at`,
  );
  return r[0].at;
}

/** Refuses (409 export_first) unless a full download was taken at or after the last history change; returns that download. */
export async function assertFreshDownload(c: Db, message: string): Promise<{ at: Date; sha256: string } | null> {
  const changed = await lastHistoryChange(c);
  const dl = await query<{ at: Date; sha256: string }>(c, `select at, sha256 from data_transfers where kind = 'download' order by at desc limit 1`);
  if (changed && (!dl.length || dl[0].at < changed)) throw new HttpError(409, 'export_first', message);
  return dl[0] ?? null;
}

// ---------------------------------------------------------------------------
// Final results
// ---------------------------------------------------------------------------
export async function buildResults(db: Db): Promise<CohortResults> {
  const teams = await query<Parameters<typeof toIdentity>[0] & { archived_at: Date | null }>(db, `select * from teams t where t.archived_at is null or ${HAS_HISTORY('t')} order by archived_at nulls first, id`); // a removed team with no history has no results
  const ids = teams.map((t) => Number(t.id));
  const progress = await loadProgress(db, ids);
  // Sessions opened only to correct a record are not training sessions.
  const sessions = await query<{ team_id: number; started_at: Date; ended_at: Date | null }>(db, `select team_id, started_at, ended_at from training_sessions where purpose = 'training' order by started_at`);
  const attempts = await query<{
    id: string;
    team_id: number;
    week: number;
    kind: 'original' | 'replay';
    status: AttemptStatus;
    started_at: Date;
    completed_at: Date | null;
    approved_at: Date | null;
    abandon_reason: string | null;
    retake_reason: string | null;
    decision_count: number | null;
  }>(db, 'select id, team_id, week, kind, status, started_at, completed_at, approved_at, abandon_reason, retake_reason, decision_count from scoped_attempts order by started_at');
  const decisions = await query<{ id: string; attempt_id: string; decision_key: string; choice_key: string; rating: string; xp: number; void_reason: string | null }>(
    db,
    `select d.id, d.attempt_id, d.decision_key, d.choice_key, d.rating, d.xp, v.reason as void_reason
       from scoped_decisions d left join scoped_decision_voids v on v.decision_id = d.id order by d.created_at, d.id`,
  );
  const events = await query<{ id: string; team_id: number; attempt_id: string | null; kind: string; xp: number; traits: Record<string, number>; reason: string | null; ref_event_id: string | null; created_at: Date }>(
    db,
    'select id, team_id, attempt_id, kind, xp, traits, reason, ref_event_id, created_at from scoped_progression_events order by created_at, id',
  );
  const unlocks = await query<{ team_id: number; week: number; reason: string | null }>(db, 'select team_id, week, reason from scoped_lesson_unlocks order by week');
  const voidedEvents = new Set(events.filter((e) => e.kind === 'void' && e.ref_event_id).map((e) => e.ref_event_id as string));

  const lessonOf = (week: number) => LESSONS.find((l) => l.week === week);
  const seats = await loadSeatsAdmin(db);
  const out: ResultsTeam[] = [];
  for (const t of teams) {
    const id = Number(t.id);
    const p = progress.get(id);
    if (!p) continue; // only happens during a session, which the endpoint refuses
    const lessons = attempts
      .filter((a) => Number(a.team_id) === id)
      .map((a): ResultsLesson => {
        const lesson = lessonOf(Number(a.week));
        const mine = events.filter((e) => e.attempt_id === a.id && !isCorrection(e)); // corrections are listed on their own
        return {
          week: Number(a.week),
          title: lesson?.title ?? `Week ${a.week}`,
          kind: a.kind,
          status: a.status,
          startedAt: a.started_at.toISOString(),
          completedAt: a.completed_at?.toISOString() ?? null,
          approvedAt: a.approved_at?.toISOString() ?? null,
          abandonReason: a.abandon_reason,
          retakeReason: a.retake_reason,
          xp: mine.filter((e) => e.kind !== 'void' && !voidedEvents.has(e.id)).reduce((n, e) => n + e.xp, 0),
          decisionCount: a.decision_count == null ? LEGACY_DECISIONS : Number(a.decision_count),
          decisions: decisions
            .filter((d) => d.attempt_id === a.id)
            .map((d) => {
              const def = lesson?.decisions.find((x) => x.key === d.decision_key);
              return {
                key: d.decision_key,
                title: def?.title ?? d.decision_key,
                choice: d.choice_key,
                rating: d.rating,
                strongest: def?.choices.find((c) => c.rating === 'strongest')?.key ?? null,
                xp: d.void_reason ? 0 : d.xp,
                voidReason: d.void_reason,
              };
            }),
          awards: mine
            .filter((e) => (e.kind === 'bonus' || e.kind === 'adjustment') && !voidedEvents.has(e.id))
            .map((e) => ({ kind: e.kind as 'bonus' | 'adjustment', xp: e.xp, traits: e.traits, reason: e.reason ?? '' })),
        };
      });
    out.push({
      id,
      teamName: t.team_name,
      characterName: t.character_name,
      removedAt: t.archived_at?.toISOString() ?? null,
      progress: p,
      sessions: sessions.filter((s) => Number(s.team_id) === id).length,
      lessons,
      openedEarly: unlocks.filter((u) => Number(u.team_id) === id).map((u) => ({ week: Number(u.week), reason: u.reason })),
      seats: seats
        .filter((s) => s.teamId === id)
        .map((s) => {
          const scores = s.progress.courses.flatMap((c) => c.modules.map((m) => m.score).filter((x): x is { right: number; total: number } => !!x));
          return {
            handle: s.handle,
            removedAt: s.removedAt,
            xp: s.progress.xp,
            level: s.progress.level,
            stageName: s.progress.stageName,
            done: s.progress.overall.done,
            total: s.progress.overall.total,
            right: scores.reduce((n, x) => n + x.right, 0),
            answered: scores.reduce((n, x) => n + x.total, 0),
            signatures: s.progress.signatures.map((x) => x.name),
          };
        }),
      corrections: events
        .filter((e) => Number(e.team_id) === id && isCorrection(e) && !voidedEvents.has(e.id)) // a retake offsets its lesson's corrections
        .map((e) => {
          const week = e.attempt_id ? attempts.find((a) => a.id === e.attempt_id)?.week : undefined;
          return { id: e.id, xp: e.xp, traits: e.traits, reason: e.reason ?? '', at: e.created_at.toISOString(), attemptId: e.attempt_id, week: week ? Number(week) : null };
        }),
    });
  }
  return {
    format: 'ssa-results',
    generatedAt: new Date().toISOString(),
    contentVersion: CONTENT_VERSION,
    firstSessionAt: sessions[0]?.started_at.toISOString() ?? null,
    lastSessionAt: sessions.length ? new Date(Math.max(...sessions.map((s) => (s.ended_at ?? s.started_at).getTime()))).toISOString() : null,
    sessions: sessions.length,
    weeks: CONTENT.curriculum.weeks.map((w) => ({ week: w.week, skill: w.skill, title: lessonOf(w.week)?.title ?? null, ability: w.ability })),
    moduleCourses: await moduleCourseList(db),
    schools: (await loadAcademy(db)).schools
      .filter((s) => s.courses.some((c) => c.status === 'open'))
      .map((s) => ({ id: s.id, title: s.title, signatureName: s.signatureName })),
    teams: out,
  };
}

/** Module courses (Academy Stage 2) with their module titles: each team's progress.modules is reported against them. */
async function moduleCourseList(db: Db): Promise<NonNullable<CohortResults['moduleCourses']>> {
  const courses = await query<{ id: string; title: string }>(db, `select id, title from courses where player = 'modules' and status = 'open' order by position, id`);
  const modules = await query<{ course_id: string; position: number; title: string }>(db, 'select course_id, position, title from modules order by course_id, position');
  return courses.map((c) => ({ id: c.id, title: c.title, modules: modules.filter((m) => m.course_id === c.id).map((m) => ({ position: Number(m.position), title: m.title })) }));
}

export async function getResults(_req: ApiRequest): Promise<ApiResult> {
  const pool = getPool();
  assertNoActiveSession(await getActiveSession(pool), 'download the final results');
  return { status: 200, body: await buildResults(pool) };
}

// ---------------------------------------------------------------------------
// Reset for the next group
// ---------------------------------------------------------------------------
const resetSchema = z.object({ teams: z.enum(['keep', 'defaults']) });

export async function resetAll(req: ApiRequest): Promise<ApiResult> {
  const parsed = resetSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Choose whether to keep the current teams or start from the five starting teams.');
  let removed = 0;
  await tx(async (c) => {
    await query(c, 'lock table teams in share row exclusive mode');
    assertNoActiveSession(await getActiveSession(c), 'reset the app');
    const dl = await assertFreshDownload(c, 'Download all data first: the reset needs a full export taken after the last change, so nothing is lost.');
    for (const t of HISTORY_DELETE_ORDER) {
      const n = await query<{ n: string }>(c, `select count(*) as n from ${t}`);
      removed += Number(n[0].n);
    }
    await query(c, `set local ssa.reset = 'on'`);
    for (const t of HISTORY_DELETE_ORDER) await query(c, `delete from ${t}`);
    // The next group is other people: every learner seat goes (with its sign-in code and sign-ins).
    await query(c, 'delete from seats');
    await query(c, `set local ssa.reset = 'off'`);
    if (parsed.data.teams === 'defaults') {
      await query(c, 'delete from teams');
      const department = await defaultDepartment(c);
      for (const row of DEFAULT_TEAMS) {
        await query(
          c,
          `insert into teams (id, team_name, character_name, character_id, pronoun_subject, pronoun_object, pronoun_possessive, palette_key, department_id)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [...row, department],
        );
      }
    } else {
      await query(c, 'delete from teams where archived_at is not null');
      // The kept teams start over: no stage reached yet (Academy Stage 3).
      await query(c, 'update teams set stage_floor = 1, stage_floor_units = 0');
    }
    const sha = dl?.sha256 ?? '0'.repeat(64);
    await query(c, `insert into data_transfers (kind, rows, sha256) values ('reset', $1, $2)`, [removed, sha]);
  });
  const state = await getState();
  return { status: 200, body: { removedRows: removed, state: state.body } };
}

// ---------------------------------------------------------------------------
// Start one team over
// ---------------------------------------------------------------------------
export async function restartTeam(_req: ApiRequest, idRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(idRaw);
  let newId = 0;
  await tx(async (c) => {
    await query(c, 'lock table teams in share row exclusive mode');
    assertNoActiveSession(await getActiveSession(c), 'start a team over');
    const rows = await query<Parameters<typeof toIdentity>[0]>(c, 'select * from teams where id = $1 and archived_at is null', [teamId]);
    if (!rows.length) throw new HttpError(404, 'no_team', 'Team not found.');
    const changed = await query<{ n: string }>(
      c,
      `select (select count(*) from attempts where team_id = $1) + (select count(*) from lesson_unlocks where team_id = $1)
            + (select count(*) from training_sessions where team_id = $1) as n`,
      [teamId],
    );
    if (Number(changed[0].n) === 0) throw new HttpError(409, 'nothing_to_restart', 'This team has no saved progress yet, so there is nothing to start over.');
    const used = new Set((await query<{ id: number }>(c, 'select id from teams')).map((r) => Number(r.id)));
    for (let n = 1; n <= MAX_TEAM_ID; n++) if (!used.has(n)) { newId = n; break; }
    if (!newId) throw new HttpError(409, 'teams_full', 'There is no room for another team record. Delete removed teams with a reset first.');
    await query(c, 'update teams set archived_at = now(), updated_at = now() where id = $1', [teamId]);
    const t = rows[0];
    await query(
      c,
      `insert into teams (id, team_name, character_name, character_id, pronoun_subject, pronoun_object, pronoun_possessive, palette_key, department_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [newId, t.team_name, t.character_name, t.character_id, t.pronoun_subject, t.pronoun_object, t.pronoun_possessive, t.palette_key, t.department_id],
    );
    // The team's learner seats stay with the team: their solo progress is their own and is not started over.
    await query(c, 'update seats set team_id = $2 where team_id = $1 and removed_at is null', [teamId, newId]);
  });
  const state = await getState();
  return { status: 200, body: { teamId: newId, state: state.body } };
}
