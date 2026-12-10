// A module on stage (Academy Stage 2): its content, the team's run, the step and the answers. Answers are
// shown at once and saved through the write queue (in order, retried after a dropped connection, each with
// its own id so a retry never doubles it). If the server refuses one, the run reloads from the server.
// The reference library lives here too: it earns nothing and needs no session.
import { create } from 'zustand';
import { api, ApiError } from '../api/client';
import { enqueue } from '../api/queue';
import { findQuestion, moduleSteps, type ModuleStep } from '../../shared/modules';
import type { ChoiceKey, Handoff, ModuleContent, TermCard } from '../../shared/schema';
import type { HandoffRole, ModuleRunInfo, TeamProgressSummary } from '../../shared/types';
import { useStore } from '../store';

export interface LibraryEntry {
  module: number;
  moduleTitle: string;
  term: TermCard;
}

interface ModuleStore {
  run: ModuleRunInfo | null;
  content: ModuleContent | null;
  roles: HandoffRole[];
  /** Term id → term, across the course (a card's related terms). */
  termNames: Record<string, string>;
  step: ModuleStep;
  /** Chosen but not locked in yet, per question. */
  selected: Record<string, ChoiceKey>;
  loading: boolean;
  error: string | null;
  /** Hold-to-lock-in in progress (Enter held, or the button). */
  hold: { since: number } | null;
  /** The team's progress just before the module was completed (Stage 3: what the summary celebrates). */
  before: TeamProgressSummary | null;

  library: { courseId: string; terms: LibraryEntry[]; handoff: Handoff } | null;
  libraryIndex: number;
  libraryQuery: string;

  start: (teamId: number, courseId: string, module: number, practice?: boolean) => Promise<void>;
  resume: (runId: string) => Promise<void>;
  go: (step: ModuleStep) => void;
  next: () => void;
  back: () => void;
  select: (key: ChoiceKey) => void;
  lockIn: () => void;
  setHold: (hold: { since: number } | null) => void;
  complete: () => Promise<void>;
  close: () => Promise<void>;
  /** Back to the course page; the run stays in progress (Resume on its module). */
  leave: () => void;

  openLibrary: (courseId: string) => Promise<void>;
  setLibraryIndex: (i: number) => void;
  setLibraryQuery: (q: string) => void;
}

async function fetchModule(courseId: string, position: number) {
  return api<{ module: ModuleContent; roles: HandoffRole[]; termNames: Record<string, string> }>('GET', `/api/courses/${courseId}/modules/${position}`);
}

export const questionOf = (content: ModuleContent | null, step: ModuleStep) => {
  if (!content) return undefined;
  const m = /^(caller|recall):(.+)$/.exec(step);
  return m ? findQuestion(content, m[2]) : undefined;
};

export function answerOf(run: ModuleRunInfo | null, item: string) {
  return run?.answers.find((a) => a.item === item) ?? null;
}

/** Library entries that match the search (term, definition or what callers say). */
export function filterLibrary(terms: LibraryEntry[], q: string): LibraryEntry[] {
  const s = q.trim().toLowerCase();
  if (!s) return terms;
  return terms.filter(({ term }) => [term.term, term.definition, ...term.callersSay].some((x) => x.toLowerCase().includes(s)));
}

export const useModule = create<ModuleStore>((set, get) => {
  const fail = (e: unknown) => {
    const message = e instanceof ApiError ? e.message : 'The change could not be saved.';
    set({ error: message });
    const run = get().run;
    if (run) void get().resume(run.id);
  };
  const saveStep = (step: ModuleStep) => {
    const run = get().run;
    if (!run || run.status === 'closed') return;
    enqueue('PUT', `/api/module-runs/${run.id}/step`, { step }).catch(() => undefined);
  };
  const open = async (run: ModuleRunInfo) => {
    const { module, roles, termNames } = await fetchModule(run.courseId, run.module);
    const steps = moduleSteps(module);
    const step = (steps as string[]).includes(run.step) ? (run.step as ModuleStep) : 'intro';
    set({ run, content: module, roles, termNames, step, selected: {}, loading: false, error: null, hold: null });
    useStore.getState().setScreen('module');
  };

  return {
    run: null,
    content: null,
    roles: [],
    termNames: {},
    step: 'intro',
    selected: {},
    loading: false,
    error: null,
    hold: null,
    before: null,
    library: null,
    libraryIndex: 0,
    libraryQuery: '',

    start: async (teamId, courseId, module, practice = false) => {
      set({ loading: true, error: null, before: null });
      try {
        const { run } = await enqueue<{ run: ModuleRunInfo }>('POST', `/api/teams/${teamId}/module-runs`, { id: crypto.randomUUID(), course: courseId, module, practice });
        await open(run);
        void useStore.getState().refreshState();
      } catch (e) {
        set({ loading: false, error: e instanceof ApiError ? e.message : 'The module could not start.' });
      }
    },
    resume: async (runId) => {
      set({ loading: true, before: get().run?.id === runId ? get().before : null });
      try {
        const { run } = await api<{ run: ModuleRunInfo }>('GET', `/api/module-runs/${runId}`);
        const same = get().run?.id === run.id && get().content;
        if (same) set({ run, loading: false });
        else await open(run);
      } catch (e) {
        set({ loading: false, error: e instanceof ApiError ? e.message : 'The module could not be loaded.' });
      }
    },
    go: (step) => {
      const { content, run } = get();
      if (!content || !run) return;
      if (!(moduleSteps(content) as string[]).includes(step)) return;
      // The summary comes only once the run is complete.
      if (step === 'summary' && run.status !== 'completed') return;
      set({ step, hold: null });
      saveStep(step);
    },
    next: () => {
      const { content, run, step } = get();
      if (!content || !run) return;
      const steps = moduleSteps(content);
      const i = steps.indexOf(step);
      // A question moves on only once it has an answer.
      const q = questionOf(content, step);
      if (q && !answerOf(run, q.id) && run.status === 'in_progress') return;
      if (step === 'wrap') {
        if (run.status === 'completed') get().go('summary');
        return; // completing is a hold (the button or Enter)
      }
      if (i >= 0 && i < steps.length - 1) get().go(steps[i + 1]);
    },
    back: () => {
      const { content, step } = get();
      if (!content) return;
      const steps = moduleSteps(content);
      const i = steps.indexOf(step);
      if (i > 0 && step !== 'summary') get().go(steps[i - 1]);
    },
    select: (key) => {
      const { content, run, step } = get();
      const q = questionOf(content, step);
      if (!q || !run || run.status !== 'in_progress' || answerOf(run, q.id)) return;
      set({ selected: { ...get().selected, [q.id]: key } });
    },
    lockIn: () => {
      const { content, run, step, selected } = get();
      const q = questionOf(content, step);
      if (!q || !run || run.status !== 'in_progress' || answerOf(run, q.id)) return;
      const choice = selected[q.id];
      if (!choice) return;
      const id = crypto.randomUUID();
      // Shown at once; the server's answer replaces it.
      set({ run: { ...run, answers: [...run.answers, { id, item: q.id, choice, answer: q.answer, correct: choice === q.answer }] }, hold: null });
      enqueue<{ run: ModuleRunInfo }>('POST', `/api/module-runs/${run.id}/answers`, { id, item: q.id, choice })
        .then(({ run: saved }) => {
          if (get().run?.id === saved.id) set({ run: saved });
        })
        .catch(fail);
    },
    setHold: (hold) => set({ hold }),
    complete: async () => {
      const { run } = get();
      if (!run || run.status !== 'in_progress') return;
      const before = useStore.getState().state?.teams.find((t) => t.id === run.teamId)?.progress ?? null;
      set({ hold: null });
      try {
        const { run: done } = await enqueue<{ run: ModuleRunInfo }>('POST', `/api/module-runs/${run.id}/complete`, {});
        set({ run: done, step: 'summary', before });
        void useStore.getState().refreshState();
      } catch (e) {
        fail(e);
      }
    },
    close: async () => {
      const { run } = get();
      if (!run) return;
      try {
        await enqueue('POST', `/api/module-runs/${run.id}/close`, {});
      } catch (e) {
        fail(e);
        return;
      }
      set({ run: null, content: null, step: 'intro', selected: {} });
      useStore.getState().setScreen('course');
      void useStore.getState().refreshState();
    },
    leave: () => {
      set({ hold: null });
      useStore.getState().setScreen('course');
      void useStore.getState().refreshState();
    },

    openLibrary: async (courseId) => {
      const s = useStore.getState();
      s.setScreen('library');
      if (get().library?.courseId === courseId) return;
      set({ loading: true });
      try {
        const lib = await api<{ courseId: string; terms: LibraryEntry[]; handoff: Handoff }>('GET', `/api/courses/${courseId}/library`);
        set({ library: lib, libraryIndex: 0, libraryQuery: '', loading: false });
      } catch (e) {
        set({ loading: false, error: e instanceof ApiError ? e.message : 'The library could not be loaded.' });
      }
    },
    setLibraryIndex: (libraryIndex) => set({ libraryIndex }),
    setLibraryQuery: (libraryQuery) => set({ libraryQuery, libraryIndex: 0 }),
  };
});
