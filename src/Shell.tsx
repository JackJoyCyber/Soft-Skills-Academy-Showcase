// One browser window, two modes. Facilitator Mode wraps the stage in an amber frame with the
// private control panel beside it. Presentation Mode shows only the 1920x1080 stage (this is
// what gets screen-shared in Jitsi) plus a small, hideable operator pill.
import { useEffect } from 'react';
import { useIdle } from './lib/useIdle';
import { Button, Dialog } from './components/Dialog';
import { OperatorPill } from './components/OperatorPill';
import { Stage } from './components/Stage';
import { FacilitatorPanel } from './facilitator/FacilitatorPanel';
import { AdminScreen, useAdmin } from './facilitator/AdminScreen';
import { stepWeek } from './office/model';
import { Home, rotateCarousel } from './screens/Home';
import { Office } from './screens/Office';
import { StyleFrame } from './screens/StyleFrame';
import { AcademyHome, CourseScreen, openNth, SchoolScreen } from './screens/Academy';
import { LessonScreen } from './lesson/LessonScreen';
import { ModuleScreen } from './modules/ModuleScreen';
import { LibraryScreen } from './modules/LibraryScreen';
import { cancelModuleHold, handleLibraryKey, handleModuleKey, handleModuleKeyUp, playModuleKey } from './modules/controls';
import { cancelHold, handleLessonKey, handleLessonKeyUp } from './lesson/controls';
import { useStore } from './store';
import { startLessonClock } from './lesson/clock';
import { closeAudienceWindow, openAudienceWindow, startStageLink, useAudienceLink, useAudienceOpen, type KeyMessage } from './audience/link';

/** Keys pressed in the audience window act here, as if pressed in this window. */
function replayKey(m: KeyMessage) {
  // Not while someone types in this window (a reason, a passphrase): the key would act on the stage.
  const el = document.activeElement as HTMLElement | null;
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
  window.dispatchEvent(new KeyboardEvent(m.phase === 'down' ? 'keydown' : 'keyup', { key: m.key, code: m.code, shiftKey: m.shiftKey, repeat: m.repeat, cancelable: true }));
}

export function StageContent() {
  const screen = useStore((s) => s.screen);
  // Keyed so each screen change fades in.
  return (
    <div key={screen} className="screen-in absolute inset-0">
      {screen === 'office' ? (
        <Office />
      ) : screen === 'styleframe' ? (
        <StyleFrame />
      ) : screen === 'lesson' ? (
        <LessonScreen />
      ) : screen === 'academy' ? (
        <AcademyHome />
      ) : screen === 'school' ? (
        <SchoolScreen />
      ) : screen === 'course' ? (
        <CourseScreen />
      ) : screen === 'module' ? (
        <ModuleScreen />
      ) : screen === 'library' ? (
        <LibraryScreen />
      ) : (
        <Home />
      )}
    </div>
  );
}

function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else void document.documentElement.requestFullscreen().catch(() => undefined);
}

/** Office: arrows step through destinations, 1-8 jump to a week, Esc zooms out, then returns to the ring. */
function handleOfficeKey(e: KeyboardEvent): boolean {
  const s = useStore.getState();
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    s.setOfficeWeek(stepWeek(s.officeWeek, e.key === 'ArrowRight' ? 1 : -1));
  } else if (/^[1-8]$/.test(e.key)) {
    s.setOfficeWeek(Number(e.key));
  } else if (e.key === 'Escape') {
    if (s.officeWeek !== null) s.setOfficeWeek(null);
    else s.setScreen('home');
  } else return false;
  e.preventDefault();
  return true;
}

/** Academy: 1–9 open a school or course, Esc goes up one level (course → school → Academy → team ring). */
function handleAcademyKey(e: KeyboardEvent): boolean {
  // A module course's page: 1–9 play that module in the session, L opens the reference library.
  if (useStore.getState().screen === 'course' && playModuleKey(e.key)) {
    e.preventDefault();
    return true;
  }
  if (/^[1-9]$/.test(e.key)) {
    if (!openNth(Number(e.key))) return false;
  } else if (e.key === 'Escape') useStore.getState().academyBack();
  else return false;
  e.preventDefault();
  return true;
}

function handleStyleFrameKey(e: KeyboardEvent): boolean {
  const s = useStore.getState();
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') s.setStyleFrame(s.styleFrame + (e.key === 'ArrowRight' ? 1 : -1));
  else if (/^[1-3]$/.test(e.key)) s.setStyleFrame(Number(e.key) - 1);
  else if (e.key === 'Escape') s.setScreen('home');
  else return false;
  e.preventDefault();
  return true;
}

export function Shell() {
  const mode = useStore((s) => s.mode);
  const setMode = useStore((s) => s.setMode);
  const confirmOpen = useStore((s) => s.confirmFacilitatorOpen);
  const setConfirmOpen = useStore((s) => s.setConfirmFacilitatorOpen);
  const toggleControls = useStore((s) => s.toggleControls);
  const refreshState = useStore((s) => s.refreshState);
  const screen = useStore((s) => s.screen);
  const sessionRunning = useStore((s) => !!s.state?.session);
  const setScreen = useStore((s) => s.setScreen);
  const idle = useIdle(3000);
  const role = useStore((s) => s.auth?.role);
  const adminOpen = useAdmin((s) => s.open);
  const showAdmin = useAdmin((s) => s.show);
  const closeAdmin = useAdmin((s) => s.close);

  // The style frame is a review tool for between sessions.
  useEffect(() => {
    if (sessionRunning && screen === 'styleframe') setScreen('home');
    // Lessons are played inside a session; when it ends the stage returns to the office.
    if (!sessionRunning && screen === 'lesson') setScreen('office');
    // Modules too: when the session ends the stage returns to the course page.
    if (!sessionRunning && screen === 'module') setScreen('course');
  }, [sessionRunning, screen, setScreen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Stage keys rest while a dialog or the Admin screen is open (Esc there closes Admin).
      if (isTyping(e) || document.querySelector('[role="dialog"]') || useAdmin.getState().open) return;
      const s = useStore.getState();
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (s.mode === 'presentation') s.setConfirmFacilitatorOpen(true);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (s.screen === 'office' && handleOfficeKey(e)) return;
      if (s.screen === 'styleframe' && handleStyleFrameKey(e)) return;
      if ((s.screen === 'academy' || s.screen === 'school' || s.screen === 'course') && handleAcademyKey(e)) return;
      if (s.screen === 'lesson' && handleLessonKey(e)) return;
      if (s.screen === 'module' && handleModuleKey(e)) return;
      if (s.screen === 'library' && handleLibraryKey(e)) return;
      if (e.key === 'ArrowRight' && s.screen === 'home') rotateCarousel(1);
      else if (e.key === 'ArrowLeft' && s.screen === 'home') rotateCarousel(-1);
      else if (e.key.toLowerCase() === 'f') toggleFullscreen();
      else if (e.key.toLowerCase() === 'h' && s.mode === 'presentation') toggleControls();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (useStore.getState().screen === 'lesson') handleLessonKeyUp(e);
      if (useStore.getState().screen === 'module') handleModuleKeyUp(e);
    };
    const onBlur = () => {
      cancelHold();
      cancelModuleHold();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [toggleControls]);

  // Send the stage to an audience window, if one is open.
  useEffect(() => startStageLink(replayKey), []);
  // Time each section of the lesson against its plan (presenter view; this window only).
  useEffect(() => startLessonClock(), []);
  const audienceOpen = useAudienceOpen();
  const linkOwner = useAudienceLink((s) => s.owner);

  // Pick up changes after the laptop wakes or the connection returns.
  useEffect(() => {
    const refresh = () => void refreshState();
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [refreshState]);

  if (mode === 'presentation') {
    return (
      <div className={`h-full ${idle && !confirmOpen ? 'cursor-idle' : ''}`} data-testid="presentation-mode">
        <Stage>
          <StageContent />
        </Stage>
        <OperatorPill />
        {confirmOpen && (
          <Dialog
            title="Switch to Facilitator Mode?"
            onCancel={() => setConfirmOpen(false)}
            actions={
              <>
                <Button variant="primary" data-default onClick={() => setConfirmOpen(false)} data-testid="stay-presenting">
                  Stay in Presentation
                </Button>
                <Button variant="secondary" onClick={() => setMode('facilitator')} data-testid="go-facilitator">
                  Switch
                </Button>
              </>
            }
          >
            Facilitator Mode shows private controls. Stop screen sharing first if participants should not see them.
          </Dialog>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col border-[6px] border-amber bg-night" data-testid="facilitator-mode">
      <div className="flex items-center justify-between bg-amber px-4 py-1.5 text-[#1a1404]">
        <span className="text-sm font-extrabold tracking-[0.18em]" data-testid="view-label">{role === 'presenter' ? 'PRESENTER VIEW · PRIVATE' : 'FACILITATOR VIEW · PRIVATE'}</span>
        <span className="flex items-center gap-2">
          {!linkOwner ? (
            <span className="text-sm font-semibold" data-testid="audience-elsewhere" title="Only one tab can run the audience window; close the other tab to run it from here">
              Audience window runs from your other tab of this site
            </span>
          ) : audienceOpen ? (
            <>
              <span className="text-sm font-semibold" data-testid="audience-status">
                ● Audience window open: share that window
              </span>
              <button
                type="button"
                className="focus-ring rounded-lg px-3 py-1 text-sm font-semibold hover:bg-black/10"
                onClick={() => closeAudienceWindow()}
                data-testid="close-audience"
              >
                Close it
              </button>
            </>
          ) : (
            <button
              type="button"
              className="focus-ring rounded-lg bg-[#1a1404] px-3 py-1 text-sm font-semibold text-[#ffd27a] hover:bg-black"
              onClick={() => openAudienceWindow()}
              title="Opens the stage in its own window for the audience; this window keeps the controls"
              data-testid="go-audience"
            >
              Open audience window ▸
            </button>
          )}
          {role !== 'presenter' && (
            <button
              type="button"
              className="focus-ring rounded-lg px-3 py-1 text-sm font-semibold hover:bg-black/10"
              onClick={() => (adminOpen ? closeAdmin() : showAdmin())}
              aria-pressed={adminOpen}
              title="Teams, history and corrections, data, sign-in"
              data-testid="go-admin"
            >
              {adminOpen ? 'Back to the stage' : 'Admin'}
            </button>
          )}
          <button
            type="button"
            className="focus-ring rounded-lg px-3 py-1 text-sm font-semibold hover:bg-black/10"
            onClick={() => setMode('presentation')}
            title="Shows only the stage in this window"
            data-testid="go-presentation"
          >
            Present in this window
          </button>
        </span>
      </div>
      <div className="relative flex min-h-0 flex-1">
        <AdminScreen />
        <div className="min-w-0 flex-1 p-4">
          <div className="h-full overflow-hidden rounded-xl border border-white/10">
            <Stage>
              <StageContent />
            </Stage>
          </div>
        </div>
        <div className="w-[400px] shrink-0 border-l border-white/10 bg-night">
          <FacilitatorPanel />
        </div>
      </div>
    </div>
  );
}
