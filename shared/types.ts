import type { Trait } from './schema.js';
import type { LessonEarnings } from './lessons.js';

export interface TeamIdentity {
  id: number;
  teamName: string;
  characterName: string;
  characterId: string;
  pronouns: { subject: string; object: string; possessive: string };
  paletteKey: string;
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
  traits: Record<Trait, number>;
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
}

/** facilitator: everything. presenter: runs sessions and lessons (no teams, data, corrections or settings). */
export type Role = 'facilitator' | 'presenter';

export interface AuthStatus {
  setupRequired: boolean;
  signedIn: boolean;
  role: Role | null;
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
  teams: ResultsTeam[];
}
