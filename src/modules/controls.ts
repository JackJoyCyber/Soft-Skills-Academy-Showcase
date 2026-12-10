// Keys on the module, library and course screens (Academy Stage 2). Lock-in and complete are
// press-and-hold (800 ms, Enter), like the lessons, so a slip never records an answer.
import { HOLD_MS } from '../components/HoldButton';
import { useStore } from '../store';
import { findCourse } from '../../shared/academy';
import { moduleBlockedBy } from '../../shared/modules';
import type { ChoiceKey } from '../../shared/schema';
import { answerOf, filterLibrary, questionOf, useModule } from './store';

let holdTimer: ReturnType<typeof setTimeout> | null = null;

function holdAction(): 'lock' | 'complete' | null {
  const { content, run, step, selected } = useModule.getState();
  if (!content || !run || run.status !== 'in_progress') return null;
  const q = questionOf(content, step);
  if (q) return !answerOf(run, q.id) && selected[q.id] ? 'lock' : null;
  return step === 'wrap' ? 'complete' : null;
}

export function cancelModuleHold() {
  if (holdTimer) clearTimeout(holdTimer);
  holdTimer = null;
  if (useModule.getState().hold) useModule.getState().setHold(null);
}

function startHold() {
  const s = useModule.getState();
  const action = holdAction();
  if (s.hold || !action) return;
  s.setHold({ since: performance.now() });
  holdTimer = setTimeout(() => {
    holdTimer = null;
    useModule.getState().setHold(null);
    if (holdAction() !== action) return;
    if (action === 'lock') useModule.getState().lockIn();
    else void useModule.getState().complete();
  }, HOLD_MS);
}

export function handleModuleKey(e: KeyboardEvent): boolean {
  const s = useModule.getState();
  const k = e.key;
  if (k === 'Enter') {
    if (!e.repeat) startHold();
  } else if (k === 'ArrowRight' || k.toLowerCase() === 'n') s.next();
  else if (k === 'ArrowLeft' || k.toLowerCase() === 'b') s.back();
  else if (/^[1-4]$/.test(k)) s.select(('ABCD'[Number(k) - 1]) as ChoiceKey);
  else if (k === 'Escape') s.leave();
  else return false;
  e.preventDefault();
  return true;
}

export function handleModuleKeyUp(e: KeyboardEvent) {
  if (e.key === 'Enter') cancelModuleHold();
}

/** Library: ←/→ or ↑/↓ step through the terms shown, Esc goes back to the course page. */
export function handleLibraryKey(e: KeyboardEvent): boolean {
  const s = useModule.getState();
  const shown = s.library ? filterLibrary(s.library.terms, s.libraryQuery).length : 0;
  if (['ArrowRight', 'ArrowDown'].includes(e.key)) s.setLibraryIndex(Math.min(shown - 1, s.libraryIndex + 1));
  else if (['ArrowLeft', 'ArrowUp'].includes(e.key)) s.setLibraryIndex(Math.max(0, s.libraryIndex - 1));
  else if (e.key === 'Escape') useStore.getState().academyBack();
  else return false;
  e.preventDefault();
  return true;
}

/**
 * Course page of a module course: 1–9 start (or resume) that module in the team's session, L opens the
 * reference library. Returns false when the key does nothing here.
 */
export function playModuleKey(key: string): boolean {
  const s = useStore.getState();
  const course = s.state ? findCourse(s.state.academy, s.academyCourseId) : null;
  if (!course || course.player !== 'modules' || course.status !== 'open') return false;
  if (key.toLowerCase() === 'l') {
    void useModule.getState().openLibrary(course.id);
    return true;
  }
  if (!/^[1-9]$/.test(key)) return false;
  return playModule(course.id, Number(key));
}

/** What a module tile offers the team in focus: resume, start, practice, or why not. */
export function moduleAction(courseId: string, position: number): { kind: 'resume' | 'start' | 'practice'; runId?: string } | { kind: 'none'; why: string } {
  const s = useStore.getState();
  const state = s.state;
  const course = state ? findCourse(state.academy, courseId) : null;
  const m = course?.modules.find((x) => x.position === position);
  if (!state || !course || !m) return { kind: 'none', why: 'Not found' };
  if (!m.ready) return { kind: 'none', why: 'Coming soon' };
  const session = state.session;
  if (!session) return { kind: 'none', why: 'Start a session to play' };
  if (session.purpose !== 'training') return { kind: 'none', why: 'Corrections session' };
  const team = state.teams.find((t) => t.id === session.teamId);
  const p = team?.progress?.modules?.[courseId];
  const running = Object.values(team?.progress?.modules ?? {}).find((x) => x.running)?.running ?? null;
  if (running) {
    return running.module === position && p?.running ? { kind: 'resume', runId: running.id } : { kind: 'none', why: `Module ${running.module} is in progress` };
  }
  const done = p?.done ?? [];
  if (done.includes(position)) return { kind: 'practice' };
  const positions = course.modules.filter((x) => x.ready).map((x) => x.position);
  const blocked = moduleBlockedBy(position, positions, done);
  if (blocked !== null) return { kind: 'none', why: position === Math.max(...positions) ? 'Comes last' : `After Module ${blocked}` };
  return { kind: 'start' };
}

export function playModule(courseId: string, position: number): boolean {
  const s = useStore.getState();
  const a = moduleAction(courseId, position);
  if (a.kind === 'none') return false;
  const m = useModule.getState();
  if (a.kind === 'resume') void m.resume(a.runId!);
  else void m.start(s.state!.session!.teamId, courseId, position, a.kind === 'practice');
  return true;
}
