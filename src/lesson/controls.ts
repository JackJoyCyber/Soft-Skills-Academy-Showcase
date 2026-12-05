// Lesson controls shared by the keyboard, the operator pill and the facilitator panel.
// Lock-in, reveal and complete are press-and-hold (800 ms), so a slip never triggers them.
import { HOLD_MS } from '../components/HoldButton';
import { parseStep } from '../../shared/lessons';
import type { ChoiceKey } from '../../shared/schema';
import { useLesson, type HoldAction } from './store';

export function lessonStatus() {
  const s = useLesson.getState();
  const { decisionKey, phase } = parseStep(s.progress.step);
  const locked = decisionKey ? s.decisions.some((d) => d.decisionKey === decisionKey) : false;
  const allLocked = !!s.lesson && s.lesson.decisions.every((d) => s.decisions.some((r) => r.decisionKey === d.key));
  const active = s.attempt?.status === 'active';
  return {
    phase,
    decisionKey,
    locked,
    canLock: active && phase === 'present' && !locked && !!decisionKey && !!s.progress.selected[decisionKey],
    canReveal: phase === 'feedback' && locked && !!decisionKey && !s.progress.revealed.includes(decisionKey),
    canExplore: phase === 'feedback' && !!decisionKey && s.progress.revealed.includes(decisionKey),
    canComplete: s.progress.step === 'takeaway' && (s.attempt?.status === 'completed' || (active && allLocked)),
    canUndo: !!s.lastLock && Date.now() - s.lastLock.at <= 5000,
    canApprove: s.progress.step === 'summary' && s.attempt?.status === 'completed' && !s.attempt.approvedAt,
  };
}

let holdTimer: ReturnType<typeof setTimeout> | null = null;

function allowed(action: HoldAction) {
  const st = lessonStatus();
  return action === 'lock' ? st.canLock : action === 'reveal' ? st.canReveal : action === 'approve' ? st.canApprove : st.canComplete;
}

export function startHold(action: HoldAction) {
  const s = useLesson.getState();
  if (s.hold || !allowed(action)) return;
  s.setHold({ action, since: performance.now() });
  holdTimer = setTimeout(() => {
    holdTimer = null;
    useLesson.getState().setHold(null);
    runAction(action);
  }, HOLD_MS);
}

export function cancelHold() {
  if (holdTimer) clearTimeout(holdTimer);
  holdTimer = null;
  if (useLesson.getState().hold) useLesson.getState().setHold(null);
}

/** Runs a confirmed action (after a completed hold). */
export function runAction(action: HoldAction) {
  if (!allowed(action)) return;
  const s = useLesson.getState();
  if (action === 'lock') s.lockIn();
  else if (action === 'reveal') s.reveal();
  else if (action === 'approve') s.approve(null, null); // as proposed; a bonus or adjustment is set in the panel
  else s.complete();
}

const HOLD_KEYS: Record<string, () => HoldAction | null> = {
  Enter: () => {
    const step = useLesson.getState().progress.step;
    return lessonStatus().phase === 'present' ? 'lock' : step === 'takeaway' ? 'complete' : step === 'summary' ? 'approve' : null;
  },
  r: () => 'reveal',
};

/** Keys on the lesson screen. Returns true when handled. */
export function handleLessonKey(e: KeyboardEvent): boolean {
  const s = useLesson.getState();
  const st = lessonStatus();
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (HOLD_KEYS[key]) {
    e.preventDefault();
    if (!e.repeat) {
      const action = HOLD_KEYS[key]();
      if (action) startHold(action);
    }
    return true;
  }
  if (key === 'ArrowRight' || key === 'n') s.next();
  else if (key === 'ArrowLeft' || key === 'b') s.back();
  else if (/^[1-4]$/.test(key)) {
    const choice = 'ABCD'[Number(key) - 1] as ChoiceKey;
    if (st.phase === 'present') s.select(choice);
    else if (st.canExplore) {
      const chosen = s.decisions.find((d) => d.decisionKey === st.decisionKey)?.choiceKey;
      s.explore(choice === chosen ? null : choice);
    } else return false;
  } else if (key === 'u') s.undo();
  else if (key === 'e') {
    if (st.canExplore) s.exploreNext();
  } else if (key === 't') s.toggleTimer();
  else if (key === 'Escape') {
    if (s.progress.exploring) s.explore(null);
  } else return false;
  e.preventDefault();
  return true;
}

export function handleLessonKeyUp(e: KeyboardEvent) {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (HOLD_KEYS[key]) cancelHold();
}
