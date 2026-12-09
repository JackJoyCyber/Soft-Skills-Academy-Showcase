// Day 4: approving a finished lesson (with an optional bonus or adjustment), voiding a decision,
// abandoning a lesson, opening a week early, and the team's history. Every change is a new row:
// a correction is a void plus, if needed, an adjustment; nothing is edited or deleted. Writes need
// an active session for the team (the database triggers enforce the same rule).
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getPool, query, tx, type Db } from './db.js';
import { requireAuth } from './auth.js';
import { HttpError, type ApiRequest, type ApiResult } from './http.js';
import { assertTeamAccessible, getActiveSession, parseTeamId } from './scope.js';
import { LEGACY_DECISIONS } from '../shared/constants.js';
import { closePractice, lessonFor, lessonForRun, lockAttempt, missingKeys, recordGrowth, requireSessionTeam, teamLessonState } from './lessons.js';
import { checkLessonCorrection, lessonEarnings } from '../shared/lessons.js';
import { CONTENT } from '../shared/generated/content.js';
import { REASON_MAX, REASON_MIN, checkAward, developmentFrom, isCorrection, isEmptyAward, type Award } from '../shared/progression.js';
import { approvedOutcomes } from './teams.js';
import { removableRuns } from './cleanup.js';
import type { AttemptStatus, HistoryAttempt, HistoryDecision, HistoryEvent, TeamHistory } from '../shared/types.js';

// Defined here, not imported: lessons.ts imports this module, so its values aren't ready at load time.
const uuid = z.string().uuid();
const reasonSchema = z.string().trim().min(REASON_MIN).max(REASON_MAX);
const awardSchema = z.object({
  xp: z.number().int().min(-1000).max(1000),
  traits: z.record(z.string().max(20), z.number().int().min(-100).max(100)),
  reason: z.string().max(1000),
});

// ---------------------------------------------------------------------------
// Approve
// ---------------------------------------------------------------------------
const approveSchema = z.object({ bonus: awardSchema.nullable().optional(), adjustment: awardSchema.nullable().optional() });

/**
 * Approve: kept for writes queued by an older page (completing a lesson now records its growth).
 * A bonus or adjustment sent with it is still applied if the growth was not yet recorded.
 */
export async function approveAttempt(req: ApiRequest, attemptId: string): Promise<ApiResult> {
  if (!uuid.safeParse(attemptId).success) throw new HttpError(404, 'no_attempt', 'Lesson not found.');
  const parsed = approveSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw new HttpError(400, 'invalid', 'The approval could not be read.');
  return tx(async (c) => {
    const { attempt, lesson } = await lockAttempt(c, attemptId, { active: false });
    if (attempt.status !== 'completed') throw new HttpError(409, 'not_completed', 'Complete the lesson first.');
    if (attempt.approvedAt) return { status: 200, body: await teamLessonState(c, attempt.teamId, attempt.id) }; // already recorded
    const p = CONTENT.progression;
    const bonus = isEmptyAward(parsed.data.bonus) ? null : (parsed.data.bonus as Award);
    const adjustment = isEmptyAward(parsed.data.adjustment) ? null : (parsed.data.adjustment as Award);
    if ((bonus || adjustment) && (await requireAuth(req)).role !== 'facilitator') {
      throw new HttpError(403, 'facilitator_only', 'Only the facilitator can add a bonus or an adjustment.');
    }
    if (adjustment && attempt.kind === 'replay') throw new HttpError(400, 'invalid', 'A replay earns nothing to adjust; use a replay bonus instead.');
    for (const [kind, award] of [['bonus', bonus], ['adjustment', adjustment]] as const) {
      const problem = award && checkAward(p, kind, award);
      if (problem) throw new HttpError(400, 'invalid', problem);
    }
    await recordGrowth(c, attempt, lesson, bonus, adjustment);
    return { status: 200, body: await teamLessonState(c, attempt.teamId, attempt.id) };
  });
}

// ---------------------------------------------------------------------------
// Discussion bonus (facilitator only): added after a lesson is completed, once per lesson, with a
// private reason. The client's write id becomes the ledger row's id, so a retry adds it once.
// ---------------------------------------------------------------------------
const bonusSchema = awardSchema.extend({ id: uuid });

export async function addBonus(req: ApiRequest, attemptId: string): Promise<ApiResult> {
  if (!uuid.safeParse(attemptId).success) throw new HttpError(404, 'no_attempt', 'Lesson not found.');
  const parsed = bonusSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw new HttpError(400, 'invalid', 'The bonus could not be read.');
  const { id, ...award } = parsed.data;
  return tx(async (c) => {
    const { attempt, lesson } = await lockAttempt(c, attemptId, { active: false });
    const again = await query(c, 'select 1 from progression_events where id = $1', [id]);
    if (again.length) return { status: 200, body: await teamLessonState(c, attempt.teamId, attempt.id) }; // retried request
    if (attempt.status !== 'completed') throw new HttpError(409, 'not_completed', 'Complete the lesson first.');
    await recordGrowth(c, attempt, lesson);
    const existing = await query(c, `select 1 from progression_events where attempt_id = $1 and kind = 'bonus'`, [attemptId]);
    if (existing.length) throw new HttpError(409, 'bonus_exists', 'This lesson already has a discussion bonus. Use a correction to change it.');
    const problem = checkAward(CONTENT.progression, 'bonus', award);
    if (problem) throw new HttpError(400, 'invalid', problem);
    if (isEmptyAward(award)) throw new HttpError(400, 'invalid', 'Add some XP or trait points for the bonus.');
    await query(
      c,
      `insert into progression_events (id, team_id, attempt_id, kind, xp, traits, ability, reason, decision_id)
       values ($1, $2, $3, 'bonus', $4, $5, null, $6, null)`,
      [id, attempt.teamId, attemptId, award.xp, JSON.stringify(award.traits), award.reason.trim()],
    );
    return { status: 200, body: await teamLessonState(c, attempt.teamId, attempt.id) };
  });
}

// ---------------------------------------------------------------------------
// Void a decision (with a reason). Before approval the decision simply drops out of the
// proposal (and, while the lesson is running, can be locked in again); after approval an
// offsetting ledger entry cancels what it earned.
// ---------------------------------------------------------------------------
export async function voidDecision(req: ApiRequest, decisionId: string): Promise<ApiResult> {
  if (!uuid.safeParse(decisionId).success) throw new HttpError(404, 'no_decision', 'Decision not found.');
  const parsed = z.object({ reason: reasonSchema }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Give a short reason for the void.');
  const reason = parsed.data.reason;
  return tx(async (c) => {
    const rows = await query<{ attempt_id: string }>(c, 'select attempt_id from decisions where id = $1', [decisionId]);
    if (!rows.length) throw new HttpError(404, 'no_decision', 'Decision not found.');
    const { attempt } = await lockAttempt(c, rows[0].attempt_id, { active: false });
    if (attempt.status === 'abandoned') throw new HttpError(409, 'attempt_closed', 'This lesson was abandoned; its decisions earn nothing already.');
    if (attempt.status === 'retaken') throw new HttpError(409, 'attempt_closed', 'This lesson was set aside to be retaken; its decisions earn nothing already.');
    const voided = await query<{ reason: string }>(c, 'select reason from decision_voids where decision_id = $1', [decisionId]);
    if (voided.length) {
      if (voided[0].reason === reason) return { status: 200, body: await teamLessonState(c, attempt.teamId, attempt.id) }; // retried
      throw new HttpError(409, 'already_voided', 'This decision has already been voided.');
    }
    // Steps won back before this void, so the recount below changes only what this void changes.
    const counts = attempt.approvedAt && attempt.kind === 'original';
    const before = counts ? await recoveryTarget(c, attempt.teamId) : 0;
    await query(c, 'insert into decision_voids (decision_id, team_id, reason) values ($1, $2, $3)', [decisionId, attempt.teamId, reason]);
    if (attempt.approvedAt) {
      const ev = await query<{ id: string }>(c, `select id from progression_events where decision_id = $1 and kind = 'decision'`, [decisionId]);
      if (ev.length) {
        await query(
          c,
          `insert into progression_events (id, team_id, attempt_id, kind, reason, ref_event_id) values ($1, $2, $3, 'void', $4, $5)`,
          [randomUUID(), attempt.teamId, attempt.id, reason, ev[0].id],
        );
      }
      if (counts) await reconcileRecovery(c, attempt.teamId, attempt.id, reason, before);
    }
    return { status: 200, body: await teamLessonState(c, attempt.teamId, attempt.id) };
  });
}

/** Recovery XP the team's live approved decisions earn under the streak rules. */
export async function recoveryTarget(c: Db, teamId: number): Promise<number> {
  const outcomes = (await approvedOutcomes(c, [teamId])).get(teamId) ?? [];
  return developmentFrom(CONTENT.progression, outcomes).recovered * CONTENT.progression.recovery.xpPerStep;
}

/**
 * After a void in an approved original lesson, move the team's recovery XP by exactly what the void
 * changed (`before` is the target just before it): void recovery rows that no longer hold (latest
 * first) and write a correcting row for any new step. Nothing is edited; the ledger stays add-only.
 * Only the change is applied, so lessons approved before recovery existed (no recovery rows) are
 * never paid for steps they were not owed then, and never pay back steps they never got.
 */
export async function reconcileRecovery(c: Db, teamId: number, attemptId: string, reason: string, before: number): Promise<void> {
  if (!CONTENT.progression.recovery.xpPerStep) return;
  const after = await recoveryTarget(c, teamId);
  const live = await query<{ id: string; xp: number }>(
    c,
    `select e.id, e.xp from scoped_progression_events e
      where e.team_id = $1 and e.kind = 'recovery'
        and not exists (select 1 from scoped_progression_events v where v.kind = 'void' and v.ref_event_id = e.id)
      order by e.created_at desc, e.id desc`,
    [teamId],
  );
  let held = live.reduce((sum, r) => sum + Number(r.xp), 0);
  const target = Math.max(0, held + after - before);
  const note = `Recovery recalculated after a void: ${reason}`.slice(0, REASON_MAX);
  for (const r of live) {
    if (held <= target) break;
    await query(
      c,
      `insert into progression_events (id, team_id, attempt_id, kind, reason, ref_event_id) values ($1, $2, $3, 'void', $4, $5)`,
      [randomUUID(), teamId, attemptId, note, r.id],
    );
    held -= Number(r.xp);
  }
  if (held < target) {
    await query(
      c,
      `insert into progression_events (id, team_id, attempt_id, kind, xp, reason) values ($1, $2, $3, 'recovery', $4, $5)`,
      [randomUUID(), teamId, attemptId, target - held, note],
    );
  }
}

// ---------------------------------------------------------------------------
// Correction outside a lesson: a facilitator adjustment (same limits, reason required) at any time
// during the team's session. An add-only ledger row with no lesson; a later correction undoes it.
// ---------------------------------------------------------------------------
const correctionSchema = z.object({ id: uuid, xp: awardSchema.shape.xp, traits: awardSchema.shape.traits, reason: reasonSchema, attemptId: uuid.nullish() });

export async function addCorrection(req: ApiRequest, teamRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(teamRaw);
  const parsed = correctionSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Give the change and a short reason.');
  const { id, xp, reason } = parsed.data;
  const traits = Object.fromEntries(Object.entries(parsed.data.traits).filter(([, v]) => v !== 0));
  const award: Award = { xp, traits, reason };
  if (isEmptyAward(award)) throw new HttpError(400, 'invalid', 'The correction changes nothing. Enter XP or trait points.');
  const problem = checkAward(CONTENT.progression, 'adjustment', award);
  if (problem) throw new HttpError(400, 'invalid', problem.replace('The adjustment', 'The correction'));
  const attemptId = parsed.data.attemptId ?? null;
  return tx(async (c) => {
    await requireSessionTeam(c, teamId);
    if (attemptId) {
      // A correction to a lesson: the team's own lesson, approved (an unapproved one is corrected
      // at approval, with an adjustment).
      const rows = await query<{ team_id: number; week: number; approved_at: Date | null; status: string; decision_count: number | null }>(c, 'select team_id, week, approved_at, status, decision_count from attempts where id = $1 for update', [attemptId]);
      if (!rows.length || Number(rows[0].team_id) !== teamId) throw new HttpError(404, 'no_attempt', 'Lesson not found.');
      if (!rows[0].approved_at) throw new HttpError(409, 'not_approved', 'This lesson is not finished yet: correct it once it is completed.');
      if (rows[0].status === 'retaken') throw new HttpError(409, 'retaken', 'This lesson was set aside to be retaken; correct the new run instead.');
      // The lesson's totals stay between 0 and what it can earn (a retried write is already counted: let it through).
      const lesson = lessonForRun(Number(rows[0].week), rows[0].decision_count);
      const again = await query(c, 'select 1 from progression_events where id = $1', [id]);
      if (lesson && !again.length) {
        const ledger = await query<{ id: string; kind: string; xp: number; traits: Record<string, number> }>(c, 'select id, kind, xp, traits from progression_events where attempt_id = $1', [attemptId]);
        const voids = await query<{ ref_event_id: string }>(c, `select ref_event_id from progression_events where team_id = $1 and kind = 'void' and ref_event_id is not null`, [teamId]);
        const limit = checkLessonCorrection(lessonEarnings(CONTENT.progression, lesson, ledger, new Set(voids.map((v) => v.ref_event_id))), award);
        if (limit) throw new HttpError(409, 'correction_limit', limit);
      }
    }
    await query(
      c,
      `insert into progression_events (id, team_id, attempt_id, kind, xp, traits, reason) values ($1, $2, $3, 'correction', $4, $5, $6)
       on conflict (id) do nothing`,
      [id, teamId, attemptId, xp, JSON.stringify(traits), reason],
    );
    return { status: 200, body: { ok: true } };
  });
}

// ---------------------------------------------------------------------------
// Abandon a lesson that was not approved: it earns nothing and the week opens again.
// ---------------------------------------------------------------------------
export async function abandonAttempt(req: ApiRequest, attemptId: string): Promise<ApiResult> {
  if (!uuid.safeParse(attemptId).success) throw new HttpError(404, 'no_attempt', 'Lesson not found.');
  const parsed = z.object({ reason: reasonSchema }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Give a short reason for abandoning the lesson.');
  return tx(async (c) => {
    const { attempt } = await lockAttempt(c, attemptId, { active: false });
    if (attempt.status === 'abandoned') return { status: 200, body: await teamLessonState(c, attempt.teamId) }; // retried
    if (attempt.approvedAt) throw new HttpError(409, 'already_approved', 'A completed lesson stays in the record; void a decision or correct the lesson instead.');
    await query(c, `update attempts set status = 'abandoned', abandon_reason = $2, updated_at = now() where id = $1`, [attemptId, parsed.data.reason]);
    return { status: 200, body: await teamLessonState(c, attempt.teamId) };
  });
}

// ---------------------------------------------------------------------------
// Retake: a completed lesson is set aside and the week opens again, to be played from the start and
// scored afresh. Nothing is edited or deleted: its decisions are voided, every ledger row it wrote
// (decisions, completion, focus traits, ability, bonus, adjustment, corrections) is offset by a void
// row, the streak count is recounted, and the attempt keeps its answers for the history with status
// 'retaken' and the reason. Facilitator only, in the team's session (training or corrections).
// ---------------------------------------------------------------------------
export async function retakeAttempt(req: ApiRequest, attemptId: string): Promise<ApiResult> {
  if (!uuid.safeParse(attemptId).success) throw new HttpError(404, 'no_attempt', 'Lesson not found.');
  const parsed = z.object({ reason: reasonSchema }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Give a short reason for the retake.');
  const reason = parsed.data.reason;
  return tx(async (c) => {
    const { attempt } = await lockAttempt(c, attemptId, { active: false });
    if (attempt.status === 'retaken') return { status: 200, body: await teamLessonState(c, attempt.teamId) }; // retried
    if (attempt.kind !== 'original' || attempt.status !== 'completed' || !attempt.approvedAt) {
      throw new HttpError(409, 'not_retakeable', 'Only a completed lesson can be retaken. A lesson still running can be abandoned instead.');
    }
    const before = await recoveryTarget(c, attempt.teamId);
    const note = `Lesson retaken: ${reason}`.slice(0, REASON_MAX);
    const live = await query<{ id: string }>(
      c,
      'select d.id from decisions d where d.attempt_id = $1 and not exists (select 1 from decision_voids v where v.decision_id = d.id)',
      [attempt.id],
    );
    for (const d of live) await query(c, 'insert into decision_voids (decision_id, team_id, reason) values ($1, $2, $3)', [d.id, attempt.teamId, note]);
    const rows = await query<{ id: string }>(
      c,
      `select e.id from progression_events e where e.attempt_id = $1 and e.kind not in ('void', 'recovery')
          and not exists (select 1 from progression_events v where v.kind = 'void' and v.ref_event_id = e.id)
        order by e.created_at, e.id`,
      [attempt.id],
    );
    for (const e of rows) {
      await query(c, `insert into progression_events (id, team_id, attempt_id, kind, reason, ref_event_id) values ($1, $2, $3, 'void', $4, $5)`, [randomUUID(), attempt.teamId, attempt.id, note, e.id]);
    }
    await query(c, `update attempts set status = 'retaken', retake_reason = $2, retaken_at = now(), updated_at = now() where id = $1`, [attempt.id, reason]);
    // A practice run of this week can't go on once the lesson itself is to be played again.
    await closePractice(c, attempt.teamId, attempt.week);
    await reconcileRecovery(c, attempt.teamId, attempt.id, note, before);
    return { status: 200, body: await teamLessonState(c, attempt.teamId) };
  });
}

// ---------------------------------------------------------------------------
// Open a week early (lesson-order override)
// ---------------------------------------------------------------------------
const unlockSchema = z.object({ week: z.number().int().min(1).max(8), reason: reasonSchema });

export async function unlockWeek(req: ApiRequest, teamRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(teamRaw);
  const parsed = unlockSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid', 'Choose a week and give a short reason.');
  const { week, reason } = parsed.data;
  return tx(async (c) => {
    await requireSessionTeam(c, teamId);
    const lesson = lessonFor(week);
    if (!lesson || lesson.status !== 'published') throw new HttpError(409, 'not_published', 'That week is not open yet.');
    await query(
      c,
      `insert into lesson_unlocks (id, team_id, week, reason) values ($1, $2, $3, $4) on conflict (team_id, week) do nothing`,
      [randomUUID(), teamId, week, reason],
    );
    return { status: 200, body: { ok: true } };
  });
}

// ---------------------------------------------------------------------------
// History (read through the scoped views, so a session only ever sees its own team)
// ---------------------------------------------------------------------------
export async function getHistory(_req: ApiRequest, teamRaw: string): Promise<ApiResult> {
  const teamId = parseTeamId(teamRaw);
  const db = getPool();
  assertTeamAccessible(await getActiveSession(db), teamId);
  const attempts = await query<{
    id: string;
    week: number;
    kind: 'original' | 'replay';
    status: AttemptStatus;
    started_at: Date;
    completed_at: Date | null;
    approved_at: Date | null;
    abandon_reason: string | null;
    retake_reason: string | null;
    retaken_at: Date | null;
    decision_count: number | null;
  }>(db, 'select id, week, kind, status, started_at, completed_at, approved_at, abandon_reason, retake_reason, retaken_at, decision_count from scoped_attempts where team_id = $1 order by started_at desc', [teamId]);
  const decisions = await query<{ id: string; attempt_id: string; decision_key: string; choice_key: string; rating: string; xp: number; created_at: Date; void_reason: string | null; voided_at: Date | null }>(
    db,
    `select d.id, d.attempt_id, d.decision_key, d.choice_key, d.rating, d.xp, d.created_at, v.reason as void_reason, v.created_at as voided_at
       from scoped_decisions d left join scoped_decision_voids v on v.decision_id = d.id
      where d.team_id = $1 order by d.created_at, d.id`,
    [teamId],
  );
  const events = await query<{ id: string; attempt_id: string | null; kind: HistoryEvent['kind']; xp: number; traits: Record<string, number>; ability: string | null; reason: string | null; decision_id: string | null; ref_event_id: string | null; created_at: Date }>(
    db,
    `select id, attempt_id, kind, xp, traits, ability, reason, decision_id, ref_event_id, created_at from scoped_progression_events
      where team_id = $1 order by created_at, array_position(array['decision','completion','focus','ability','recovery','bonus','adjustment','void'], kind), id`,
    [teamId],
  );
  const unlocks = await query<{ week: number; reason: string | null; created_at: Date }>(
    db,
    'select week, reason, created_at from scoped_lesson_unlocks where team_id = $1 order by created_at',
    [teamId],
  );
  const voidedRows = new Set(events.filter((e) => e.kind === 'void' && e.ref_event_id).map((e) => e.ref_event_id!));
  const removable = removableRuns(
    attempts.map((a) => ({ id: a.id, week: Number(a.week), kind: a.kind, status: a.status })),
    events,
    new Map(decisions.map((d) => [d.id, d.attempt_id])),
  );
  const history: TeamHistory = {
    teamId,
    attempts: attempts.map(
      (a): HistoryAttempt => ({
        id: a.id,
        week: Number(a.week),
        decisionCount: a.decision_count == null ? LEGACY_DECISIONS : Number(a.decision_count),
        kind: a.kind,
        status: a.status,
        startedAt: a.started_at.toISOString(),
        completedAt: a.completed_at?.toISOString() ?? null,
        approvedAt: a.approved_at?.toISOString() ?? null,
        abandonReason: a.abandon_reason,
        retakeReason: a.retake_reason,
        retakenAt: a.retaken_at?.toISOString() ?? null,
        earnings:
          a.kind === 'original' && a.status === 'completed' && a.approved_at && lessonForRun(Number(a.week), a.decision_count)
            ? lessonEarnings(CONTENT.progression, lessonForRun(Number(a.week), a.decision_count)!, events.filter((e) => e.attempt_id === a.id), voidedRows)
            : null,
        removable: removable.has(a.id),
        redoPending:
          a.kind === 'original' && a.status === 'completed' && a.approved_at
            ? missingKeys(lessonForRun(Number(a.week), a.decision_count)!, decisions.filter((d) => d.attempt_id === a.id && !d.void_reason).map((d) => ({ decisionKey: d.decision_key })))
            : [],
        decisions: decisions
          .filter((d) => d.attempt_id === a.id)
          .map(
            (d): HistoryDecision => ({
              id: d.id,
              decisionKey: d.decision_key,
              choiceKey: d.choice_key,
              rating: d.rating,
              xp: d.xp,
              createdAt: d.created_at.toISOString(),
              voided: d.void_reason ? { reason: d.void_reason, at: d.voided_at!.toISOString() } : null,
            }),
          ),
        events: events
          .filter((e) => e.attempt_id === a.id && e.kind !== 'correction')
          .map(
            (e): HistoryEvent => ({
              id: e.id,
              kind: e.kind,
              xp: e.xp,
              traits: e.traits,
              ability: e.ability,
              reason: e.reason,
              decisionId: e.decision_id,
              refEventId: e.ref_event_id,
              createdAt: e.created_at.toISOString(),
            }),
          ),
      }),
    ),
    unlocks: unlocks.map((u) => ({ week: Number(u.week), reason: u.reason, at: u.created_at.toISOString() })),
    corrections: events.filter((e) => isCorrection(e) && !events.some((v) => v.kind === 'void' && v.ref_event_id === e.id)).map((e) => ({
      id: e.id,
      xp: e.xp,
      traits: e.traits,
      reason: e.reason ?? '',
      at: e.created_at.toISOString(),
      attemptId: e.attempt_id,
      week: e.attempt_id ? Number(attempts.find((a) => a.id === e.attempt_id)?.week ?? 0) || null : null,
    })),
  };
  return { status: 200, body: history };
}
