// Lesson attempts: start, save the step, lock in a decision, undo within 5 seconds, complete.
// Completing a lesson records its growth in the ledger at once (since 2026-12-08 there is no separate
// approval step); mistakes are fixed afterwards with a void or a correction.
// Every write needs an active training session for the attempt's team (the database triggers
// enforce the same rule); reads go through the scoped views. Writes carry client UUIDs, so a
// retried request returns the first result instead of creating a duplicate.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getPool, query, tx, type Db } from './db.js';
import { HttpError, type ApiRequest, type ApiResult } from './http.js';
import { assertTeamAccessible, getActiveSession, parseTeamId } from './scope.js';
import { approvedOutcomes, loadIdentities, raiseStageFloor } from './teams.js';
import { CONTENT, CONTENT_VERSION } from '../shared/generated/content.js';
import { LESSONS } from '../shared/generated/lessons.js';
import { approvalEntries, developmentFrom, type Award, type Outcome } from '../shared/progression.js';
import { LEGACY_DECISIONS, choiceGrowth, fillTokens, findChoice, findDecision, lessonFingerprint, lessonSteps, lessonWithDecisions, proposeLesson, scenarioText, type Picks } from '../shared/lessons.js';
import type { ChoiceKey, Lesson } from '../shared/schema.js';
import type { AttemptInfo, AttemptStatus, DecisionRecord, LessonProgress, TeamLessonState } from '../shared/types.js';
import { reconcileRecovery, recoveryTarget } from './progress.js';

export const uuid = z.string().uuid();
/** Undo is offered for 5 seconds on screen; the server allows a little longer for a slow or queued request. */
const UNDO_GRACE_SECONDS = 30;
export const UNDO_REASON = 'Undone within 5 seconds';

export function lessonFor(week: number): Lesson | undefined {
  return LESSONS.find((l) => l.week === week);
}

/** The lesson as one run plays it: a run started before four decisions keeps its three (`decision_count`). */
export function lessonForRun(week: number, decisionCount: number | null | undefined): Lesson | undefined {
  const lesson = lessonFor(week);
  return lesson && lessonWithDecisions(lesson, decisionCount);
}

function parseWeek(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 8) throw new HttpError(404, 'no_lesson', 'Lesson not found.');
  return n;
}

export async function getLesson(_req: ApiRequest, weekRaw: string): Promise<ApiResult> {
  const lesson = lessonFor(parseWeek(weekRaw));
  // A draft is compiled as published on preview builds only; production never serves it.
  if (!lesson || lesson.status !== 'published') throw new HttpError(404, 'no_lesson', 'That lesson has not been written yet.');
  return { status: 200, body: { lesson, fingerprint: lessonFingerprint(lesson), contentVersion: CONTENT_VERSION } };
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------
export interface AttemptRow {
  id: string;
  team_id: number;
  week: number;
  kind: 'original' | 'replay';
  status: AttemptStatus;
  progress: Partial<LessonProgress>;
  content_version: string;
  started_at: Date;
  completed_at: Date | null;
  approved_at: Date | null;
  redo_keys: string[] | null;
  redo_opened_at: Date | null;
  retake_reason: string | null;
  retaken_at: Date | null;
  decision_count: number | null;
}

export const emptyProgress = (): LessonProgress => ({ step: 'intro', selected: {}, revealed: [], exploring: null });

export function toAttempt(r: AttemptRow): AttemptInfo {
  return {
    id: r.id,
    teamId: Number(r.team_id),
    week: Number(r.week),
    kind: r.kind,
    status: r.status,
    progress: { ...emptyProgress(), ...r.progress },
    contentVersion: r.content_version,
    startedAt: r.started_at.toISOString(),
    completedAt: r.completed_at?.toISOString() ?? null,
    approvedAt: r.approved_at?.toISOString() ?? null,
    redo: r.status === 'completed' && r.redo_opened_at && r.redo_keys?.length ? r.redo_keys : null,
    decisionCount: r.decision_count == null ? LEGACY_DECISIONS : Number(r.decision_count),
  };
}

export async function liveDecisions(db: Db, attemptId: string): Promise<DecisionRecord[]> {
  const rows = await query<{ id: string; decision_key: string; choice_key: string; rating: string; xp: number; traits: Record<string, number>; created_at: Date }>(
    db,
    `select d.id, d.decision_key, d.choice_key, d.rating, d.xp, d.traits, d.created_at
       from scoped_decisions d
      where d.attempt_id = $1 and not exists (select 1 from scoped_decision_voids v where v.decision_id = d.id)
      order by d.created_at, d.id`,
    [attemptId],
  );
  return rows.map((r) => ({ id: r.id, decisionKey: r.decision_key, choiceKey: r.choice_key, rating: r.rating, xp: r.xp, traits: r.traits, createdAt: r.created_at.toISOString() }));
}

/**
 * The lesson to show for a team: `prefer` (the lesson a request acted on or the client asked for), else
 * one waiting for approval, else the one worked on last among the lesson in progress and those
 * completed or opened to answer again during today's session (so a summary can still be shown). A
 * redo can run while another lesson waits in progress, so "last worked on" decides, not "active".
 * `running` is the team's lesson that counts and is still in progress, whichever is shown.
 */
export async function teamLessonState(db: Db, teamId: number, prefer?: string): Promise<TeamLessonState> {
  const rows = await query<AttemptRow>(
    db,
    `select * from scoped_attempts
      where team_id = $1 and (id = $2::uuid or status = 'active' or (status = 'completed' and (approved_at is null
        or greatest(approved_at, redo_opened_at) >= (select started_at from training_sessions where ended_at is null))))
      order by (id = $2::uuid) is true desc, (status = 'completed' and approved_at is null) desc, updated_at desc, started_at desc
      limit 1`,
    [teamId, prefer ?? null],
  );
  const running = (
    await query<{ id: string; week: number }>(db, `select id, week from scoped_attempts where team_id = $1 and status = 'active' and kind = 'original'`, [teamId])
  ).map((r) => ({ id: r.id, week: Number(r.week) }))[0] ?? null;
  if (!rows.length) return { attempt: null, decisions: [], awards: [], recoveryXp: 0, running };
  const attempt = toAttempt(rows[0]);
  const awards = await query<{ kind: 'bonus' | 'adjustment'; xp: number; traits: Record<string, number>; reason: string }>(
    db,
    `select e.kind, e.xp, e.traits, e.reason from scoped_progression_events e
      where e.attempt_id = $1 and e.kind in ('bonus', 'adjustment')
        and not exists (select 1 from scoped_progression_events v where v.kind = 'void' and v.ref_event_id = e.id)
      order by e.created_at, array_position(array['decision','completion','focus','ability','recovery','bonus','adjustment','void'], e.kind)`,
    [attempt.id],
  );
  const decisions = await liveDecisions(db, attempt.id);
  const recoveryXp = attempt.approvedAt
    ? Number((await query<{ xp: string | null }>(db, `${LIVE_RECOVERY} and e.attempt_id = $1`, [attempt.id]))[0].xp ?? 0)
    : (await pendingRecoverySteps(db, attempt, decisions)) * CONTENT.progression.recovery.xpPerStep;
  return { attempt, decisions, awards, recoveryXp, running };
}

/** XP of the recovery rows that still count (not voided). */
const LIVE_RECOVERY = `select sum(e.xp) as xp from scoped_progression_events e
  where e.kind = 'recovery' and not exists (select 1 from scoped_progression_events v where v.kind = 'void' and v.ref_event_id = e.id)`;

/**
 * Missed steps this lesson wins back with a streak (only an original lesson): the steps won back
 * over all approved decisions plus this lesson's, less the steps the team's ledger already holds
 * as recovery (so a miss is never won back twice, even after a void).
 */
export async function pendingRecoverySteps(db: Db, attempt: AttemptInfo, decisions: DecisionRecord[]): Promise<number> {
  const p = CONTENT.progression;
  if (attempt.kind !== 'original' || !p.recovery.xpPerStep) return 0;
  const lesson = lessonForRun(attempt.week, attempt.decisionCount);
  const order = new Map((lesson?.decisions ?? []).map((d, i) => [d.key, i]));
  const added = [...decisions].sort((a, b) => (order.get(a.decisionKey) ?? 0) - (order.get(b.decisionKey) ?? 0)).map((d): Outcome => (d.rating === 'strongest' ? 'hit' : 'miss'));
  const before = (await approvedOutcomes(db, [attempt.teamId], attempt.id)).get(attempt.teamId) ?? [];
  const held = Number((await query<{ xp: string | null }>(db, `${LIVE_RECOVERY} and e.team_id = $1`, [attempt.teamId]))[0].xp ?? 0) / p.recovery.xpPerStep;
  return Math.max(0, developmentFrom(p, [...before, ...added]).recovered - Math.floor(held));
}

export async function getTeamLesson(req: ApiRequest, idRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(idRaw);
  const db = getPool();
  assertTeamAccessible(await getActiveSession(db), teamId);
  const prefer = req.query?.get('attempt');
  return { status: 200, body: await teamLessonState(db, teamId, prefer && uuid.safeParse(prefer).success ? prefer : undefined) };
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------
export async function requireSessionTeam(db: Db, teamId: number) {
  const session = await getActiveSession(db);
  if (!session) throw new HttpError(409, 'no_session', 'Start a training session for this team first.');
  assertTeamAccessible(session, teamId);
  return session;
}

/** Locks the attempt row for this transaction and checks it may be changed. */
export async function lockAttempt(db: Db, attemptId: string, opts: { active?: boolean } = { active: true }) {
  const rows = await query<AttemptRow>(db, 'select * from attempts where id = $1 for update', [attemptId]);
  if (!rows.length) throw new HttpError(404, 'no_attempt', 'Lesson not found.');
  const attempt = toAttempt(rows[0]);
  await requireSessionTeam(db, attempt.teamId);
  if (opts.active && attempt.status !== 'active') throw new HttpError(409, 'attempt_closed', 'This lesson is no longer in progress.');
  const lesson = lessonForRun(attempt.week, attempt.decisionCount);
  if (!lesson) throw new HttpError(409, 'no_lesson', 'The lesson content for this week is missing.');
  return { attempt, lesson };
}

/**
 * Writes a completed lesson's growth to the ledger (decisions, completion, focus traits, ability,
 * steps won back, and an optional bonus or adjustment) and marks it approved. Does nothing if it
 * was already recorded. Needs the team's session (the database triggers check it too).
 */
export async function recordGrowth(c: Db, attempt: AttemptInfo, lesson: Lesson, bonus: Award | null = null, adjustment: Award | null = null): Promise<void> {
  if (attempt.approvedAt || attempt.status !== 'completed') return;
  const decisions = await liveDecisions(c, attempt.id);
  const recovered = await pendingRecoverySteps(c, attempt, decisions);
  const entries = approvalEntries(CONTENT.progression, lesson, attempt.kind, decisions, bonus, adjustment, recovered);
  for (const e of entries) {
    await query(
      c,
      `insert into progression_events (id, team_id, attempt_id, kind, xp, traits, ability, reason, decision_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [randomUUID(), attempt.teamId, attempt.id, e.kind, e.xp, JSON.stringify(e.traits), e.ability, e.reason, e.decisionId],
    );
  }
  await query(c, 'update attempts set approved_at = now(), updated_at = now() where id = $1', [attempt.id]);
  // A stage reached is kept when a course is added later (Academy Stage 3).
  if (attempt.kind === 'original') await raiseStageFloor(c, attempt.teamId);
}

/**
 * Lessons completed before growth was recorded at completion (they waited for an approval step that
 * no longer exists): recorded as proposed, oldest first. Called when the team's session starts and
 * before a lesson starts; needs the team's session.
 */
export async function recordPendingGrowth(c: Db, teamId: number): Promise<void> {
  const rows = await query<AttemptRow>(
    c,
    `select * from attempts where team_id = $1 and status = 'completed' and approved_at is null order by completed_at, started_at for update`,
    [teamId],
  );
  for (const r of rows) {
    const lesson = lessonForRun(Number(r.week), r.decision_count);
    if (lesson) await recordGrowth(c, toAttempt(r), lesson);
  }
}

export const PRACTICE_CLOSED = 'Practice closed unfinished';

/**
 * An unfinished practice run (replay) never stands in the way: it is closed, recorded as abandoned with
 * PRACTICE_CLOSED (it earned nothing). `week` limits it to that week's practice. Returns how many closed.
 */
export async function closePractice(c: Db, teamId: number, week?: number): Promise<number> {
  const rows = await query(
    c,
    `update attempts set status = 'abandoned', abandon_reason = $2, updated_at = now()
      where team_id = $1 and status = 'active' and kind = 'replay' and ($3::smallint is null or week = $3) returning id`,
    [teamId, PRACTICE_CLOSED, week ?? null],
  );
  return rows.length;
}

/** A practice run closes on its own; a lesson that counts (an original still running) must be finished or abandoned first. */
async function refuseIfLessonRunning(c: Db, teamId: number) {
  await closePractice(c, teamId);
  const active = await query<{ week: number }>(c, `select week from attempts where team_id = $1 and status = 'active'`, [teamId]);
  if (active.length) throw new HttpError(409, 'attempt_active', `Week ${active[0].week} is still in progress for this team. Finish it first.`);
}

const startSchema = z.object({ id: uuid, week: z.number().int().min(1).max(8), replay: z.boolean().optional() });

export async function startAttempt(req: ApiRequest, idRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(idRaw);
  const parsed = startSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Choose a lesson to start.');
  const { id, week, replay = false } = parsed.data;
  return tx(async (c) => {
    const session = await requireSessionTeam(c, teamId);
    const existing = await query<AttemptRow>(c, 'select * from attempts where id = $1', [id]);
    if (existing.length) {
      if (Number(existing[0].team_id) !== teamId) throw new HttpError(409, 'conflict', 'That change conflicts with existing data.');
      return { status: 200, body: await teamLessonState(c, teamId, id) }; // retried request
    }
    if (session.purpose === 'corrections') throw new HttpError(409, 'corrections_session', 'This session is open for corrections only. Finish it and start a training session to play a lesson.');
    const lesson = lessonFor(week);
    if (!lesson || lesson.status !== 'published') throw new HttpError(409, 'not_published', 'This lesson is not open yet.');
    await refuseIfLessonRunning(c, teamId);
    await recordPendingGrowth(c, teamId);
    const done = await query(c, `select 1 from attempts where team_id = $1 and week = $2 and kind = 'original' and status = 'completed'`, [teamId, week]);
    if (replay) {
      // A replay is practice on a lesson the team has already completed; it never repeats rewards.
      if (!done.length) throw new HttpError(409, 'not_completed', 'A lesson can be replayed once the team has completed it.');
    } else if (done.length) throw new HttpError(409, 'already_completed', 'This team has already completed this lesson.');
    // Lessons run in order unless the facilitator has unlocked the week.
    const earlier = LESSONS.filter((l) => l.status === 'published' && l.week < week).map((l) => l.week);
    if (earlier.length && !replay) {
      const completed = await query<{ week: number }>(
        c,
        // A week set aside to be retaken still counts as done for the order (it never blocks later weeks).
        `select distinct week from attempts where team_id = $1 and kind = 'original' and status in ('completed', 'retaken') and week = any($2::smallint[])`,
        [teamId, earlier],
      );
      const unlocked = await query(c, 'select 1 from lesson_unlocks where team_id = $1 and week = $2', [teamId, week]);
      const missing = earlier.filter((w) => !completed.some((r) => Number(r.week) === w));
      if (missing.length && !unlocked.length) throw new HttpError(409, 'out_of_order', `Week ${missing[0]} comes first.`);
    }
    await query(
      c,
      `insert into attempts (id, team_id, week, kind, content_version, progress, session_id, decision_count)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, teamId, week, replay ? 'replay' : 'original', CONTENT_VERSION, JSON.stringify(emptyProgress()), session.id, lesson.decisions.length],
    );
    return { status: 200, body: await teamLessonState(c, teamId, id) };
  });
}

const progressSchema = z.object({
  step: z.string().max(40),
  selected: z.record(z.string().max(4), z.enum(['A', 'B', 'C', 'D'])),
  revealed: z.array(z.string().max(4)).max(8),
  exploring: z.enum(['A', 'B', 'C', 'D']).nullable(),
});

export async function saveProgress(req: ApiRequest, attemptId: string): Promise<ApiResult> {
  if (!uuid.safeParse(attemptId).success) throw new HttpError(404, 'no_attempt', 'Lesson not found.');
  const parsed = z.object({ progress: progressSchema }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'The lesson position could not be saved.');
  return tx(async (c) => {
    // A completed lesson may still move between its summary and takeaway screens.
    const { attempt, lesson } = await lockAttempt(c, attemptId, { active: false });
    if (attempt.status === 'abandoned') throw new HttpError(409, 'attempt_closed', 'This lesson is no longer in progress.');
    const progress = parsed.data.progress;
    if (!lessonSteps(lesson).includes(progress.step as never)) throw new HttpError(400, 'invalid', 'Unknown lesson step.');
    await query(c, 'update attempts set progress = $2, updated_at = now() where id = $1', [attemptId, JSON.stringify(progress)]);
    return { status: 200, body: { ok: true } };
  });
}

const decisionSchema = z.object({ id: uuid, decisionKey: z.string().regex(/^d[1-4]$/), choiceKey: z.enum(['A', 'B', 'C', 'D']) });

export async function lockDecision(req: ApiRequest, attemptId: string): Promise<ApiResult> {
  if (!uuid.safeParse(attemptId).success) throw new HttpError(404, 'no_attempt', 'Lesson not found.');
  const parsed = decisionSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Choose an answer to lock in.');
  const { id, decisionKey, choiceKey } = parsed.data;
  return tx(async (c) => {
    const { attempt, lesson } = await lockAttempt(c, attemptId, { active: false });
    const retried = await query<{ attempt_id: string }>(c, 'select attempt_id from decisions where id = $1', [id]);
    if (retried.length) {
      if (retried[0].attempt_id !== attemptId) throw new HttpError(409, 'conflict', 'That change conflicts with existing data.');
      return { status: 200, body: await teamLessonState(c, attempt.teamId, attempt.id) };
    }
    // A completed lesson takes an answer only for a question opened again for a redo in this session.
    const redo = attempt.status === 'completed' ? await openRedoOf(c, attempt) : null;
    if (attempt.status !== 'active' && !redo?.includes(decisionKey)) throw new HttpError(409, 'attempt_closed', 'This lesson is no longer in progress.');
    const decision = findDecision(lesson, decisionKey);
    const choice = decision && findChoice(decision, choiceKey);
    if (!decision || !choice) throw new HttpError(400, 'invalid', 'That answer is not part of this lesson.');
    const locked = await liveDecisions(c, attemptId);
    if (locked.some((d) => d.decisionKey === decisionKey)) throw new HttpError(409, 'already_locked', 'This decision is already locked in.');
    const index = lesson.decisions.indexOf(decision);
    const missing = lesson.decisions.slice(0, index).find((d) => !locked.some((l) => l.decisionKey === d.key));
    if (missing) throw new HttpError(409, 'out_of_order', `Lock in decision ${missing.key.slice(1)} first.`);

    const picks: Picks = Object.fromEntries(locked.map((d) => [d.decisionKey, d.choiceKey as ChoiceKey]));
    const team = (await loadIdentities(c)).find((t) => t.id === attempt.teamId)!;
    const growth = choiceGrowth(CONTENT.progression, choice);
    // Steps won back before a redo answer counts, so the recount moves only what it changes.
    const before = redo ? await recoveryTarget(c, attempt.teamId) : 0;
    await query(
      c,
      `insert into decisions (id, attempt_id, team_id, week, decision_key, choice_key, rating, scenario_snapshot, choice_snapshot, xp, traits)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [id, attemptId, attempt.teamId, attempt.week, decisionKey, choiceKey, growth.rating, fillTokens(scenarioText(decision, picks), team), fillTokens(choice.text, team), growth.xp, JSON.stringify(growth.traits)],
    );
    if (redo) await scoreRedo(c, attempt, lesson, decisionKey, id, growth, before);
    return { status: 200, body: await teamLessonState(c, attempt.teamId, attempt.id) };
  });
}

export async function undoDecision(_req: ApiRequest, decisionId: string): Promise<ApiResult> {
  if (!uuid.safeParse(decisionId).success) throw new HttpError(404, 'no_decision', 'Decision not found.');
  return tx(async (c) => {
    const rows = await query<{ attempt_id: string; team_id: number; age: number }>(
      c,
      `select attempt_id, team_id, extract(epoch from now() - created_at)::float as age from decisions where id = $1`,
      [decisionId],
    );
    if (!rows.length) throw new HttpError(404, 'no_decision', 'Decision not found.');
    const { attempt } = await lockAttempt(c, rows[0].attempt_id, { active: false });
    const redo = attempt.status === 'completed' ? await openRedoOf(c, attempt) : null;
    if (attempt.status !== 'active' && !redo) throw new HttpError(409, 'attempt_closed', 'This lesson is no longer in progress.');
    const voided = await query<{ reason: string }>(c, 'select reason from decision_voids where decision_id = $1', [decisionId]);
    if (voided.length) {
      if (voided[0].reason === UNDO_REASON) return { status: 200, body: await teamLessonState(c, attempt.teamId, attempt.id) }; // retried
      throw new HttpError(409, 'already_voided', 'This decision has already been voided.');
    }
    if (rows[0].age > UNDO_GRACE_SECONDS) throw new HttpError(409, 'undo_expired', 'Undo is only available for a few seconds after lock-in.');
    const before = redo ? await recoveryTarget(c, attempt.teamId) : 0;
    await query(c, 'insert into decision_voids (decision_id, team_id, reason) values ($1, $2, $3)', [decisionId, attempt.teamId, UNDO_REASON]);
    // A redo answer was scored at once: its ledger row is offset and the recount follows.
    if (redo) await offsetDecision(c, attempt, decisionId, UNDO_REASON, before);
    return { status: 200, body: await teamLessonState(c, attempt.teamId, attempt.id) };
  });
}

export async function completeAttempt(_req: ApiRequest, attemptId: string): Promise<ApiResult> {
  if (!uuid.safeParse(attemptId).success) throw new HttpError(404, 'no_attempt', 'Lesson not found.');
  return tx(async (c) => {
    const { attempt, lesson } = await lockAttempt(c, attemptId, { active: false });
    if (attempt.status === 'abandoned') throw new HttpError(409, 'attempt_closed', 'This lesson is no longer in progress.');
    const locked = await liveDecisions(c, attemptId);
    const picks: Picks = Object.fromEntries(locked.map((d) => [d.decisionKey, d.choiceKey as ChoiceKey]));
    if (attempt.status === 'active') {
      const missing = lesson.decisions.find((d) => !picks[d.key]);
      if (missing) throw new HttpError(409, 'decisions_missing', `Decision ${missing.key.slice(1)} hasn't been locked in yet.`);
      await query(c, `update attempts set status = 'completed', completed_at = now(), updated_at = now() where id = $1`, [attemptId]);
    }
    // The growth counts at once (also for a lesson completed before this rule, opened again).
    await recordGrowth(c, { ...attempt, status: 'completed' }, lesson);
    return { status: 200, body: { ...(await teamLessonState(c, attempt.teamId, attempt.id)), proposal: proposeLesson(CONTENT.progression, lesson, picks) } };
  });
}

// ---------------------------------------------------------------------------
// Redo: a question voided after its lesson was completed is answered again at the team's next
// training session. The lesson opens at that question; the answer is scored on its own (the
// completion, focus traits and ability are not given again) and the streak count follows. If the new
// answer changes what a later question showed (a variant), that later answer is voided too and the
// question is answered again as well; otherwise only the voided question is redone.
// ---------------------------------------------------------------------------

/** The questions of a completed original lesson with no live answer, in lesson order. */
export function missingKeys(lesson: Lesson, decisions: { decisionKey: string }[]): string[] {
  return lesson.decisions.filter((d) => !decisions.some((r) => r.decisionKey === d.key)).map((d) => d.key);
}

/** The redo keys if this completed lesson was opened for a redo in the current session, else null. */
async function openRedoOf(c: Db, attempt: AttemptInfo): Promise<string[] | null> {
  if (attempt.kind !== 'original' || !attempt.approvedAt) return null;
  const rows = await query<{ redo_keys: string[] | null; open: boolean }>(
    c,
    `select redo_keys, redo_opened_at >= (select started_at from training_sessions where ended_at is null and purpose = 'training') as open
       from attempts where id = $1`,
    [attempt.id],
  );
  return rows[0]?.open && rows[0].redo_keys?.length ? rows[0].redo_keys : null;
}

/** Writes a redo answer's ledger row, re-opens later questions whose variant it changed, recounts recovery. */
async function scoreRedo(c: Db, attempt: AttemptInfo, lesson: Lesson, key: string, decisionId: string, growth: { rating: string; xp: number; traits: Record<string, number> }, before: number) {
  const [entry] = approvalEntries(CONTENT.progression, lesson, 'original', [{ id: decisionId, xp: growth.xp, traits: growth.traits, rating: growth.rating }], null, null, 0);
  await query(
    c,
    `insert into progression_events (id, team_id, attempt_id, kind, xp, traits, decision_id) values ($1, $2, $3, 'decision', $4, $5, $6)`,
    [randomUUID(), attempt.teamId, attempt.id, entry.xp, JSON.stringify(entry.traits), decisionId],
  );
  // The answer it replaces: the latest voided answer to this question.
  const old = await query<{ choice_key: string }>(
    c,
    `select d.choice_key from decisions d join decision_voids v on v.decision_id = d.id
      where d.attempt_id = $1 and d.decision_key = $2 and d.id <> $3 order by d.created_at desc limit 1`,
    [attempt.id, key, decisionId],
  );
  const live = await liveDecisions(c, attempt.id);
  const now: Picks = Object.fromEntries(live.map((d) => [d.decisionKey, d.choiceKey as ChoiceKey]));
  const was: Picks = old.length ? { ...now, [key]: old[0].choice_key as ChoiceKey } : now;
  const index = lesson.decisions.findIndex((d) => d.key === key);
  const reopened: string[] = [];
  for (const later of lesson.decisions.slice(index + 1)) {
    const answer = live.find((d) => d.decisionKey === later.key);
    if (!answer || scenarioText(later, was) === scenarioText(later, now)) continue;
    const reason = `Reopened: Decision ${key.slice(1)} was answered again and changed this question`;
    await query(c, 'insert into decision_voids (decision_id, team_id, reason) values ($1, $2, $3)', [answer.id, attempt.teamId, reason]);
    await voidLedgerRow(c, attempt, answer.id, reason);
    reopened.push(later.key);
  }
  if (reopened.length) {
    const keys = await query<{ redo_keys: string[] }>(c, 'select redo_keys from attempts where id = $1', [attempt.id]);
    const all = lesson.decisions.map((d) => d.key).filter((k) => keys[0].redo_keys.includes(k) || reopened.includes(k));
    await query(c, 'update attempts set redo_keys = $2, updated_at = now() where id = $1', [attempt.id, JSON.stringify(all)]);
  }
  await reconcileRecovery(c, attempt.teamId, attempt.id, `Decision ${key.slice(1)} answered again`, before);
}

async function voidLedgerRow(c: Db, attempt: AttemptInfo, decisionId: string, reason: string) {
  const ev = await query<{ id: string }>(
    c,
    `select e.id from progression_events e where e.decision_id = $1 and e.kind = 'decision'
        and not exists (select 1 from progression_events v where v.kind = 'void' and v.ref_event_id = e.id)`,
    [decisionId],
  );
  for (const e of ev) {
    await query(c, `insert into progression_events (id, team_id, attempt_id, kind, reason, ref_event_id) values ($1, $2, $3, 'void', $4, $5)`, [randomUUID(), attempt.teamId, attempt.id, reason, e.id]);
  }
}

/** Undo of a redo answer: offset its ledger row and recount recovery. */
async function offsetDecision(c: Db, attempt: AttemptInfo, decisionId: string, reason: string, before: number) {
  await voidLedgerRow(c, attempt, decisionId, reason);
  await reconcileRecovery(c, attempt.teamId, attempt.id, reason, before);
}

/** Opens a team's completed lesson of a week at its voided question(s), in the team's training session. */
export async function openRedo(req: ApiRequest, teamRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(teamRaw);
  const parsed = z.object({ week: z.number().int().min(1).max(8) }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Choose the lesson to open.');
  return tx(async (c) => {
    await requireSessionTeam(c, teamId);
    const found = await query<{ id: string }>(c, `select id from attempts where team_id = $1 and week = $2 and kind = 'original' and status = 'completed'`, [teamId, parsed.data.week]);
    if (!found.length) throw new HttpError(409, 'not_redoable', 'Only a completed lesson can be opened to answer a question again.');
    const { attempt, lesson } = await lockAttempt(c, found[0].id, { active: false });
    const session = await requireSessionTeam(c, attempt.teamId);
    if (session.purpose === 'corrections') throw new HttpError(409, 'corrections_session', 'This session is open for corrections only. Start a training session to answer the question again.');
    if (attempt.kind !== 'original' || attempt.status !== 'completed' || !attempt.approvedAt) throw new HttpError(409, 'not_redoable', 'Only a completed lesson can be opened to answer a question again.');
    // A practice run closes; a lesson in progress stays where it was saved and is resumed from its card.
    await closePractice(c, attempt.teamId);
    const missing = missingKeys(lesson, await liveDecisions(c, attempt.id));
    const open = await openRedoOf(c, attempt);
    if (!missing.length && !open) throw new HttpError(409, 'nothing_to_redo', 'Every question in this lesson has a live answer.');
    if (missing.length) {
      // Keys opened earlier in this session stay listed, so their feedback can still be shown.
      const keys = lesson.decisions.map((d) => d.key).filter((k) => missing.includes(k) || open?.includes(k));
      const progress = { ...emptyProgress(), ...attempt.progress, step: `${missing[0]}:present`, exploring: null };
      progress.selected = Object.fromEntries(Object.entries(progress.selected).filter(([k]) => !missing.includes(k)));
      progress.revealed = progress.revealed.filter((k) => !missing.includes(k));
      await query(c, 'update attempts set redo_keys = $2, redo_opened_at = now(), progress = $3, updated_at = now() where id = $1', [attempt.id, JSON.stringify(keys), JSON.stringify(progress)]);
    }
    return { status: 200, body: await teamLessonState(c, attempt.teamId, attempt.id) };
  });
}
