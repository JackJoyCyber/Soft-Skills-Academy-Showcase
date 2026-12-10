// The Academy catalog, read by the stage and Admin (pure; no zod, so the browser bundle can use it).
// Academy → School → Course → Track → Module (migration 012_academy.sql, server/academy.ts).
import type { Progression } from './schema.js';
import type { AcademyCatalog, AcademyCourse, AcademyModule, AcademySchool, EarnedSignature, SchoolResult, TeamIdentity, TeamProgressSummary, TrackKind } from './types.js';

export const TRACK_LABEL: Record<TrackKind, string> = { familiarity: 'Familiarity', job: 'Job training' };
export const TRACK_MEANING: Record<TrackKind, string> = {
  familiarity: 'Understand, recognize, hand off',
  job: 'Familiarity plus procedures and doing',
};

/** A Familiarity track holds the course's familiarity modules; a Job training track holds all of them. */
export function modulesForTrack(course: AcademyCourse, kind: TrackKind): AcademyModule[] {
  return kind === 'job' ? course.modules : course.modules.filter((m) => m.tag === 'familiarity');
}

export function findSchool(academy: AcademyCatalog, id: string | null): AcademySchool | null {
  return academy.schools.find((s) => s.id === id) ?? null;
}

export function findCourse(academy: AcademyCatalog, id: string | null): AcademyCourse | null {
  for (const s of academy.schools) for (const c of s.courses) if (c.id === id) return c;
  return null;
}

/** The school of the team's home department, if it has one. */
export function homeSchool(academy: AcademyCatalog, team: Pick<TeamIdentity, 'departmentId'> | null | undefined): AcademySchool | null {
  if (!team?.departmentId) return null;
  return academy.schools.find((s) => s.departmentId === team.departmentId) ?? null;
}

export function departmentName(academy: AcademyCatalog, id: string | null | undefined): string | null {
  return academy.departments.find((d) => d.id === id)?.name ?? null;
}

/** "8 weekly lessons", "9 modules", "No modules yet". */
export function moduleCountLabel(course: AcademyCourse): string {
  const n = course.modules.length;
  if (!n) return 'No modules yet';
  if (course.player === 'office') return `${n} weekly ${n === 1 ? 'lesson' : 'lessons'}`;
  return `${n} ${n === 1 ? 'module' : 'modules'}`;
}

/** Who a school is for: every team, or one department. */
export function schoolAudience(academy: AcademyCatalog, school: AcademySchool): string {
  return school.departmentId ? `${departmentName(academy, school.departmentId) ?? 'Department'} department` : 'Every team';
}

/**
 * A course's meter for one team (Academy Stage 2): modules completed of all. Soft Skills counts its completed
 * weekly lessons; a module course its completed modules. Null for a course that isn't open.
 */
export function courseMeter(course: AcademyCourse, progress: TeamProgressSummary | null | undefined): { done: number; total: number } | null {
  if (course.status !== 'open' || !course.modules.length) return null;
  const total = course.modules.length;
  if (course.player === 'office') {
    const weeks = new Set(course.modules.map((m) => m.week));
    return { done: (progress?.completedWeeks ?? []).filter((w) => weeks.has(w)).length, total };
  }
  // A module course counts the modules ready to play (published): one not written yet is no work to do, so it
  // never holds a team's stage back (Academy Stage 3).
  const ready = course.modules.filter((m) => m.ready);
  if (!ready.length) return null;
  const positions = new Set(ready.map((m) => m.position));
  return { done: (progress?.modules?.[course.id]?.done ?? []).filter((p) => positions.has(p)).length, total: ready.length };
}

/** A school's meter: the meters of its open courses, added up. Null when none is open. */
export function schoolMeter(school: AcademySchool, progress: TeamProgressSummary | null | undefined): { done: number; total: number } | null {
  const meters = school.courses.map((c) => courseMeter(c, progress)).filter((m): m is { done: number; total: number } => !!m);
  if (!meters.length) return null;
  return meters.reduce((a, b) => ({ done: a.done + b.done, total: a.total + b.total }), { done: 0, total: 0 });
}

// ---------------------------------------------------------------------------
// Growth across schools (Academy Stage 3, migration 014). Pure: the server builds the team's progress
// with these, and the tests check them.
// ---------------------------------------------------------------------------
type Meter = { done: number; total: number };
const add = (a: Meter, b: Meter): Meter => ({ done: a.done + b.done, total: a.total + b.total });

/** The schools a team takes: the Organization-wide school and its home department's school. */
export function schoolsFor(academy: AcademyCatalog, departmentId: string | null | undefined): AcademySchool[] {
  return academy.schools.filter((s) => s.departmentId === null || (!!departmentId && s.departmentId === departmentId));
}

/** Lessons and modules completed of all the open courses in the team's schools. */
export function overallOf(academy: AcademyCatalog, departmentId: string | null | undefined, progress: TeamProgressSummary | null | undefined): Meter {
  return schoolsFor(academy, departmentId)
    .map((s) => schoolMeter(s, progress))
    .filter((m): m is Meter => !!m)
    .reduce(add, { done: 0, total: 0 });
}

/** Lessons and modules completed in every open course, the team's or not (the floor's guard). */
export function completedEverywhere(academy: AcademyCatalog, progress: TeamProgressSummary | null | undefined): number {
  return academy.schools.reduce((n, s) => n + (schoolMeter(s, progress)?.done ?? 0), 0);
}

/**
 * The stage for a share of the work. The thresholds are out of the eight Soft Skills lessons (2 Developing,
 * 5 Capable, 8 Leader) and scale to all of the team's courses, so with Soft Skills alone nothing changes and
 * the last stage needs every course.
 */
export function stageForShare(p: Progression, done: number, total: number) {
  const full = p.stages[p.stages.length - 1].lessonsCompleted || 1;
  let current = p.stages[0];
  if (total <= 0) return current;
  for (const s of p.stages) if (done * full >= s.lessonsCompleted * total) current = s;
  return current;
}

/**
 * The stage earned (before the falling-behind look): the share of the team's work, never below the stage it
 * had reached (`floor`) while it still has as much work completed as it had then.
 */
export function earnedStageFor(p: Progression, overall: Meter, completedAll: number, floor: { stage: number; units: number }): number {
  const share = stageForShare(p, overall.done, overall.total).stage;
  return completedAll >= floor.units ? Math.max(share, floor.stage) : share;
}

/** XP a completed module earns: per right answer, plus completion. */
export function moduleXpFor(p: Progression, right: number): number {
  return right * p.modules.xpPerRight + p.modules.completionXp;
}

/** Per school with an open course: XP earned there (the ledger's per course, plus module XP) and its meter. */
export function schoolResultsFor(academy: AcademyCatalog, progress: TeamProgressSummary, ledgerXpByCourse: Record<string, number>): Record<string, SchoolResult> {
  const out: Record<string, SchoolResult> = {};
  for (const school of academy.schools) {
    const meter = schoolMeter(school, progress);
    if (!meter) continue;
    let xp = 0;
    for (const c of school.courses) xp += (ledgerXpByCourse[c.id] ?? 0) + (progress.modules?.[c.id]?.xp ?? 0);
    out[school.id] = { xp: Math.max(0, xp), done: meter.done, total: meter.total };
  }
  return out;
}

/** Schools whose open courses are all completed: each adds its signature item. */
export function signaturesFor(academy: AcademyCatalog, progress: TeamProgressSummary | null | undefined): EarnedSignature[] {
  return academy.schools
    .filter((s) => {
      const m = schoolMeter(s, progress);
      return !!m && m.total > 0 && m.done >= m.total;
    })
    .map((s) => ({ schoolId: s.id, name: s.signatureName, icon: s.signatureIcon }));
}
