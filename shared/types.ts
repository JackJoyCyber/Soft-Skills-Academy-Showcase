import type { Trait } from './schema.js';
import type { LessonEarnings } from './lessons.js';
import type { SignatureIcon } from './constants.js';

export interface TeamIdentity {
  id: number;
  teamName: string;
  characterName: string;
  characterId: string;
  pronouns: { subject: string; object: string; possessive: string };
  paletteKey: string;
  /** The team's home department (Academy), or null for none. */
  departmentId: string | null;
  /** Only on removed teams: when the team was removed (or started over). */
  archivedAt?: string;
  /** Only on removed teams: until when Bring back is offered (REMOVED_KEEP_DAYS), null once that has passed. */
  restorableUntil?: string | null;
  /** Only on removed teams: whether it has any history (one without is deleted once Bring back closes). */
  hasHistory?: boolean;
}

export interface TeamProgressSummary {
  xp: number;
  level: number;
  levelFloor: number;
  nextLevelAt: number | null;
  stage: number;
  stageName: string;
  lessonsCompleted: number;
  completedWeeks: number[];
  /** Completed lessons whose growth has been approved. */
  lessonsApproved: number;
  /** Approved decisions in order, hit = strongest move (the character's growth follows these). */
  outcomes: ('hit' | 'miss')[];
  /** Development steps (strongest moves plus steps won back by streaks) and decisions answered. */
  steps: number;
  par: number;
  /** Behind the point path or just missed: the character looks rough (see `mess`). */
  rough: boolean;
  /** 0 on pace, 1 one step behind, 2 further behind, 3 right after a miss (shared/progression.ts `messFor`). */
  mess: 0 | 1 | 2 | 3;
  /** Weeks completed but still waiting for the facilitator's approval. */
  awaitingApproval: number[];
  /** Weeks the facilitator opened early, out of order. */
  unlockedWeeks: number[];
  /** Completed weeks with a voided question to answer again (at the next training session). */
  redoWeeks: number[];
  /** Week → how many of its questions wait to be answered again (the weeks in `redoWeeks`). */
  redoQuestions: Record<number, number>;
  /** Weeks set aside to be retaken and not completed again yet (they count as done for the order). */
  retakenWeeks: number[];
  abilities: string[];
  /** Module courses (Academy Stage 2), by course id: completed modules, their scores, the run in progress. */
  modules?: Record<string, CourseModuleProgress>;
  traits: Record<Trait, number>;
  /**
   * Academy Stage 3. The stage the team has earned before the falling-behind look (the outfit follows
   * overall progress on its courses, never lower than the stage it had reached; `stage` is what shows).
   */
  earnedStage?: number;
  /** Lessons and modules completed of all the team's courses (Organization-wide and its home school). */
  overall?: { done: number; total: number };
  /** Per school: XP earned there and its courses' meter (schools with an open course). */
  schools?: Record<string, SchoolResult>;
  /** Schools completed, in catalog order: each adds its signature item to the character. */
  signatures?: EarnedSignature[];
}

export interface SchoolResult {
  xp: number;
  done: number;
  total: number;
}

export interface EarnedSignature {
  schoolId: string;
  name: string;
  icon: SignatureIcon;
}

/** Other teams during a session carry identity only: progress is null. */
export interface TeamCard extends TeamIdentity {
  progress: TeamProgressSummary | null;
  inSession: boolean;
}

export interface ActiveSessionInfo {
  id: string;
  teamId: number;
  startedAt: string;
  /** 'corrections': opened only to correct the team's record; no lessons run in it. */
  purpose: 'training' | 'corrections';
}

export interface AppState {
  session: ActiveSessionInfo | null;
  /** Active teams, on the ring. */
  teams: TeamCard[];
  /** Removed teams whose history is kept; they can be brought back. Identity only. */
  archivedTeams: TeamIdentity[];
  contentVersion: string;
  /** The Academy: the organization's settings, departments and the catalog of schools and courses. */
  academy: AcademyCatalog;
}

// ---------------------------------------------------------------------------
// Academy (Stage 1: the shell). Academy → School → Course → Track → Module, stored as data.
// ---------------------------------------------------------------------------
export type TrackKind = 'familiarity' | 'job';

export interface AcademyModule {
  position: number;
  title: string;
  tag: TrackKind;
  /** The Soft Skills lesson week this module plays (its lesson title and status come from the content). */
  week: number | null;
  /** Its content is published (a lesson, or a module of a module course), so it can be played. */
  ready: boolean;
}

export interface AcademyTrack {
  kind: TrackKind;
  title: string;
  summary: string;
}

export interface AcademyCourse {
  id: string;
  schoolId: string;
  title: string;
  summary: string;
  status: 'open' | 'coming_soon';
  /** 'office': the Soft Skills office; 'modules': a course built from modules. */
  player: 'office' | 'modules';
  tracks: AcademyTrack[];
  modules: AcademyModule[];
}

export interface AcademySchool {
  id: string;
  title: string;
  summary: string;
  /** null: the Organization-wide school every team gets. */
  departmentId: string | null;
  /** Falling-behind look (a per-school setting): the character looks behind after a miss in this school's courses. */
  behindLook: boolean;
  /** The signature item a team earns by completing every open course of this school (Stage 3). */
  signatureName: string;
  signatureIcon: SignatureIcon;
  courses: AcademyCourse[];
}

export interface Department {
  id: string;
  name: string;
}

export interface OrganizationSettings {
  name: string;
  industry: string;
}

export interface AcademyCatalog {
  organization: OrganizationSettings;
  /** In their order. */
  departments: Department[];
  /** Organization-wide first, then each department's school in the departments' order. */
  schools: AcademySchool[];
}

/** facilitator: everything. presenter: runs sessions and lessons (no teams, data, corrections or settings). */
export type Role = 'facilitator' | 'presenter';

export interface AuthStatus {
  setupRequired: boolean;
  signedIn: boolean;
  /** 'learner': a seat's own sign-in (Academy Stage 4); it gets the learner pages and none of the rest. */
  role: Role | 'learner' | null;
  /** Shown to the facilitator only: whether a presenter passphrase is set. */
  presenterEnabled?: boolean;
  lockedUntil: string | null;
}

// ---------------------------------------------------------------------------
// Lessons
// ---------------------------------------------------------------------------
/** Where the lesson is on stage; saved with every step so a refresh resumes exactly here. */
export interface LessonProgress {
  step: string;
  /** Choice highlighted for each decision before lock-in (selection only, nothing is recorded). */
  selected: Record<string, string>;
  /** Decisions whose strongest move the facilitator has revealed. */
  revealed: string[];
  /** Choice being explored on the feedback screen, if any (viewing only). */
  exploring: string | null;
}

/** 'retaken': a completed lesson set aside to be played again; its answers stay in the history. */
export type AttemptStatus = 'active' | 'completed' | 'abandoned' | 'retaken';

export interface AttemptInfo {
  id: string;
  teamId: number;
  week: number;
  kind: 'original' | 'replay';
  status: AttemptStatus;
  progress: LessonProgress;
  contentVersion: string;
  startedAt: string;
  completedAt: string | null;
  approvedAt: string | null;
  /** Questions being answered again after a void (opened in this session), in lesson order; else null. */
  redo: string[] | null;
  /** How many decisions this run plays: 4 since 2026-12-09, 3 for runs started before. */
  decisionCount: number;
}

export interface DecisionRecord {
  id: string;
  decisionKey: string;
  choiceKey: string;
  rating: string;
  xp: number;
  traits: Partial<Record<Trait, number>>;
  createdAt: string;
}

/** The team's lesson in progress, or its last completed lesson still waiting for approval. */
export interface TeamLessonState {
  attempt: AttemptInfo | null;
  /** Locked decisions that have not been voided, in order. */
  decisions: DecisionRecord[];
  /** The facilitator's bonus and adjustment, once approved. */
  awards: AwardRecord[];
  /** XP for missed steps won back by a streak: proposed (before approval) or awarded. */
  recoveryXp: number;
  /** The team's lesson that counts and is still in progress (it may wait while a redo runs). */
  running?: { id: string; week: number } | null;
}

export interface AwardRecord {
  kind: 'bonus' | 'adjustment';
  xp: number;
  traits: Partial<Record<Trait, number>>;
  reason: string;
}

// ---------------------------------------------------------------------------
// History (Facilitator Mode): every attempt with its decisions and ledger entries
// ---------------------------------------------------------------------------
export interface HistoryDecision {
  id: string;
  decisionKey: string;
  choiceKey: string;
  rating: string;
  xp: number;
  createdAt: string;
  voided: { reason: string; at: string } | null;
}

export interface HistoryEvent {
  id: string;
  kind: 'decision' | 'completion' | 'focus' | 'ability' | 'bonus' | 'adjustment' | 'recovery' | 'correction' | 'void';
  xp: number;
  traits: Partial<Record<Trait, number>>;
  ability: string | null;
  reason: string | null;
  decisionId: string | null;
  refEventId: string | null;
  createdAt: string;
}

export interface HistoryAttempt {
  id: string;
  week: number;
  /** How many decisions the run plays (3 for runs from before four decisions per lesson). */
  decisionCount: number;
  kind: 'original' | 'replay';
  status: AttemptStatus;
  startedAt: string;
  completedAt: string | null;
  approvedAt: string | null;
  abandonReason: string | null;
  retakeReason: string | null;
  retakenAt: string | null;
  /** Questions still to answer again after a void (a completed original lesson). */
  redoPending: string[];
  /** A completed original lesson: what it counts now, by source, and the limits for a correction. */
  earnings: LessonEarnings | null;
  /** A run that no longer counts and can be deleted between sessions (practice, abandoned, a retaken first run once redone). */
  removable: boolean;
  decisions: HistoryDecision[];
  events: HistoryEvent[];
}

export interface TeamHistory {
  teamId: number;
  attempts: HistoryAttempt[];
  unlocks: { week: number; reason: string | null; at: string }[];
  /** Facilitator corrections outside a lesson (newest last). */
  corrections: CorrectionRecord[];
}

export interface CorrectionRecord {
  id: string;
  xp: number;
  traits: Partial<Record<Trait, number>>;
  reason: string;
  at: string;
  /** The lesson it corrects, if any. */
  attemptId: string | null;
  week: number | null;
}

// Day 5: exports, restores and nightly backups
export interface TransferRecord {
  kind: 'download' | 'restore' | 'nightly' | 'reset';
  at: string;
  rows: number;
  sha256: string;
}
export interface BackupStatus {
  lastDownload: TransferRecord | null;
  lastNightly: TransferRecord | null;
  lastRestore: TransferRecord | null;
  lastReset: TransferRecord | null;
  /** Latest saved learning history (any team), or null when there is none. */
  lastChangeAt: string | null;
  /** True when there is nothing to lose, or a full download was taken after the last change. */
  resetReady: boolean;
}

// ---------------------------------------------------------------------------
// Final results of a group of teams (Facilitator Mode → Finish this group)
// ---------------------------------------------------------------------------
export interface ResultsDecision {
  key: string;
  title: string;
  choice: string;
  rating: string;
  strongest: string | null;
  xp: number;
  voidReason: string | null;
}
export interface ResultsAward {
  kind: 'bonus' | 'adjustment';
  xp: number;
  traits: Record<string, number>;
  reason: string;
}
export interface ResultsLesson {
  week: number;
  title: string;
  kind: 'original' | 'replay';
  status: AttemptStatus;
  startedAt: string;
  completedAt: string | null;
  approvedAt: string | null;
  abandonReason: string | null;
  retakeReason: string | null;
  /** XP this lesson added to the team (after voids). */
  xp: number;
  /** How many decisions the run plays (3 for runs from before four decisions per lesson); absent in older files. */
  decisionCount?: number;
  decisions: ResultsDecision[];
  awards: ResultsAward[];
}
export interface ResultsTeam {
  id: number;
  teamName: string;
  characterName: string;
  removedAt: string | null;
  progress: TeamProgressSummary;
  sessions: number;
  lessons: ResultsLesson[];
  openedEarly: { week: number; reason: string | null }[];
  corrections: CorrectionRecord[];
  /** The team's learner seats and what each did on its own (Academy Stage 4); never added to the team's points. */
  seats?: ResultsSeat[];
}
export interface ResultsSeat {
  handle: string;
  removedAt: string | null;
  xp: number;
  level: number;
  stageName: string;
  /** Modules completed of its assigned courses. */
  done: number;
  total: number;
  /** Right answers of all, over its completed modules. */
  right: number;
  answered: number;
  signatures: string[];
}
export interface CohortResults {
  format: 'ssa-results';
  /** Set by teamOnly (shared/results.ts) for one team's own report and table; never sent by the server. */
  team?: string;
  generatedAt: string;
  contentVersion: string;
  firstSessionAt: string | null;
  lastSessionAt: string | null;
  sessions: number;
  weeks: { week: number; skill: string; title: string | null; ability: string }[];
  /** Open module courses (Academy Stage 2) and their modules; absent in results from before. */
  moduleCourses?: { id: string; title: string; modules: { position: number; title: string }[] }[];
  /** Schools with an open course and their signature items (Academy Stage 3); absent in results from before. */
  schools?: { id: string; title: string; signatureName: string }[];
  teams: ResultsTeam[];
}

// ---------------------------------------------------------------------------
// Module courses (Academy Stage 2; migration 013_modules.sql, server/modules.ts)
// ---------------------------------------------------------------------------
export type ModuleRunKind = 'original' | 'practice';
export type ModuleRunStatus = 'in_progress' | 'completed' | 'closed';

export interface ModuleAnswerRecord {
  id: string;
  item: string;
  choice: 'A' | 'B' | 'C' | 'D';
  /** The right answer when it was given. */
  answer: 'A' | 'B' | 'C' | 'D';
  correct: boolean;
}

export interface ModuleRunInfo {
  id: string;
  teamId: number;
  courseId: string;
  module: number;
  kind: ModuleRunKind;
  status: ModuleRunStatus;
  step: string;
  startedAt: string;
  completedAt: string | null;
  answers: ModuleAnswerRecord[];
}

export interface CourseModuleProgress {
  /** Modules completed (original runs), in order. */
  done: number[];
  /** Module → questions answered right of all (first completed run). */
  scores: Record<number, { right: number; total: number }>;
  /** XP from the completed modules (Stage 3: per right answer plus completion; practice earns nothing). */
  xp?: number;
  /** The team's module run in progress in this course, if any. */
  running: { id: string; module: number; kind: ModuleRunKind } | null;
}

/** Who handles what (the course's handoff roles, a draft until the owner corrects it). */
export interface HandoffRole {
  id: string;
  name: string;
  handles: string;
}
