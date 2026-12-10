import type { Db } from './db.js';
import { query } from './db.js';
import { CONTENT } from '../shared/generated/content.js';
import { LESSONS } from '../shared/generated/lessons.js';
import { levelForXp, lookForStage, totalsFromLedger, type LedgerEvent, type Outcome } from '../shared/progression.js';
import { completedEverywhere, earnedStageFor, overallOf, schoolResultsFor, signaturesFor } from '../shared/academy.js';
import type { TeamIdentity, TeamProgressSummary } from '../shared/types.js';
import { LEGACY_DECISIONS, REMOVED_KEEP_DAYS } from '../shared/constants.js';
import { loadModuleProgress } from './modules.js';
import { loadAcademy } from './academy.js';

interface TeamRow {
  id: number;
  team_name: string;
  character_name: string;
  character_id: string;
  pronoun_subject: string;
  pronoun_object: string;
  pronoun_possessive: string;
  palette_key: string;
  department_id: string | null;
}

export function toIdentity(r: TeamRow): TeamIdentity {
  return {
    id: Number(r.id),
    teamName: r.team_name,
    characterName: r.character_name,
    characterId: r.character_id,
    pronouns: { subject: r.pronoun_subject, object: r.pronoun_object, possessive: r.pronoun_possessive },
    paletteKey: r.palette_key,
    departmentId: r.department_id ?? null,
  };
}

/** Active teams (the ring). */
export async function loadIdentities(db: Db): Promise<TeamIdentity[]> {
  const rows = await query<TeamRow>(db, 'select * from teams where archived_at is null order by id');
  return rows.map(toIdentity);
}

/** Every history row needs a session of that team, so a team with no session has no history. */
export const HAS_HISTORY = (alias: string) =>
  `(exists (select 1 from training_sessions s where s.team_id = ${alias}.id)
    or exists (select 1 from seat_runs sr join seats st on st.id = sr.seat_id where st.team_id = ${alias}.id))`; // or a seat of it has played (Academy Stage 4)
/** Still within the days Bring back is offered. */
export const RESTORABLE = (alias: string) => `${alias}.archived_at > now() - make_interval(days => ${REMOVED_KEEP_DAYS})`;

/**
 * Removed teams (identity only): every one can be brought back for REMOVED_KEEP_DAYS; after that a team
 * with history stays listed (its results stay readable), one without is gone (deleted by `purgeRemoved`).
 */
export async function loadArchived(db: Db): Promise<TeamIdentity[]> {
  const rows = await query<TeamRow & { archived_at: Date; has_history: boolean; restorable: boolean }>(
    db,
    `select t.*, ${HAS_HISTORY('t')} as has_history, ${RESTORABLE('t')} as restorable from teams t
      where t.archived_at is not null and (${HAS_HISTORY('t')} or ${RESTORABLE('t')})
      order by t.archived_at desc, t.id`,
  );
  return rows.map((r) => ({
    ...toIdentity(r),
    archivedAt: r.archived_at.toISOString(),
    restorableUntil: r.restorable ? new Date(r.archived_at.getTime() + REMOVED_KEEP_DAYS * 86_400_000).toISOString() : null,
    hasHistory: r.has_history,
  }));
}

/**
 * Each team's approved decisions in the order they were made (original lessons only, voided ones
 * left out): hit = the strongest move. `exceptAttempt` leaves one lesson out (the one being approved).
 */
export async function approvedOutcomes(db: Db, teamIds: number[], exceptAttempt: string | null = null): Promise<Map<number, Outcome[]>> {
  const rows = await query<{ team_id: number; attempt_id: string; week: number; decision_key: string; rating: string }>(
    db,
    `select a.team_id, a.id as attempt_id, a.week, d.decision_key, d.rating
       from scoped_decisions d join scoped_attempts a on a.id = d.attempt_id
      where a.team_id = any($1::smallint[]) and a.kind = 'original' and a.status = 'completed' and a.approved_at is not null
        and ($2::uuid is null or a.id <> $2::uuid)
        and not exists (select 1 from scoped_decision_voids v where v.decision_id = d.id)
      order by a.completed_at, a.id, d.created_at, d.id`,
    [teamIds, exceptAttempt],
  );
  // Lessons count in the order they were completed; within a lesson the decisions count in lesson
  // order (a void and re-lock gives a later decision an earlier created_at).
  const position = (week: number, key: string) => {
    const i = LESSONS.find((l) => l.week === Number(week))?.decisions.findIndex((d) => d.key === key) ?? -1;
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const out = new Map<number, Outcome[]>();
  let group: typeof rows = [];
  const flush = () => {
    group.sort((a, b) => position(a.week, a.decision_key) - position(b.week, b.decision_key));
    for (const r of group) {
      const id = Number(r.team_id);
      if (!out.has(id)) out.set(id, []);
      out.get(id)!.push(r.rating === 'strongest' ? 'hit' : 'miss');
    }
    group = [];
  };
  for (const r of rows) {
    if (group.length && group[0].attempt_id !== r.attempt_id) flush();
    group.push(r);
  }
  flush();
  return out;
}

/**
 * Progress for the given teams, read only through the scoped views. While a session is
 * active, the views return nothing for other teams even if they are requested here.
 */
export async function loadProgress(db: Db, teamIds: number[]): Promise<Map<number, TeamProgressSummary>> {
  const p = CONTENT.progression;
  const events = await query<{
    id: string;
    team_id: number;
    kind: LedgerEvent['kind'];
    xp: number;
    traits: Record<string, number>;
    ability: string | null;
    ref_event_id: string | null;
    course_id: string;
  }>(
    db,
    `select id, team_id, kind, xp, traits, ability, ref_event_id, course_id
       from scoped_progression_events where team_id = any($1::smallint[]) order by created_at, id`,
    [teamIds],
  );
  const completed = await query<{ team_id: number; week: number; approved: boolean }>(
    db,
    `select team_id, week, approved_at is not null as approved from scoped_attempts
      where team_id = any($1::smallint[]) and kind = 'original' and status = 'completed'`,
    [teamIds],
  );
  const pending = await query<{ team_id: number; week: number }>(
    db,
    `select team_id, week from scoped_attempts
      where team_id = any($1::smallint[]) and status = 'completed' and approved_at is null order by completed_at`,
    [teamIds],
  );
  const retaken = await query<{ team_id: number; week: number }>(
    db,
    `select distinct team_id, week from scoped_attempts a
      where team_id = any($1::smallint[]) and kind = 'original' and status = 'retaken'
        and not exists (select 1 from scoped_attempts b where b.team_id = a.team_id and b.week = a.week and b.kind = 'original' and b.status = 'completed')`,
    [teamIds],
  );
  // Completed lessons with a question voided and not answered again yet (a redo is waiting).
  const answered = await query<{ team_id: number; week: number; live: string; planned: number }>(
    db,
    `select a.team_id, a.week, coalesce(a.decision_count, ${LEGACY_DECISIONS}) as planned, count(d.id) filter (where d.id is not null and not exists (select 1 from scoped_decision_voids v where v.decision_id = d.id)) as live
       from scoped_attempts a left join scoped_decisions d on d.attempt_id = a.id
      where a.team_id = any($1::smallint[]) and a.kind = 'original' and a.status = 'completed' and a.approved_at is not null
      group by a.team_id, a.week, a.decision_count`,
    [teamIds],
  );
  const unlocks = await query<{ team_id: number; week: number }>(
    db,
    'select team_id, week from scoped_lesson_unlocks where team_id = any($1::smallint[]) order by week',
    [teamIds],
  );
  const visible = await query<{ team_id: number; department_id: string | null; stage_floor: number; stage_floor_units: number }>(
    db,
    `select id as team_id, department_id, stage_floor, stage_floor_units from teams where id = any($1::smallint[])
       and (active_session_team() is null or id = active_session_team())`,
    [teamIds],
  );

  const outcomes = await approvedOutcomes(db, teamIds);
  // The Soft Skills school's falling-behind setting.
  const behind = await query<{ behind_look: boolean }>(
    db,
    `select coalesce((select s.behind_look from courses c join schools s on s.id = c.school_id where c.id = 'soft-skills'), true) as behind_look`,
  );
  const behindLook = behind[0]?.behind_look !== false;
  const modules = await loadModuleProgress(db, teamIds);
  const academy = await loadAcademy(db);

  const out = new Map<number, TeamProgressSummary>();
  for (const row of visible) {
    const id = Number(row.team_id);
    const ledger: LedgerEvent[] = events
      .filter((e) => Number(e.team_id) === id)
      .map((e) => ({ id: e.id, kind: e.kind, xp: e.xp, traits: e.traits, ability: e.ability, refEventId: e.ref_event_id }));
    const totals = totalsFromLedger(p, ledger);
    const mine = completed.filter((c) => Number(c.team_id) === id);
    const weeks = mine.map((c) => Number(c.week)).sort((a, b) => a - b);
    const approved = mine.filter((c) => c.approved).length;
    const mineModules = modules.get(id) ?? {};
    // One team XP pool (Academy Stage 3): the ledger (Soft Skills) plus the completed modules.
    const moduleXp = Object.values(mineModules).reduce((n, c) => n + (c.xp ?? 0), 0);
    const xp = totals.xp + moduleXp;
    const lvl = levelForXp(p, xp);
    // Growth counts once approved: the character follows the approved decisions (strongest moves,
    // setbacks and streaks; shared/progression.ts).
    const mineOutcomes = outcomes.get(id) ?? [];
    // Week → how many of its questions wait to be answered again.
    const redo: Record<number, number> = {};
    for (const r of answered) {
      if (Number(r.team_id) !== id) continue;
      const waiting = Number(r.planned) - Number(r.live);
      if (waiting > 0) redo[Number(r.week)] = waiting;
    }
    const summary: TeamProgressSummary = {
      xp,
      level: lvl.level,
      levelFloor: lvl.currentFloor,
      nextLevelAt: lvl.nextAt,
      stage: 1,
      stageName: p.stages[0].name,
      lessonsCompleted: weeks.length,
      completedWeeks: weeks,
      lessonsApproved: approved,
      outcomes: mineOutcomes,
      steps: 0,
      par: 0,
      rough: false,
      mess: 0,
      awaitingApproval: pending.filter((r) => Number(r.team_id) === id).map((r) => Number(r.week)),
      unlockedWeeks: unlocks.filter((r) => Number(r.team_id) === id).map((r) => Number(r.week)),
      redoWeeks: Object.keys(redo).map(Number).sort((a, b) => a - b),
      redoQuestions: redo,
      retakenWeeks: retaken.filter((r) => Number(r.team_id) === id).map((r) => Number(r.week)).sort((a, b) => a - b),
      abilities: totals.abilities,
      modules: mineModules,
      traits: totals.traits,
    };
    // The outfit stage follows overall progress on the team's courses, never below the stage it had
    // reached (migration 014); the falling-behind look then applies as before.
    const overall = overallOf(academy, row.department_id, summary);
    const earned = earnedStageFor(p, overall, completedEverywhere(academy, summary), {
      stage: Number(row.stage_floor ?? 1),
      units: Number(row.stage_floor_units ?? 0),
    });
    const look = lookForStage(p, mineOutcomes, earned, behindLook);
    // XP per course follows the ledger's own rules (voided rows and their voids left out).
    const xpByCourse: Record<string, number> = {};
    const courseOf = new Map(events.map((e) => [e.id, e.course_id]));
    for (const course of new Set(courseOf.values())) {
      xpByCourse[course] = totalsFromLedger(p, ledger.filter((e) => courseOf.get(e.id) === course)).xp;
    }
    Object.assign(summary, {
      stage: look.stage,
      stageName: look.stageName,
      steps: look.dev.steps,
      par: look.dev.par,
      rough: look.rough,
      mess: look.mess,
      earnedStage: earned,
      overall,
      schools: schoolResultsFor(academy, summary, xpByCourse),
      signatures: signaturesFor(academy, summary),
    });
    out.set(id, summary);
  }
  return out;
}

/**
 * Raise the team's stage floor to the stage it has earned now (migration 014), with the work it has
 * completed then (only when the stage goes up): called whenever a lesson or a module is completed and when its home department changes, so
 * a course opened or assigned later never lowers a stage already reached.
 */
export async function raiseStageFloor(db: Db, teamId: number): Promise<void> {
  const progress = (await loadProgress(db, [teamId])).get(teamId);
  if (!progress?.earnedStage) return;
  const academy = await loadAcademy(db);
  const units = completedEverywhere(academy, progress);
  await query(
    db,
    `update teams set stage_floor = $2, stage_floor_units = $3
      where id = $1 and stage_floor < $2`,
    [teamId, progress.earnedStage, units],
  );
}
