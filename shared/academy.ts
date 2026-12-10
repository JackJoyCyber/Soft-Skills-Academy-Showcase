// The Academy catalog, read by the stage and Admin (pure; no zod, so the browser bundle can use it).
// Academy → School → Course → Track → Module (migration 012_academy.sql, server/academy.ts).
import type { AcademyCatalog, AcademyCourse, AcademyModule, AcademySchool, TeamIdentity, TeamProgressSummary, TrackKind } from './types.js';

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
  const positions = new Set(course.modules.map((m) => m.position));
  return { done: (progress?.modules?.[course.id]?.done ?? []).filter((p) => positions.has(p)).length, total };
}

/** A school's meter: the meters of its open courses, added up. Null when none is open. */
export function schoolMeter(school: AcademySchool, progress: TeamProgressSummary | null | undefined): { done: number; total: number } | null {
  const meters = school.courses.map((c) => courseMeter(c, progress)).filter((m): m is { done: number; total: number } => !!m);
  if (!meters.length) return null;
  return meters.reduce((a, b) => ({ done: a.done + b.done, total: a.total + b.total }), { done: 0, total: 0 });
}
