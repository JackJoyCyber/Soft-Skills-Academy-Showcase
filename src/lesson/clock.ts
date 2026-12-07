// The lesson clock for the presenter view: how long each section of the lesson has run, against the
// lesson's timing plan. It runs in the facilitator window only (started by Shell; the audience
// window never runs it) and is kept in this browser tab only (sessionStorage, per attempt), so a
// refresh keeps it and nothing about timing is ever sent to the server or logged.
import { create } from 'zustand';
import { stepSegment } from '../../shared/lessons';
import { useStore } from '../store';
import { useLesson } from './store';

/** A gap longer than this (laptop asleep, browser frozen) doesn't count as lesson time. */
const MAX_GAP_MS = 90_000;
const KEY = (attemptId: string) => `ssa-clock:${attemptId}`;

interface ClockState {
  attemptId: string | null;
  /** Milliseconds spent per timing-plan segment ("Hook", "Teach 1", "Decision 2", …). */
  spent: Record<string, number>;
}

export const useLessonClock = create<ClockState>(() => ({ attemptId: null, spent: {} }));

function load(attemptId: string): Record<string, number> {
  try {
    const raw = sessionStorage.getItem(KEY(attemptId));
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, n]) => typeof n === 'number' && n >= 0)) as Record<string, number>;
  } catch {
    /* nothing kept */
  }
  return {};
}

function save(attemptId: string, spent: Record<string, number>) {
  try {
    sessionStorage.setItem(KEY(attemptId), JSON.stringify(spent));
  } catch {
    /* storage full or blocked: the clock still runs for this page */
  }
}

/** Adds the time since the last tick to the segment on stage (only while the lesson screen shows it). */
export function tickLessonClock(now: number, last: number) {
  const { attempt, lesson, progress } = useLesson.getState();
  const clock = useLessonClock.getState();
  if (!attempt || !lesson) {
    if (clock.attemptId) useLessonClock.setState({ attemptId: null, spent: {} });
    return;
  }
  if (clock.attemptId !== attempt.id) useLessonClock.setState({ attemptId: attempt.id, spent: load(attempt.id) });
  const segment = stepSegment(progress.step);
  const gap = now - last;
  if (!segment || gap <= 0 || gap > MAX_GAP_MS || useStore.getState().screen !== 'lesson' || attempt.status === 'abandoned') return;
  const spent = { ...useLessonClock.getState().spent, [segment]: (useLessonClock.getState().spent[segment] ?? 0) + gap };
  useLessonClock.setState({ spent });
  save(attempt.id, spent);
}

/** Starts the clock; returns a stop function. */
export function startLessonClock(): () => void {
  let last = Date.now();
  const id = setInterval(() => {
    const now = Date.now();
    tickLessonClock(now, last);
    last = now;
  }, 1000);
  return () => clearInterval(id);
}
