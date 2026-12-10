// Compact controls for Presentation Mode: icons with tooltips in the bottom-right corner. Fades
// after 3 seconds without movement and can be hidden entirely with H. The controls follow the
// screen on stage (ring, office or style frame). Leaving Presentation Mode always asks first.
import { useModule } from '../modules/store';
import type { ReactNode } from 'react';
import { useIdle } from '../lib/useIdle';
import { stepWeek } from '../office/model';
import { rotateCarousel } from '../screens/Home';
import { useStore } from '../store';
import { SaveIndicator } from './SaveIndicator';
import { cancelHold, lessonStatus, startHold } from '../lesson/controls';
import { useLesson, type HoldAction } from '../lesson/store';

const IDLE_MS = 3000;

function Icon({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ICONS = {
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  ring: 'M4 12a8 3.5 0 1 0 16 0a8 3.5 0 1 0-16 0M12 4v4',
  office: 'M3 10l9-6 9 6v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  academy: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2.5 9 2.5 12 0v-5M22 9v6',
  up: 'M6 15l6-6 6 6',
  zoomOut: 'M10 4a6 6 0 1 0 0 12a6 6 0 1 0 0-12M20 20l-5.5-5.5M7.5 10h5',
  facilitator: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z',
  lock: 'M5 12.5l4.5 4.5L19 7.5',
  reveal: 'M12 4l2.4 5 5.6.7-4.1 3.8 1 5.5L12 16.4 7.1 19l1-5.5L4 9.7l5.6-.7z',
  explore: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M15.5 8.5l-2 5-5 2 2-5z',
  timer: 'M12 7a7 7 0 1 0 0 14a7 7 0 1 0 0-14M12 10.5V14l2 1.5M9.5 3h5',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  complete: 'M5 21V4M5 4h11l-2 4 2 4H5',
  approve: 'M12 3l2.6 2 3.3-.2.9 3.2 2.7 1.9-1.2 3.1 1.2 3.1-2.7 1.9-.9 3.2-3.3-.2L12 23l-2.6-2-3.3.2-.9-3.2L2.5 16.1l1.2-3.1-1.2-3.1 2.7-1.9.9-3.2 3.3.2zM8.5 13l2.5 2.5 4.5-5',
};

export function OperatorPill() {
  const hidden = useStore((s) => s.controlsHidden);
  const screen = useStore((s) => s.screen);
  const setScreen = useStore((s) => s.setScreen);
  const officeWeek = useStore((s) => s.officeWeek);
  const setOfficeWeek = useStore((s) => s.setOfficeWeek);
  const styleFrame = useStore((s) => s.styleFrame);
  const setStyleFrame = useStore((s) => s.setStyleFrame);
  const session = useStore((s) => s.state?.session);
  const openConfirm = useStore((s) => s.setConfirmFacilitatorOpen);
  const academyBack = useStore((s) => s.academyBack);
  const idle = useIdle(IDLE_MS);

  if (hidden) return null;

  let controls: ReactNode;
  if (screen === 'home') {
    controls = (
      <>
        <Btn label="Previous character (←)" icon="left" onClick={() => rotateCarousel(-1)} disabled={!!session} />
        <Btn label="Next character (→)" icon="right" onClick={() => rotateCarousel(1)} disabled={!!session} />
        <Btn label="Academy" icon="academy" onClick={() => setScreen('academy')} testId="pill-academy" />
      </>
    );
  } else if (screen === 'office') {
    controls = (
      <>
        <Btn label="Team ring" icon="ring" onClick={() => setScreen('home')} testId="pill-home" />
        <Btn label="Academy" icon="academy" onClick={() => setScreen('academy')} testId="pill-academy" />
        <Btn label="Previous destination (←)" icon="left" onClick={() => setOfficeWeek(stepWeek(officeWeek, -1))} testId="pill-prev" />
        <Btn label="Next destination (→)" icon="right" onClick={() => setOfficeWeek(stepWeek(officeWeek, 1))} testId="pill-next" />
        <Btn label="Whole office (Esc)" icon="zoomOut" onClick={() => setOfficeWeek(null)} disabled={officeWeek === null} />
      </>
    );
  } else if (screen === 'academy' || screen === 'school' || screen === 'course') {
    controls = (
      <>
        <Btn label="Team ring" icon="ring" onClick={() => setScreen('home')} testId="pill-home" />
        <Btn label={screen === 'academy' ? 'Team ring (Esc)' : 'Up one level (Esc)'} icon="up" onClick={academyBack} testId="pill-up" />
      </>
    );
  } else if (screen === 'module') {
    controls = (
      <>
        <Btn label="Course page (Esc)" icon="up" onClick={() => useModule.getState().leave()} testId="pill-up" />
        <Btn label="Back (←)" icon="left" onClick={() => useModule.getState().back()} testId="pill-prev" />
        <Btn label="Next (→)" icon="right" onClick={() => useModule.getState().next()} testId="pill-next" />
      </>
    );
  } else if (screen === 'library') {
    controls = (
      <>
        <Btn label="Course page (Esc)" icon="up" onClick={academyBack} testId="pill-up" />
        <Btn label="Previous term (←)" icon="left" onClick={() => useModule.getState().setLibraryIndex(Math.max(0, useModule.getState().libraryIndex - 1))} testId="pill-prev" />
        <Btn label="Next term (→)" icon="right" onClick={() => useModule.getState().setLibraryIndex(useModule.getState().libraryIndex + 1)} testId="pill-next" />
      </>
    );
  } else if (screen === 'lesson') {
    controls = <LessonControls onExit={() => setScreen('office')} />;
  } else {
    controls = (
      <>
        <Btn label="Team ring" icon="ring" onClick={() => setScreen('home')} testId="pill-home" />
        <Btn label="Previous frame (←)" icon="left" onClick={() => setStyleFrame(styleFrame - 1)} />
        <Btn label="Next frame (→)" icon="right" onClick={() => setStyleFrame(styleFrame + 1)} />
      </>
    );
  }

  return (
    <div
      className={`fixed bottom-4 right-4 z-40 flex items-center gap-1 rounded-full border border-white/15 bg-[#0b1120]/85 p-1.5 shadow-xl backdrop-blur transition-opacity duration-500 ${
        idle ? 'opacity-15 hover:opacity-100 focus-within:opacity-100' : 'opacity-100'
      }`}
      data-testid="operator-pill"
    >
      {controls}
      <span className="px-2">
        <SaveIndicator compact />
      </span>
      <Btn label="Facilitator Mode (Ctrl/⌘+Shift+F)" icon="facilitator" onClick={() => openConfirm(true)} testId="pill-facilitator" />
    </div>
  );
}

function LessonControls({ onExit }: { onExit: () => void }) {
  const s = useLesson();
  void s.progress; // re-render when the lesson changes
  const st = lessonStatus();
  return (
    <>
      <Btn label="Office (leave the lesson; it stays saved)" icon="office" onClick={onExit} testId="pill-exit-lesson" />
      <Btn label="Back (←)" icon="left" onClick={s.back} testId="pill-back" />
      {st.phase === 'present' && <HoldBtn label="Lock in the selected answer (hold Enter)" icon="lock" action="lock" disabled={!st.canLock} testId="pill-lock" />}
      {st.canUndo && <Btn label="Undo lock-in (U)" icon="undo" onClick={s.undo} testId="pill-undo" />}
      {st.phase === 'feedback' && <HoldBtn label="Reveal the strongest move (hold R)" icon="reveal" action="reveal" disabled={!st.canReveal} testId="pill-reveal" />}
      {st.phase === 'feedback' && <Btn label="Explore other choices (E)" icon="explore" onClick={s.exploreNext} disabled={!st.canExplore} testId="pill-explore" />}
      {(st.phase === 'present' || st.phase === 'feedback') && <Btn label="Discussion timer (T)" icon="timer" onClick={s.toggleTimer} testId="pill-timer" />}
      {s.progress.step === 'takeaway' && <HoldBtn label="Complete the lesson (hold Enter)" icon="complete" action="complete" disabled={!st.canComplete} testId="pill-complete" />}
      <Btn label="Next (→)" icon="right" onClick={s.next} testId="pill-next" />
    </>
  );
}

function HoldBtn({ label, icon, action, disabled, testId }: { label: string; icon: keyof typeof ICONS; action: HoldAction; disabled?: boolean; testId?: string }) {
  const hold = useLesson((s) => s.hold);
  const active = hold?.action === action;
  return (
    <button
      type="button"
      className={`focus-ring flex h-10 w-10 items-center justify-center rounded-full disabled:opacity-30 ${active ? 'bg-[#ffd27a] text-[#1a1404]' : 'text-[#ffd27a] hover:bg-white/15'}`}
      onPointerDown={() => startHold(action)}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      disabled={disabled}
      aria-label={`${label}: press and hold`}
      title={`${label}: press and hold`}
      data-testid={testId}
    >
      <Icon d={ICONS[icon]} />
    </button>
  );
}

function Btn({ label, icon, onClick, disabled, testId }: { label: string; icon: keyof typeof ICONS; onClick: () => void; disabled?: boolean; testId?: string }) {
  return (
    <button
      type="button"
      className="focus-ring flex h-10 w-10 items-center justify-center rounded-full text-ink hover:bg-white/15 disabled:opacity-30 disabled:hover:bg-transparent"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      data-testid={testId}
    >
      <Icon d={ICONS[icon]} />
    </button>
  );
}
