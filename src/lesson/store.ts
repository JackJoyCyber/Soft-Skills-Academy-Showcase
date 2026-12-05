// The lesson on stage: content, the team's attempt, locked decisions and the current step.
// Changes are applied on screen at once and saved through the write queue (in order, retried
// after a dropped connection). If the server refuses one, the lesson reloads from the server.
import { create } from 'zustand';
import { api, ApiError } from '../api/client';
import { enqueue, whenIdle } from '../api/queue';
import { choiceGrowth, findChoice, findDecision, lessonSteps, parseStep, type StepId } from '../../shared/lessons';
import type { ChoiceKey, Lesson } from '../../shared/schema';
import { recoveredBy, type Award, type Outcome } from '../../shared/progression';
import type { AttemptInfo, AwardRecord, DecisionRecord, LessonProgress, TeamLessonState, TeamProgressSummary } from '../../shared/types';
import { CONTENT } from '../lib/content';
import { useStore } from '../store';

export const UNDO_MS = 5000;
export type HoldAction = 'lock' | 'reveal' | 'complete' | 'approve';

interface LessonStore {
  teamId: number | null;
  attempt: AttemptInfo | null;
  lesson: Lesson | null;
  fingerprint: string | null;
  decisions: DecisionRecord[];
  /** Bonus and adjustment approved with the lesson. */
  awards: AwardRecord[];
  /** XP for missed steps won back by a streak (proposed, or awarded once approved). */
  recoveryXp: number;
  /** The team's progress just before approval, to show what changed (level up, new stage). */
  before: TeamProgressSummary | null;
  progress: LessonProgress;
  loading: boolean;
  error: string | null;
  /** Last lock-in, for the 5-second undo. */
  lastLock: { decisionId: string; decisionKey: string; at: number } | null;
  /** Last reveal of a strongest move, so the character reacts once (not again after a refresh). */
  lastReveal: { decisionKey: string; at: number } | null;
  timer: { running: boolean; since: number | null; elapsed: number };
  hold: { action: HoldAction; since: number } | null;

  load: (teamId: number) => Promise<void>;
  start: (teamId: number, week: number, replay?: boolean) => Promise<void>;
  approve: (bonus: Award | null, adjustment: Award | null) => void;
  voidDecision: (decisionId: string, reason: string) => Promise<void>;
  abandon: (reason: string) => Promise<void>;
  go: (step: StepId) => void;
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

  const apply = (s: TeamLessonState, lesson?: { lesson: Lesson; fingerprint: string }) => {
    set({
      attempt: s.attempt,
      decisions: s.decisions,
      awards: s.awards ?? [],
      recoveryXp: s.recoveryXp ?? 0,
      progress: s.attempt ? { ...empty(), ...s.attempt.progress } : empty(),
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
    before: null,
    progress: empty(),
    loading: false,
    error: null,
    lastLock: null,
    lastReveal: null,
    timer: { running: false, since: null, elapsed: 0 },
    hold: null,

    load: async (teamId) => {
      set({ teamId, loading: true });
      try {
        await whenIdle(); // read after our own queued changes have arrived
        const s = await api<TeamLessonState>('GET', `/api/teams/${teamId}/lesson`);
        const lesson = s.attempt ? await fetchLesson(s.attempt.week) : undefined;
        apply(s, lesson);
        if (!s.attempt) set({ lesson: null, fingerprint: null });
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
      const { lesson, progress, decisions, attempt } = get();
      if (!lesson) return;
      const steps = lessonSteps(lesson);
      const i = steps.indexOf(progress.step as StepId);
      const { decisionKey, phase } = parseStep(progress.step);
      if (phase === 'present' && !decisions.some((d) => d.decisionKey === decisionKey)) return; // lock in first
      if (phase === 'feedback' && !progress.revealed.includes(decisionKey!)) return; // reveal first
      if (progress.step === 'takeaway' && attempt?.status !== 'completed') return; // complete first
      if (progress.step === 'summary') return useStore.getState().setScreen('office');
      if (i >= 0 && i < steps.length - 1) get().go(steps[i + 1]);
    },

    back: () => {
      const { lesson, progress } = get();
      if (!lesson) return;
      const steps = lessonSteps(lesson);
      const i = steps.indexOf(progress.step as StepId);
      if (i > 0) get().go(steps[i - 1]);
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
      if (!lesson || !attempt || attempt.status !== 'active' || phase !== 'present' || !decisionKey) return;
      if (decisions.some((d) => d.decisionKey === decisionKey)) return;
      const decision = findDecision(lesson, decisionKey)!;
      const choice = findChoice(decision, progress.selected[decisionKey] ?? '');
      if (!choice) return;
      const id = crypto.randomUUID();
      const g = choiceGrowth(CONTENT.progression, choice);
      const record: DecisionRecord = { id, decisionKey, choiceKey: choice.key, rating: g.rating, xp: g.xp, traits: g.traits, createdAt: new Date().toISOString() };
      set({ decisions: [...decisions, record], lastLock: { decisionId: id, decisionKey, at: Date.now() }, timer: { ...get().timer, running: false, elapsed: elapsedOf(get().timer), since: null } });
      enqueue('POST', `/api/attempts/${attempt.id}/decisions`, { id, decisionKey, choiceKey: choice.key }).catch(fail);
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
      enqueue('POST', `/api/decisions/${lastLock.decisionId}/undo`, {}).catch(fail);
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
        set({ attempt: { ...attempt, status: 'completed', completedAt: new Date().toISOString() }, recoveryXp: steps * CONTENT.progression.recovery.xpPerStep });
        enqueue<TeamLessonState>('POST', `/api/attempts/${attempt.id}/complete`, {})
          .then((s) => {
            if (s?.attempt?.id === attempt.id) set({ recoveryXp: s.recoveryXp ?? 0 });
            return useStore.getState().refreshState(); // the office and ring show the completed week
          })
          .catch(fail);
      }
      get().go('summary');
    },

    approve: (bonus, adjustment) => {
      const { attempt } = get();
      if (!attempt || attempt.status !== 'completed' || attempt.approvedAt) return;
      const app = useStore.getState();
      const before = app.state?.teams.find((t) => t.id === attempt.teamId)?.progress ?? null;
      const awards: AwardRecord[] = [];
      if (bonus) awards.push({ kind: 'bonus', ...bonus, reason: bonus.reason.trim() });
      if (adjustment) awards.push({ kind: 'adjustment', ...adjustment, reason: adjustment.reason.trim() });
      set({ attempt: { ...attempt, approvedAt: new Date().toISOString() }, awards, before, error: null });
      enqueue<TeamLessonState>('POST', `/api/attempts/${attempt.id}/approve`, { bonus, adjustment })
        .then((s) => {
          if (s.attempt?.id === attempt.id) set({ attempt: s.attempt, awards: s.awards, recoveryXp: s.recoveryXp ?? 0 });
          return app.refreshState(); // the team card shows the new totals, level, stage and ability
        })
        .catch((e) => {
          set({ before: null });
          fail(e);
        });
    },

    voidDecision: async (decisionId, reason) => {
      set({ error: null });
      try {
        const s = await enqueue<TeamLessonState>('POST', `/api/decisions/${decisionId}/void`, { reason });
        const voided = get().decisions.find((d) => d.id === decisionId);
        const { attempt, lastLock } = get();
        if (lastLock?.decisionId === decisionId) set({ lastLock: null });
        if (attempt && s.attempt?.id === attempt.id) {
          set({ attempt: s.attempt, decisions: s.decisions, awards: s.awards, recoveryXp: s.recoveryXp ?? 0 });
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

    setHold: (hold) => set({ hold }),
    reset: () => set({ teamId: null, attempt: null, lesson: null, fingerprint: null, decisions: [], awards: [], recoveryXp: 0, before: null, progress: empty(), error: null, lastLock: null, lastReveal: null, hold: null }),
  };
});

export function elapsedOf(t: { running: boolean; since: number | null; elapsed: number }) {
  return t.elapsed + (t.running && t.since ? Date.now() - t.since : 0);
}
