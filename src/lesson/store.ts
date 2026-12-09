// The lesson on stage: content, the team's attempt, locked decisions and the current step.
// Changes are applied on screen at once and saved through the write queue (in order, retried
// after a dropped connection). If the server refuses one, the lesson reloads from the server.
import { create } from 'zustand';
import { api, ApiError } from '../api/client';
import { enqueue, whenIdle } from '../api/queue';
import { choiceGrowth, findChoice, findDecision, lessonWithDecisions, normalizeStep, parseStep, pathSteps, redoNext, remainingOptional, type StepId } from '../../shared/lessons';
import type { ChoiceKey, Lesson } from '../../shared/schema';
import { recoveredBy, type Award, type Outcome } from '../../shared/progression';
import type { AttemptInfo, AwardRecord, DecisionRecord, LessonProgress, TeamLessonState, TeamProgressSummary } from '../../shared/types';
import { CONTENT } from '../lib/content';
import { useStore } from '../store';

export const UNDO_MS = 5000;
export type HoldAction = 'lock' | 'reveal' | 'complete';

interface LessonStore {
  teamId: number | null;
  attempt: AttemptInfo | null;
  lesson: Lesson | null;
  fingerprint: string | null;
  decisions: DecisionRecord[];
  /** Discussion bonus (and, for lessons from before, an adjustment) recorded with the lesson. */
  awards: AwardRecord[];
  /** XP for missed steps won back by a streak. */
  recoveryXp: number;
  /** The team's lesson that counts and is still in progress; it waits (saved) while a voided answer is given again. */
  running: { id: string; week: number } | null;
  /** The team's progress just before the lesson was completed, to show what changed (level up, new stage). */
  before: TeamProgressSummary | null;
  progress: LessonProgress;
  loading: boolean;
  error: string | null;
  /** Last lock-in, for the 5-second undo. */
  lastLock: { decisionId: string; decisionKey: string; at: number } | null;
  /** Last reveal of a strongest move, so the character reacts once (not again after a refresh). */
  lastReveal: { decisionKey: string; at: number } | null;
  timer: { running: boolean; since: number | null; elapsed: number };
  /** Optional slides the facilitator skipped to catch up (kept in this tab only, logged nowhere). */
  skipped: string[];
  hold: { action: HoldAction; since: number } | null;

  /** Reads the team's lesson: `attemptId` picks one (resuming the lesson that waited during a redo). */
  load: (teamId: number, attemptId?: string) => Promise<void>;
  start: (teamId: number, week: number, replay?: boolean) => Promise<void>;
  /** Opens a completed lesson at the question(s) voided since, to answer them again. */
  openRedo: (teamId: number, week: number) => Promise<void>;
  /** Facilitator only: a discussion (or replay) bonus with a private reason, once per lesson. */
  addBonus: (bonus: Award) => Promise<void>;
  voidDecision: (decisionId: string, reason: string) => Promise<void>;
  abandon: (reason: string) => Promise<void>;
  go: (step: StepId) => void;
  /** A redo whose questions all have an answer again: straight to the summary (no more screens to walk). */
  finishRedo: () => void;
  next: () => void;
  back: () => void;
  select: (key: ChoiceKey) => void;
  lockIn: () => void;
  undo: () => void;
  reveal: () => void;
  explore: (key: ChoiceKey | null) => void;
  exploreNext: () => void;
  complete: () => void;
  toggleTimer: () => void;
  skipOptional: () => void;
  unskip: () => void;
  setHold: (h: { action: HoldAction; since: number } | null) => void;
  reset: () => void;
}

const empty = (): LessonProgress => ({ step: 'intro', selected: {}, revealed: [], exploring: null });
const lessonCache = new Map<number, { lesson: Lesson; fingerprint: string }>();

export async function fetchLesson(week: number) {
  const hit = lessonCache.get(week);
  if (hit) return hit;
  const r = await api<{ lesson: Lesson; fingerprint: string }>('GET', `/api/lessons/${week}`);
  lessonCache.set(week, r);
  return r;
}

export const useLesson = create<LessonStore>((set, get) => {
  const fail = (e: unknown) => {
    const message = e instanceof ApiError ? e.message : 'A change could not be saved.';
    set({ error: message });
    const { teamId } = get();
    if (teamId) void get().load(teamId);
  };

  const saveProgress = (progress: LessonProgress) => {
    const { attempt } = get();
    set({ progress });
    if (!attempt) return;
    enqueue('PUT', `/api/attempts/${attempt.id}/progress`, { progress }).catch(fail);
  };

  const apply = (s: TeamLessonState, fetched?: { lesson: Lesson; fingerprint: string }) => {
    // The lesson as this run plays it: a run from before four decisions per lesson keeps its three.
    const full = fetched ?? (s.attempt ? lessonCache.get(s.attempt.week) : undefined);
    const lesson = full && s.attempt ? { lesson: lessonWithDecisions(full.lesson, s.attempt.decisionCount), fingerprint: full.fingerprint } : fetched;
    const content = lesson?.lesson ?? get().lesson;
    const progress = s.attempt ? { ...empty(), ...s.attempt.progress } : empty();
    // A step saved under an older lesson layout opens on its nearest screen in this one.
    if (content) progress.step = normalizeStep(content, progress.step);
    set({
      attempt: s.attempt,
      decisions: s.decisions,
      awards: s.awards ?? [],
      recoveryXp: s.recoveryXp ?? 0,
      running: s.running ?? null,
      progress,
      skipped: s.attempt ? readSkipped(s.attempt.id) : [],
      ...(lesson ? { lesson: lesson.lesson, fingerprint: lesson.fingerprint } : {}),
    });
  };

  return {
    teamId: null,
    attempt: null,
    lesson: null,
    fingerprint: null,
    decisions: [],
    awards: [],
    recoveryXp: 0,
    running: null,
    before: null,
    progress: empty(),
    loading: false,
    error: null,
    lastLock: null,
    lastReveal: null,
    timer: { running: false, since: null, elapsed: 0 },
    skipped: [],
    hold: null,

    load: async (teamId, attemptId) => {
      set({ teamId, loading: true });
      try {
        await whenIdle(); // read after our own queued changes have arrived
        const s = await api<TeamLessonState>('GET', `/api/teams/${teamId}/lesson${attemptId ? `?attempt=${attemptId}` : ''}`);
        const lesson = s.attempt ? await fetchLesson(s.attempt.week) : undefined;
        apply(s, lesson);
        if (!s.attempt) set({ lesson: null, fingerprint: null });
        // A lesson completed while growth still waited for approval: completing records it now.
        if (s.attempt?.status === 'completed' && !s.attempt.approvedAt) {
          const done = await enqueue<TeamLessonState>('POST', `/api/attempts/${s.attempt.id}/complete`, {});
          if (done?.attempt?.id === s.attempt.id) set({ attempt: done.attempt, awards: done.awards, recoveryXp: done.recoveryXp ?? 0, running: done.running ?? null });
          await useStore.getState().refreshState();
        }
      } catch (e) {
        set({ error: e instanceof ApiError ? e.message : 'The lesson could not be loaded.' });
      } finally {
        set({ loading: false });
      }
    },

    start: async (teamId, week, replay = false) => {
      set({ teamId, loading: true, error: null, lastLock: null, lastReveal: null, before: null });
      try {
        const lesson = await fetchLesson(week);
        const s = await enqueue<TeamLessonState>('POST', `/api/teams/${teamId}/attempts`, { id: crypto.randomUUID(), week, replay });
        apply(s, lesson);
      } catch (e) {
        set({ error: e instanceof ApiError ? e.message : 'The lesson could not be started.' });
        throw e;
      } finally {
        set({ loading: false });
      }
    },

    openRedo: async (teamId, week) => {
      set({ teamId, loading: true, error: null, lastLock: null, lastReveal: null, before: null });
      try {
        const lesson = await fetchLesson(week);
        const s = await enqueue<TeamLessonState>('POST', `/api/teams/${teamId}/redo`, { week });
        apply(s, lesson);
      } catch (e) {
        set({ error: e instanceof ApiError ? e.message : 'The lesson could not be opened.' });
        throw e;
      } finally {
        set({ loading: false });
      }
    },

    go: (step) => {
      const { progress, timer } = get();
      if (progress.step === step) return;
      // A new decision starts with a fresh discussion timer.
      if (parseStep(step).phase === 'present' && parseStep(step).decisionKey !== parseStep(progress.step).decisionKey) {
        if (timer.running || timer.elapsed) set({ timer: { running: false, since: null, elapsed: 0 } });
      }
      saveProgress({ ...progress, step, exploring: null });
    },

    next: () => {
      const { lesson, progress, decisions, attempt, skipped } = get();
      if (!lesson) return;
      const all = pathSteps(lesson, attempt?.redo);
      const i = all.indexOf(progress.step as StepId);
      const { decisionKey, phase } = parseStep(progress.step);
      if (phase === 'present' && !decisions.some((d) => d.decisionKey === decisionKey)) return; // lock in first
      if (phase === 'feedback' && !progress.revealed.includes(decisionKey!)) return; // reveal first
      if (progress.step === 'takeaway' && attempt?.status !== 'completed') return; // complete first
      if (progress.step === 'summary') return useStore.getState().setScreen('office');
      // A redo goes on to the next question still waiting, and to the summary once none waits.
      if (attempt?.redo?.length) return get().go(redoNext(lesson, attempt.redo, progress.step, decisions.map((d) => d.decisionKey)));
      // Next passes over skipped optional slides.
      const after = i >= 0 ? all.slice(i + 1).find((s) => !skipped.includes(s)) : undefined;
      if (after) get().go(after);
    },

    finishRedo: () => {
      const { attempt, decisions } = get();
      if (!attempt?.redo?.length || !attempt.redo.every((k) => decisions.some((d) => d.decisionKey === k))) return;
      get().go('summary');
    },

    back: () => {
      const { lesson, progress, skipped, attempt } = get();
      if (!lesson) return;
      const all = pathSteps(lesson, attempt?.redo);
      // Back passes over skipped slides (from a skipped slide itself, to the step before it).
      const i = all.indexOf(progress.step as StepId);
      const prev = all.slice(0, Math.max(0, i)).reverse().find((s) => !skipped.includes(s));
      if (prev) get().go(prev);
    },

    select: (key) => {
      const { progress, decisions, lesson } = get();
      const { decisionKey, phase } = parseStep(progress.step);
      if (!lesson || phase !== 'present' || !decisionKey) return;
      if (decisions.some((d) => d.decisionKey === decisionKey)) return; // already locked
      const decision = findDecision(lesson, decisionKey);
      if (!decision || !findChoice(decision, key)) return;
      saveProgress({ ...progress, selected: { ...progress.selected, [decisionKey]: key } });
    },

    lockIn: () => {
      const { progress, decisions, lesson, attempt } = get();
      const { decisionKey, phase } = parseStep(progress.step);
      if (!lesson || !attempt || phase !== 'present' || !decisionKey) return;
      const redo = attempt.status === 'completed' && !!attempt.redo?.includes(decisionKey);
      if (attempt.status !== 'active' && !redo) return;
      if (decisions.some((d) => d.decisionKey === decisionKey)) return;
      const decision = findDecision(lesson, decisionKey)!;
      const choice = findChoice(decision, progress.selected[decisionKey] ?? '');
      if (!choice) return;
      const id = crypto.randomUUID();
      const g = choiceGrowth(CONTENT.progression, choice);
      const record: DecisionRecord = { id, decisionKey, choiceKey: choice.key, rating: g.rating, xp: g.xp, traits: g.traits, createdAt: new Date().toISOString() };
      set({ decisions: [...decisions, record], lastLock: { decisionId: id, decisionKey, at: Date.now() }, timer: { ...get().timer, running: false, elapsed: elapsedOf(get().timer), since: null } });
      enqueue<TeamLessonState>('POST', `/api/attempts/${attempt.id}/decisions`, { id, decisionKey, choiceKey: choice.key })
        .then((s) => {
          // A redo answer counts at once: show the new totals, and any later question it opened again.
          if (!redo || s?.attempt?.id !== attempt.id) return;
          set({ attempt: s.attempt, decisions: s.decisions, recoveryXp: s.recoveryXp ?? 0, running: s.running ?? null });
          return useStore.getState().refreshState();
        })
        .catch(fail);
      get().go(`${decisionKey}:feedback`);
      // The strongest move needs no reveal: the team found it, so it shows straight away (the
      // character cheers). The undo window stays open.
      if (g.rating === 'strongest') {
        const p = get().progress;
        set({ lastReveal: { decisionKey, at: Date.now() } });
        saveProgress({ ...p, revealed: [...p.revealed.filter((k) => k !== decisionKey), decisionKey] });
      }
    },

    undo: () => {
      const { lastLock, decisions } = get();
      if (!lastLock || Date.now() - lastLock.at > UNDO_MS) return;
      set({ decisions: decisions.filter((d) => d.id !== lastLock.decisionId), lastLock: null, lastReveal: null });
      const redo = get().attempt?.status === 'completed';
      enqueue('POST', `/api/decisions/${lastLock.decisionId}/undo`, {})
        .then(() => (redo ? useStore.getState().refreshState() : undefined))
        .catch(fail);
      const { progress } = get();
      saveProgress({ ...progress, step: `${lastLock.decisionKey}:present`, revealed: progress.revealed.filter((k) => k !== lastLock.decisionKey), exploring: null });
    },

    reveal: () => {
      const { progress } = get();
      const { decisionKey, phase } = parseStep(progress.step);
      if (phase !== 'feedback' || !decisionKey || progress.revealed.includes(decisionKey)) return;
      set({ lastLock: null, lastReveal: { decisionKey, at: Date.now() } }); // revealing closes the undo window
      saveProgress({ ...progress, revealed: [...progress.revealed, decisionKey] });
    },

    explore: (key) => {
      const { progress, lesson } = get();
      const { decisionKey, phase } = parseStep(progress.step);
      if (!lesson || phase !== 'feedback' || !decisionKey || !progress.revealed.includes(decisionKey)) return;
      if (key && !findChoice(findDecision(lesson, decisionKey)!, key)) return;
      saveProgress({ ...progress, exploring: key });
    },

    exploreNext: () => {
      const { progress, lesson, decisions } = get();
      const { decisionKey } = parseStep(progress.step);
      if (!lesson || !decisionKey) return;
      const decision = findDecision(lesson, decisionKey)!;
      const chosen = decisions.find((d) => d.decisionKey === decisionKey)?.choiceKey;
      const keys = decision.choices.map((c) => c.key).filter((k) => k !== chosen);
      const i = progress.exploring ? keys.indexOf(progress.exploring as ChoiceKey) : -1;
      get().explore(i + 1 < keys.length ? keys[i + 1] : null);
    },

    complete: () => {
      const { attempt, progress, lesson, decisions } = get();
      if (!attempt || !lesson || progress.step !== 'takeaway') return;
      if (attempt.status === 'active') {
        if (lesson.decisions.some((d) => !decisions.some((r) => r.decisionKey === d.key))) return;
        // The steps a streak wins back show at once (also offline); the server's figure follows.
        const outcomes = useStore.getState().state?.teams.find((t) => t.id === attempt.teamId)?.progress?.outcomes ?? [];
        const order = new Map(lesson.decisions.map((d, i) => [d.key, i]));
        const added = [...decisions].sort((a, b) => (order.get(a.decisionKey) ?? 0) - (order.get(b.decisionKey) ?? 0)).map((d): Outcome => (d.rating === 'strongest' ? 'hit' : 'miss'));
        const steps = attempt.kind === 'original' ? recoveredBy(CONTENT.progression, outcomes, added) : 0;
        // Completing records the growth at once (no approval step); `before` shows what changed.
        const before = useStore.getState().state?.teams.find((t) => t.id === attempt.teamId)?.progress ?? null;
        const now = new Date().toISOString();
        set({ attempt: { ...attempt, status: 'completed', completedAt: now, approvedAt: now }, recoveryXp: steps * CONTENT.progression.recovery.xpPerStep, before, running: get().running?.id === attempt.id ? null : get().running });
        enqueue<TeamLessonState>('POST', `/api/attempts/${attempt.id}/complete`, {})
          .then((s) => {
            if (s?.attempt?.id === attempt.id) set({ attempt: s.attempt, awards: s.awards, recoveryXp: s.recoveryXp ?? 0, running: s.running ?? null });
            return useStore.getState().refreshState(); // the office, ring and team card show the new totals
          })
          .catch((e) => {
            set({ before: null });
            fail(e);
          });
      }
      get().go('summary');
    },

    addBonus: async (bonus) => {
      const { attempt, awards } = get();
      if (!attempt || attempt.status !== 'completed' || awards.some((a) => a.kind === 'bonus')) return;
      const award: AwardRecord = { kind: 'bonus', ...bonus, reason: bonus.reason.trim() };
      set({ awards: [...awards, award], error: null });
      try {
        const s = await enqueue<TeamLessonState>('POST', `/api/attempts/${attempt.id}/bonus`, { id: crypto.randomUUID(), ...award });
        if (s.attempt?.id === attempt.id) set({ attempt: s.attempt, awards: s.awards, recoveryXp: s.recoveryXp ?? 0, running: s.running ?? null });
        await useStore.getState().refreshState(); // the team card shows the new totals
      } catch (e) {
        set({ awards: get().awards.filter((a) => a !== award) });
        fail(e);
        throw e;
      }
    },

    voidDecision: async (decisionId, reason) => {
      set({ error: null });
      try {
        const s = await enqueue<TeamLessonState>('POST', `/api/decisions/${decisionId}/void`, { reason });
        const voided = get().decisions.find((d) => d.id === decisionId);
        const { attempt, lastLock } = get();
        if (lastLock?.decisionId === decisionId) set({ lastLock: null });
        if (attempt && s.attempt?.id === attempt.id) {
          set({ attempt: s.attempt, decisions: s.decisions, awards: s.awards, recoveryXp: s.recoveryXp ?? 0, running: s.running ?? null });
          // During the lesson a voided decision can be locked in again: go back to it.
          if (voided && s.attempt.status === 'active') {
            const { progress } = get();
            saveProgress({ ...progress, step: `${voided.decisionKey}:present`, revealed: progress.revealed.filter((k) => k !== voided.decisionKey), exploring: null });
          }
        }
        await useStore.getState().refreshState();
      } catch (e) {
        fail(e);
        throw e;
      }
    },

    abandon: async (reason) => {
      const { attempt } = get();
      if (!attempt) return;
      set({ error: null });
      try {
        await enqueue('POST', `/api/attempts/${attempt.id}/abandon`, { reason });
        const teamId = get().teamId;
        get().reset();
        useStore.getState().setScreen('office');
        await useStore.getState().refreshState();
        if (teamId) await get().load(teamId);
      } catch (e) {
        fail(e);
        throw e;
      }
    },

    toggleTimer: () => {
      const t = get().timer;
      set({ timer: t.running ? { running: false, since: null, elapsed: elapsedOf(t) } : { running: true, since: Date.now(), elapsed: t.elapsed } });
    },

    skipOptional: () => {
      const { lesson, progress, skipped, attempt } = get();
      if (!lesson || !attempt) return;
      const next = [...skipped, ...remainingOptional(lesson, progress.step, skipped)];
      set({ skipped: next });
      writeSkipped(attempt.id, next);
    },

    unskip: () => {
      const { attempt } = get();
      set({ skipped: [] });
      if (attempt) writeSkipped(attempt.id, []);
    },

    setHold: (hold) => set({ hold }),
    reset: () => set({ teamId: null, attempt: null, lesson: null, fingerprint: null, decisions: [], awards: [], recoveryXp: 0, running: null, before: null, progress: empty(), error: null, lastLock: null, lastReveal: null, skipped: [], hold: null }),
  };
});

const SKIP_KEY = (attemptId: string) => `ssa-skip:${attemptId}`;
function readSkipped(attemptId: string): string[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(SKIP_KEY(attemptId)) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function writeSkipped(attemptId: string, skipped: string[]) {
  try {
    sessionStorage.setItem(SKIP_KEY(attemptId), JSON.stringify(skipped));
  } catch {
    /* kept for this page only */
  }
}

export function elapsedOf(t: { running: boolean; since: number | null; elapsed: number }) {
  return t.elapsed + (t.running && t.since ? Date.now() - t.since : 0);
}
