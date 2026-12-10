// Learner seats and solo, self-paced play (Academy Stage 4; migration 016_seats.sql, server/seats.ts).
// Pure: the server, the learner pages and the tests use it. The browser must not import zod, so only
// types come from schema.ts.
//
// A seat is anonymous (a generated handle and look, never a name), signs in with a code shown once, and
// plays module courses on its own: its own points, path and character, never mixed with its team's.
import type { ChoiceKey, ModuleContent, Progression, TermCard } from './schema.js';
import type { AcademyCatalog, AcademyCourse, CourseModuleProgress, EarnedSignature, ModuleRunKind, ModuleRunStatus, TeamProgressSummary } from './types.js';
import { courseMeter, earnedStageFor } from './academy.js';
import { levelForXp } from './progression.js';
import { moduleBlockedBy } from './modules.js';

/** Active seats one team may hold. */
export const MAX_SEATS_PER_TEAM = 12;

// ---------------------------------------------------------------------------
// Sign-in codes: twelve characters in three groups (ABCD-EFGH-JKLM), no 0/O or 1/I. The first group
// is the tag that finds the seat; the whole code is kept only as a hash.
// ---------------------------------------------------------------------------
export const SEAT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const SEAT_CODE_LENGTH = 12;

/** What the learner typed, as the code is stored: upper case, without spaces or dashes; null if it can't be a code. */
export function normalizeSeatCode(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 40) return null;
  const s = input.toUpperCase().replace(/[\s-]/g, '').replace(/0/g, 'O').replace(/1/g, 'I');
  // O and I are not in the alphabet either: a code never holds them, so such an entry is simply wrong.
  if (s.length !== SEAT_CODE_LENGTH || [...s].some((ch) => !SEAT_CODE_ALPHABET.includes(ch))) return null;
  return s;
}

export function formatSeatCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}`;
}

/** A new code from random bytes (one byte per character; 32 letters, so no bias). */
export function seatCodeFrom(bytes: Uint8Array): string {
  return [...bytes.slice(0, SEAT_CODE_LENGTH)].map((b) => SEAT_CODE_ALPHABET[b % SEAT_CODE_ALPHABET.length]).join('');
}

// ---------------------------------------------------------------------------
// Handles: two plain words and a number ("Quiet Otter 27"). Never a person's name.
// ---------------------------------------------------------------------------
const HANDLE_FIRST = ['Amber', 'Bright', 'Calm', 'Clever', 'Copper', 'Coral', 'Dusty', 'Eager', 'Gentle', 'Golden', 'Hazel', 'Indigo', 'Jade', 'Keen', 'Lively', 'Maple', 'Mellow', 'Misty', 'Nimble', 'Quiet', 'Rapid', 'Silver', 'Steady', 'Sunny', 'Swift', 'Tidy', 'Velvet', 'Witty'];
const HANDLE_SECOND = ['Badger', 'Comet', 'Cedar', 'Falcon', 'Fern', 'Finch', 'Harbor', 'Heron', 'Lantern', 'Lark', 'Maple', 'Meadow', 'Otter', 'Pebble', 'Pine', 'Quill', 'Raven', 'River', 'Robin', 'Sparrow', 'Summit', 'Thistle', 'Tide', 'Willow', 'Wren'];

/** A handle from three random numbers in [0, 1). */
export function seatHandle(a: number, b: number, c: number): string {
  const first = HANDLE_FIRST[Math.floor(a * HANDLE_FIRST.length) % HANDLE_FIRST.length];
  let second = HANDLE_SECOND[Math.floor(b * HANDLE_SECOND.length) % HANDLE_SECOND.length];
  if (second === first) second = 'Otter';
  return `${first} ${second} ${10 + (Math.floor(c * 90) % 90)}`;
}

// ---------------------------------------------------------------------------
// The self-paced copy of a module: written learner text in place of the spoken script, and no answers
// (the server reveals each one after the learner has answered it).
// ---------------------------------------------------------------------------
export interface LearnerQuestion {
  id: string;
  part: 'caller' | 'recall';
  /** What the caller says (caller decisions only). */
  caller: string | null;
  question: string;
  choices: { key: ChoiceKey; text: string }[];
}

export interface LearnerModule {
  course: string;
  position: number;
  title: string;
  /** Estimated minutes at one's own pace. */
  minutes: number;
  intro: { headline: string; points: string[]; read: string };
  terms: Omit<TermCard, 'ask'>[];
  questions: LearnerQuestion[];
  wrap: { takeaway: string; read: string };
}

export function learnerModule(m: ModuleContent): LearnerModule {
  return {
    course: m.course,
    position: m.position,
    title: m.title,
    minutes: m.minutes.self,
    intro: { headline: m.intro.headline, points: m.intro.points, read: m.intro.learner },
    terms: m.terms.map(({ ask: _ask, ...t }) => t),
    questions: [
      ...m.decisions.map((d) => ({ id: d.id, part: 'caller' as const, caller: d.caller, question: d.question, choices: d.choices })),
      ...m.recall.map((r) => ({ id: r.id, part: 'recall' as const, caller: null, question: r.prompt, choices: r.choices })),
    ],
    wrap: { takeaway: m.wrap.takeaway, read: m.wrap.learner },
  };
}

/** What is shown once a question has been answered: the explanation, and who handles it (caller decisions). */
export function revealFor(m: ModuleContent, item: string): { explain: string; handledBy: string | null } {
  const d = m.decisions.find((x) => x.id === item);
  if (d) return { explain: d.explain, handledBy: d.handledBy };
  return { explain: m.recall.find((x) => x.id === item)?.why ?? '', handledBy: null };
}

export type LearnerStep = 'intro' | `term:${string}` | `q:${string}` | 'wrap' | 'summary';

export function learnerSteps(m: LearnerModule): LearnerStep[] {
  return ['intro', ...m.terms.map((t) => `term:${t.id}` as const), ...m.questions.map((q) => `q:${q.id}` as const), 'wrap', 'summary'];
}

export interface SeatAnswer {
  id: string;
  item: string;
  choice: ChoiceKey;
  answer: ChoiceKey;
  correct: boolean;
  explain: string;
  handledBy: string | null;
}

export interface SeatRunInfo {
  id: string;
  courseId: string;
  module: number;
  kind: ModuleRunKind;
  status: ModuleRunStatus;
  step: string;
  startedAt: string;
  completedAt: string | null;
  answers: SeatAnswer[];
}

// ---------------------------------------------------------------------------
// A seat's own progress
// ---------------------------------------------------------------------------
export interface SeatModuleState {
  position: number;
  title: string;
  minutes: number;
  /** start: can begin; locked: another module comes first; running: in progress; done: completed. */
  state: 'start' | 'locked' | 'running' | 'done';
  blockedBy: number | null;
  score: { right: number; total: number } | null;
}

export interface SeatCourseProgress {
  id: string;
  title: string;
  schoolId: string;
  schoolTitle: string;
  done: number;
  total: number;
  xp: number;
  /** Estimated minutes left at one's own pace. */
  minutesLeft: number;
  modules: SeatModuleState[];
}

export interface SeatProgress {
  xp: number;
  level: number;
  levelFloor: number;
  nextLevelAt: number | null;
  stage: number;
  stageName: string;
  /** Modules completed of all the seat's assigned courses. */
  overall: { done: number; total: number };
  signatures: EarnedSignature[];
  courses: SeatCourseProgress[];
  running: { id: string; courseId: string; module: number; kind: ModuleRunKind } | null;
}

/** Courses a seat can take on its own: open module courses with something ready to play. */
export function soloCourses(academy: AcademyCatalog): AcademyCourse[] {
  return academy.schools.flatMap((s) => s.courses).filter((c) => c.player === 'modules' && c.status === 'open' && c.modules.some((m) => m.ready));
}

/** The courses a new seat starts with: the solo courses of the Organization-wide school and its team's home school. */
export function defaultSeatCourses(academy: AcademyCatalog, departmentId: string | null | undefined): string[] {
  const schools = new Set(academy.schools.filter((s) => s.departmentId === null || (!!departmentId && s.departmentId === departmentId)).map((s) => s.id));
  return soloCourses(academy).filter((c) => schools.has(c.schoolId)).map((c) => c.id);
}

export function seatProgressOf(
  p: Progression,
  academy: AcademyCatalog,
  seat: { courses: readonly string[]; stageFloor: number; stageFloorUnits: number },
  modules: Record<string, CourseModuleProgress>,
  /** Course → module → estimated minutes at one's own pace. */
  minutes: Record<string, Record<number, number>> = {},
): SeatProgress {
  const pseudo = { modules } as TeamProgressSummary;
  const solo = soloCourses(academy);
  const assigned = solo.filter((c) => seat.courses.includes(c.id));
  const meterOf = (c: AcademyCourse) => courseMeter(c, pseudo) ?? { done: 0, total: 0 };
  const overall = assigned.map(meterOf).reduce((a, b) => ({ done: a.done + b.done, total: a.total + b.total }), { done: 0, total: 0 });
  // Everything the seat has completed, assigned now or not: the floor holds while that much is still there.
  const completedAll = solo.map(meterOf).reduce((n, m) => n + m.done, 0);
  const xp = Object.values(modules).reduce((n, c) => n + (c.xp ?? 0), 0);
  const lvl = levelForXp(p, xp);
  const stage = earnedStageFor(p, overall, completedAll, { stage: seat.stageFloor, units: seat.stageFloorUnits });
  let running: SeatProgress['running'] = null;
  for (const [courseId, c] of Object.entries(modules)) if (c.running) running = { id: c.running.id, courseId, module: c.running.module, kind: c.running.kind };

  const courses = assigned.map((c): SeatCourseProgress => {
    const mine = modules[c.id];
    const ready = c.modules.filter((m) => m.ready);
    const positions = ready.map((m) => m.position);
    const done = (mine?.done ?? []).filter((n) => positions.includes(n));
    const school = academy.schools.find((s) => s.id === c.schoolId);
    const states = ready.map((m): SeatModuleState => {
      const isDone = done.includes(m.position);
      const isRunning = mine?.running?.module === m.position;
      const blockedBy = isDone ? null : moduleBlockedBy(m.position, positions, done);
      return {
        position: m.position,
        title: m.title,
        minutes: minutes[c.id]?.[m.position] ?? 10,
        state: isRunning ? 'running' : isDone ? 'done' : blockedBy !== null ? 'locked' : 'start',
        blockedBy,
        score: mine?.scores[m.position] ?? null,
      };
    });
    return {
      id: c.id,
      title: c.title,
      schoolId: c.schoolId,
      schoolTitle: school?.title ?? '',
      done: done.length,
      total: ready.length,
      xp: mine?.xp ?? 0,
      minutesLeft: states.filter((s) => s.state !== 'done').reduce((n, s) => n + s.minutes, 0),
      modules: states,
    };
  });

  // A school's item: every course of that school a seat can take on its own is completed.
  const signatures = academy.schools
    .filter((s) => {
      const own = solo.filter((c) => c.schoolId === s.id);
      return own.length > 0 && own.every((c) => seat.courses.includes(c.id) && meterOf(c).total > 0 && meterOf(c).done >= meterOf(c).total);
    })
    .map((s) => ({ schoolId: s.id, name: s.signatureName, icon: s.signatureIcon }));

  return {
    xp,
    level: lvl.level,
    levelFloor: lvl.currentFloor,
    nextLevelAt: lvl.nextAt,
    stage,
    stageName: p.stages.find((s) => s.stage === stage)?.name ?? p.stages[0].name,
    overall,
    signatures,
    courses,
    running,
  };
}

/** What the learner's home page gets: itself, and nothing about anyone else. */
export interface SeatHome {
  seat: { handle: string; characterId: string; paletteKey: string; teamName: string };
  organization: string;
  progress: SeatProgress;
  contentVersion: string;
}

/** A seat as the facilitator's Admin lists it. */
export interface SeatAdmin {
  id: string;
  teamId: number;
  handle: string;
  characterId: string;
  paletteKey: string;
  courses: string[];
  createdAt: string;
  removedAt: string | null;
  /** False after a restore: the seat needs a new code before it can sign in. */
  hasCode: boolean;
  lastSignInAt: string | null;
  progress: SeatProgress;
}
