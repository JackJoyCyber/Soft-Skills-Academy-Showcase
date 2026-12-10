// Module courses (Academy Stage 2; migration 013_modules.sql). A module is played live with one team, like a
// lesson: start (session team only, training sessions only, in order: the first module first and the last
// one last), save the step, answer each question once (add-only, kept with the right letter at the time),
// complete once every question has an answer, or close it unfinished. A completed module can be played
// again as practice, which counts for nothing. Reads go through the scoped views. Writes carry client
// UUIDs, so a retried request returns the first result instead of a duplicate.
//
// The content (term cards, caller decisions, recall checks, handoff roles) is compiled from
// content/courses/ into shared/generated/modules.ts, which only the server imports: the browser gets it
// after sign-in. The reference library is open to every signed-in user, in or out of a session.
import { z } from 'zod';
import { getPool, query, tx, type Db } from './db.js';
import { HttpError, type ApiRequest, type ApiResult } from './http.js';
import { assertTeamAccessible, getActiveSession, parseTeamId } from './scope.js';
import { requireSessionTeam } from './lessons.js';
import { raiseStageFloor } from './teams.js';
import { MODULE_COURSES } from '../shared/generated/modules.js';
import { CONTENT, CONTENT_VERSION } from '../shared/generated/content.js';
import { moduleXpFor } from '../shared/academy.js';
import { findQuestion, libraryTerms, moduleBlockedBy, moduleQuestions } from '../shared/modules.js';
import type { ModuleContent } from '../shared/schema.js';
import type { CourseModuleProgress, ModuleAnswerRecord, ModuleRunInfo, ModuleRunKind, ModuleRunStatus } from '../shared/types.js';

const uuid = z.string().uuid();
const SLUG = /^[a-z0-9-]{1,40}$/;

function courseContent(courseId: string) {
  if (!SLUG.test(courseId)) return undefined;
  return MODULE_COURSES[courseId];
}

export function publishedModules(courseId: string): ModuleContent[] {
  return (courseContent(courseId)?.modules ?? []).filter((m) => m.status === 'published');
}

export function moduleFor(courseId: string, position: number): ModuleContent | undefined {
  return publishedModules(courseId).find((m) => m.position === position);
}

// ---------------------------------------------------------------------------
// Content
// ---------------------------------------------------------------------------
export async function getModule(_req: ApiRequest, courseId: string, positionRaw: string): Promise<ApiResult> {
  const content = courseContent(courseId);
  const m = moduleFor(courseId, Number(positionRaw));
  if (!content || !m) throw new HttpError(404, 'no_module', 'That module has not been written yet.');
  // Names of every term in the course, so a card's related terms read as words.
  const termNames = Object.fromEntries(content.modules.flatMap((x) => x.terms.map((t) => [t.id, t.term])));
  return { status: 200, body: { module: m, roles: content.handoff.roles, termNames, contentVersion: CONTENT_VERSION } };
}

/** The reference library: every term of the course's published modules, and who handles what. Earns nothing. */
export async function getLibrary(_req: ApiRequest, courseId: string): Promise<ApiResult> {
  const content = courseContent(courseId);
  if (!content) throw new HttpError(404, 'no_course', 'That course has no reference library.');
  return { status: 200, body: { courseId, terms: libraryTerms(publishedModules(courseId)), handoff: content.handoff } };
}

// ---------------------------------------------------------------------------
// Reading runs
// ---------------------------------------------------------------------------
interface RunRow {
  id: string;
  team_id: number;
  course_id: string;
  module: number;
  kind: ModuleRunKind;
  status: ModuleRunStatus;
  step: string;
  started_at: Date;
  completed_at: Date | null;
}

async function readRun(db: Db, id: string): Promise<ModuleRunInfo | null> {
  const rows = await query<RunRow>(db, 'select * from scoped_module_runs where id = $1', [id]);
  if (!rows.length) return null;
  const r = rows[0];
  const answers = await query<{ id: string; item: string; choice: ModuleAnswerRecord['choice']; answer: ModuleAnswerRecord['answer']; correct: boolean }>(
    db,
    'select id, item, choice, answer, correct from scoped_module_answers where run_id = $1 order by created_at, id',
    [id],
  );
  return {
    id: r.id,
    teamId: Number(r.team_id),
    courseId: r.course_id,
    module: Number(r.module),
    kind: r.kind,
    status: r.status,
    step: r.step,
    startedAt: r.started_at.toISOString(),
    completedAt: r.completed_at?.toISOString() ?? null,
    answers,
  };
}

async function runOrThrow(db: Db, id: string): Promise<ModuleRunInfo> {
  const run = await readRun(db, id);
  if (!run) throw new HttpError(404, 'no_module_run', 'That module run was not found.');
  return run;
}

/** Per team and course: modules completed (original runs), their scores, and the run in progress. Scoped. */
export async function loadModuleProgress(db: Db, teamIds: number[]): Promise<Map<number, Record<string, CourseModuleProgress>>> {
  const rows = await query<{ id: string; team_id: number; course_id: string; module: number; kind: ModuleRunKind; status: ModuleRunStatus; right: string; answered: string }>(
    db,
    `select r.id, r.team_id, r.course_id, r.module, r.kind, r.status,
            count(a.id) filter (where a.correct) as right, count(a.id) as answered
       from scoped_module_runs r left join scoped_module_answers a on a.run_id = r.id
      where r.team_id = any($1::smallint[])
      group by r.id, r.team_id, r.course_id, r.module, r.kind, r.status, r.started_at order by r.started_at, r.id`,
    [teamIds],
  );
  const out = new Map<number, Record<string, CourseModuleProgress>>();
  for (const r of rows) {
    const teamId = Number(r.team_id);
    const courses = out.get(teamId) ?? {};
    const p = (courses[r.course_id] ??= { done: [], scores: {}, xp: 0, running: null });
    const position = Number(r.module);
    if (r.status === 'in_progress') p.running = { id: r.id, module: position, kind: r.kind };
    if (r.kind === 'original' && r.status === 'completed' && !p.done.includes(position)) {
      p.done.push(position);
      p.scores[position] = { right: Number(r.right), total: Number(r.answered) };
      p.xp = (p.xp ?? 0) + moduleXpFor(CONTENT.progression, Number(r.right));
    }
    out.set(teamId, courses);
  }
  for (const courses of out.values()) for (const p of Object.values(courses)) p.done.sort((a, b) => a - b);
  return out;
}

export async function getRun(_req: ApiRequest, id: string): Promise<ApiResult> {
  if (!uuid.safeParse(id).success) throw new HttpError(404, 'no_module_run', 'That module run was not found.');
  const db = getPool();
  const run = await runOrThrow(db, id);
  assertTeamAccessible(await getActiveSession(db), run.teamId);
  return { status: 200, body: { run } };
}

// ---------------------------------------------------------------------------
// Writing runs
// ---------------------------------------------------------------------------
const startSchema = z.object({
  id: uuid,
  course: z.string().regex(SLUG),
  module: z.number().int().min(1).max(50),
  practice: z.boolean().optional(),
});

export async function startRun(req: ApiRequest, teamRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(teamRaw);
  const parsed = startSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Choose a module to start.');
  const { id, course, module, practice = false } = parsed.data;
  return tx(async (c) => {
    const session = await requireSessionTeam(c, teamId);
    const existing = await query<{ team_id: number }>(c, 'select team_id from module_runs where id = $1', [id]);
    if (existing.length) {
      if (Number(existing[0].team_id) !== teamId) throw new HttpError(409, 'conflict', 'That change conflicts with existing data.');
      return { status: 200, body: { run: await runOrThrow(c, id) } }; // retried request
    }
    if (session.purpose === 'corrections') throw new HttpError(409, 'corrections_session', 'This session is open for corrections only. Start a training session to play a module.');
    const m = moduleFor(course, module);
    if (!m) throw new HttpError(409, 'not_published', 'This module is not open yet.');
    const running = await query<{ module: number; course_id: string }>(c, `select module, course_id from module_runs where team_id = $1 and status = 'in_progress'`, [teamId]);
    if (running.length) {
      throw new HttpError(409, 'module_running', `Module ${running[0].module} is still in progress. Resume it or close it first.`);
    }
    const done = (
      await query<{ module: number }>(c, `select distinct module from module_runs where team_id = $1 and course_id = $2 and kind = 'original' and status = 'completed'`, [teamId, course])
    ).map((r) => Number(r.module));
    if (practice) {
      if (!done.includes(module)) throw new HttpError(409, 'not_completed', 'A module can be played as practice once the team has completed it.');
    } else {
      if (done.includes(module)) throw new HttpError(409, 'already_completed', 'This team has already completed this module.');
      const blockedBy = moduleBlockedBy(module, publishedModules(course).map((x) => x.position), done);
      if (blockedBy !== null) throw new HttpError(409, 'out_of_order', `Module ${blockedBy} comes first.`);
    }
    await query(
      c,
      `insert into module_runs (id, team_id, session_id, course_id, module, kind, content_version) values ($1, $2, $3, $4, $5, $6, $7)`,
      [id, teamId, session.id, course, module, practice ? 'practice' : 'original', CONTENT_VERSION],
    );
    return { status: 200, body: { run: await runOrThrow(c, id) } };
  });
}

/** Locks the run for this transaction and checks the session. */
async function lockRun(c: Db, id: string) {
  if (!uuid.safeParse(id).success) throw new HttpError(404, 'no_module_run', 'That module run was not found.');
  const rows = await query<RunRow>(c, 'select * from module_runs where id = $1 for update', [id]);
  if (!rows.length) throw new HttpError(404, 'no_module_run', 'That module run was not found.');
  await requireSessionTeam(c, Number(rows[0].team_id));
  const content = moduleFor(rows[0].course_id, Number(rows[0].module));
  if (!content) throw new HttpError(409, 'no_module', 'The content for this module is missing.');
  return { row: rows[0], content };
}

const stepSchema = z.object({ step: z.string().min(1).max(40).regex(/^[a-z]+(:[a-z0-9-]+)?$/) });

export async function saveRunStep(req: ApiRequest, id: string): Promise<ApiResult> {
  const parsed = stepSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'The module position could not be saved.');
  return tx(async (c) => {
    const { row } = await lockRun(c, id);
    // A completed run may still move between its wrap and summary screens; a closed one doesn't move.
    if (row.status === 'closed') throw new HttpError(409, 'module_closed', 'This module run was closed.');
    await query(c, 'update module_runs set step = $2, updated_at = now() where id = $1', [id, parsed.data.step]);
    return { status: 200, body: { run: await runOrThrow(c, id) } };
  });
}

const answerSchema = z.object({ id: uuid, item: z.string().regex(/^[cr][1-5]$/), choice: z.enum(['A', 'B', 'C', 'D']) });

export async function answerQuestion(req: ApiRequest, runId: string): Promise<ApiResult> {
  const parsed = answerSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Choose an answer.');
  const { id, item, choice } = parsed.data;
  return tx(async (c) => {
    const { row, content } = await lockRun(c, runId);
    const same = await query<{ run_id: string }>(c, 'select run_id from module_answers where id = $1', [id]);
    if (same.length) {
      if (same[0].run_id !== runId) throw new HttpError(409, 'conflict', 'That change conflicts with existing data.');
      return { status: 200, body: { run: await runOrThrow(c, runId) } }; // retried request
    }
    if (row.status !== 'in_progress') throw new HttpError(409, 'module_closed', 'This module run is no longer in progress.');
    const q = findQuestion(content, item);
    if (!q) throw new HttpError(404, 'no_question', 'That question is not in this module.');
    const taken = await query(c, 'select 1 from module_answers where run_id = $1 and item = $2', [runId, item]);
    if (taken.length) throw new HttpError(409, 'already_answered', 'This question already has an answer.');
    await query(c, 'insert into module_answers (id, run_id, team_id, item, choice, answer, correct) values ($1, $2, $3, $4, $5, $6, $7)', [
      id,
      runId,
      row.team_id,
      item,
      choice,
      q.answer,
      choice === q.answer,
    ]);
    return { status: 200, body: { run: await runOrThrow(c, runId) } };
  });
}

export async function completeRun(_req: ApiRequest, id: string): Promise<ApiResult> {
  return tx(async (c) => {
    const { row, content } = await lockRun(c, id);
    if (row.status === 'completed') return { status: 200, body: { run: await runOrThrow(c, id) } }; // retried request
    if (row.status !== 'in_progress') throw new HttpError(409, 'module_closed', 'This module run was closed.');
    const answered = (await query<{ item: string }>(c, 'select item from module_answers where run_id = $1', [id])).map((r) => r.item);
    const missing = moduleQuestions(content).filter((q) => !answered.includes(q.item));
    if (missing.length) throw new HttpError(409, 'unanswered', 'Answer every question before completing the module.');
    if (row.kind === 'original') {
      const done = await query(c, `select 1 from module_runs where team_id = $1 and course_id = $2 and module = $3 and kind = 'original' and status = 'completed'`, [
        row.team_id,
        row.course_id,
        row.module,
      ]);
      if (done.length) throw new HttpError(409, 'already_completed', 'This team has already completed this module.');
    }
    await query(c, `update module_runs set status = 'completed', completed_at = now(), step = 'summary', updated_at = now() where id = $1`, [id]);
    // A stage reached is kept when a course is added later (Academy Stage 3).
    if (row.kind === 'original') await raiseStageFloor(c, Number(row.team_id));
    return { status: 200, body: { run: await runOrThrow(c, id) } };
  });
}

/** Sets a run aside unfinished (its answers stay in the history; the module can start again). */
export async function closeRun(_req: ApiRequest, id: string): Promise<ApiResult> {
  return tx(async (c) => {
    const { row } = await lockRun(c, id);
    if (row.status === 'closed') return { status: 200, body: { run: await runOrThrow(c, id) } };
    if (row.status !== 'in_progress') throw new HttpError(409, 'module_completed', 'This module is already complete.');
    await query(c, `update module_runs set status = 'closed', closed_at = now(), updated_at = now() where id = $1`, [id]);
    return { status: 200, body: { run: await runOrThrow(c, id) } };
  });
}
