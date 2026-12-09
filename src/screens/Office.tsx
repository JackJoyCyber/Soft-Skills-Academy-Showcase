// The team's isometric office: eight weekly destinations, a week index, the team character standing at
// the next destination, coworkers at their usual spots, and a camera that zooms into a destination
// when it is chosen (click, arrow keys, number keys or the index).
import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '../api/client';
import { enqueue } from '../api/queue';
import { ReasonDialog } from '../facilitator/ReasonDialog';
import { useLesson } from '../lesson/store';
import { stepName } from '../facilitator/LessonPanel';
import { AbilityGlyph } from '../components/AbilityGlyph';
import { CharacterArt, CoworkerArt, growthOf } from '../components/CharacterArt';
import { CONTENT, paletteHex, WEEKS } from '../lib/content';
import { iso, UNIT, type Pt } from '../office/iso';
import { CHAR_H, COWORKER_H, FEET, FRAME_RATIO, isLocationId, OFFICE_LAYOUT, PIN_R, PIN_Z, zoneCenter, zonePoint, type LocationId } from '../office/layout';
import { destinationStatus, nextWeek, statusLine, weekFlag, type DestinationStatus, type WeekFlag } from '../office/model';
import { OfficeEmblems } from '../office/Emblems';
import { deskUpgrades, OFFICE_FRONT, OfficeScene } from '../office/OfficeScene';
import { useStore } from '../store';
import type { WeekInfo } from '../../shared/schema';
import type { TeamCard } from '../../shared/types';

const ZOOM = 1.65;
const FOCUS_TARGET: Pt = { x: 860, y: 620 };

const locationOf = (w: WeekInfo): LocationId => (isLocationId(w.location) ? w.location : 'desk');

export function Office() {
  const state = useStore((s) => s.state)!;
  const selectedTeamId = useStore((s) => s.selectedTeamId);
  const officeWeek = useStore((s) => s.officeWeek);
  const setOfficeWeek = useStore((s) => s.setOfficeWeek);
  const setScreen = useStore((s) => s.setScreen);
  const team = state.teams.find((t) => t.id === selectedTeamId) ?? state.teams[0];
  return <OfficeView team={team} focusWeek={officeWeek} onFocus={setOfficeWeek} onBack={() => setScreen('home')} />;
}

interface ViewProps {
  team: TeamCard;
  focusWeek: number | null;
  onFocus: (week: number | null) => void;
  onBack?: () => void;
  /** Style frame: show only these weeks' hotspots. */
  onlyWeeks?: number[];
}

export function OfficeView({ team, focusWeek, onFocus, onBack, onlyWeeks }: ViewProps) {
  const accent = paletteHex(team.paletteKey);
  const progress = team.progress;
  const level = progress?.level ?? 1;
  const weeks = WEEKS;
  const visibleWeeks = onlyWeeks ? weeks.filter((w) => onlyWeeks.includes(w.week)) : weeks;
  const focus = focusWeek ? weeks.find((w) => w.week === focusWeek) ?? null : null;
  const focusLoc = focus ? locationOf(focus) : null;
  const upNext = nextWeek(weeks, progress);
  const upNextWeek = weeks.find((w) => w.week === upNext);
  // Hovering a hotspot or an index row highlights the destination in both places.
  // Kept in the store so an audience window shows the same highlight.
  const hover = useStore((s) => s.officeHover);
  const setHover = useStore((s) => s.setOfficeHover);
  const hoverWeek = hover ? weeks.find((w) => w.week === hover) : null;
  const highlight = focusLoc ?? (hoverWeek ? locationOf(hoverWeek) : null);

  const camera = useMemo(() => {
    if (!focusLoc) return 'translate(0px, 0px) scale(1)';
    const [cx, cy] = zoneCenter(focusLoc);
    const p = iso(cx, cy, 0.8);
    return `translate(${FOCUS_TARGET.x - ZOOM * p.x}px, ${FOCUS_TARGET.y - ZOOM * p.y}px) scale(${ZOOM})`;
  }, [focusLoc]);

  // People in the office, each doing what that place is for (sitting at the desk, pointing at the
  // board, on the phone…), drawn back to front together with the furniture they sit behind.
  const figures = useMemo(() => {
    const list: { key: string; x: number; y: number; z: number; seated: boolean; node: (h: number) => React.ReactNode; h: number }[] = [];
    const nextZone = upNextWeek ? OFFICE_LAYOUT[locationOf(upNextWeek)] : null;
    const standAt = upNextWeek ? zonePoint(locationOf(upNextWeek), nextZone!.stand) : ([6.6, 6.9] as [number, number]);
    const pose = nextZone?.pose ?? {};
    list.push({
      key: 'team',
      x: standAt[0],
      y: standAt[1],
      z: pose.z ?? 0,
      seated: !!pose.seated,
      h: CHAR_H,
      node: (h) => (
        <CharacterArt
          seated={pose.seated}
          action={pose.action}
          characterId={team.characterId}
          accent={accent}
          stage={progress?.stage ?? 1}
          mess={progress?.mess ?? 0}
          {...growthOf(progress)}
          expression={progress?.mess === 3 ? 'concerned' : focus && progress?.completedWeeks.includes(focus.week) ? 'pleased' : 'neutral'}
          title={`${team.characterName}, ${team.teamName}`}
          className="h-full w-full"
        />
      ),
    });
    for (const [loc, z] of Object.entries(OFFICE_LAYOUT) as [LocationId, (typeof OFFICE_LAYOUT)[LocationId]][]) {
      if (!z.coworker || !z.coworkerStand) continue;
      const cw = CONTENT.cast.coworkers.find((c) => c.id === z.coworker);
      if (!cw) continue;
      const [x, y] = zonePoint(loc, z.coworkerStand);
      const cp = z.coworkerPose ?? {};
      list.push({
        key: cw.id,
        x,
        y,
        z: cp.z ?? 0,
        seated: !!cp.seated,
        h: COWORKER_H,
        node: () => <CoworkerArt coworkerId={cw.id} accent={cw.accent} pose="office" seated={cp.seated} action={cp.action} title={`${cw.name}, ${cw.role}`} className="h-full w-full" />,
      });
    }
    return list;
  }, [team, accent, progress, focus, upNextWeek]);
  const layers = useMemo(
    () =>
      [
        ...figures.map((f) => ({ depth: f.x + f.y, figure: f, front: null })),
        ...OFFICE_FRONT.map((front) => ({ depth: front.depth, figure: null, front })),
        // the level upgrades on the team's desk, just in front of the desk itself
        { depth: 20.81, figure: null, front: { key: 'desk-upgrades', depth: 20.81, node: deskUpgrades(level) } },
      ].sort((a, b) => a.depth - b.depth),
    [figures, level],
  );

  return (
    <div className="absolute inset-0 overflow-hidden" data-testid="office" data-team-id={team.id}>
      {/* camera: scene, people and hotspots move together */}
      <div
        className="absolute inset-0 origin-top-left transition-transform duration-[850ms] ease-[cubic-bezier(0.22,0.9,0.25,1)]"
        style={{ transform: camera }}
        data-testid="office-camera"
        data-focus={focusLoc ?? ''}
      >
        <OfficeScene highlight={highlight} accent={accent} level={level} />
        <OfficeEmblems weeks={weeks} abilities={progress?.abilities} accent={accent} part="pennants" />
        {layers.map(({ figure: f, front }) => {
          if (front)
            return (
              <svg key={front.key} viewBox="0 0 1920 1080" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" data-front={front.key}>
                {front.node}
              </svg>
            );
          const p = iso(f!.x, f!.y, f!.z);
          const w = f!.h * FRAME_RATIO;
          return (
            <div
              key={f!.key}
              className="pointer-events-none absolute"
              style={{ left: p.x - w / 2, top: p.y - f!.h * FEET, width: w, height: f!.h }}
              data-testid={`office-figure-${f!.key}`}
              data-seated={f!.seated || undefined}
            >
              {/* contact shadow on the floor (or the stage) under the feet */}
              <div
                className="absolute left-1/2 -translate-x-1/2 rounded-[50%]"
                style={{ top: f!.h * FEET - 7, width: w * 0.62, height: 14, background: 'radial-gradient(closest-side, rgba(4,8,20,0.55), rgba(4,8,20,0))' }}
              />
              <div className="relative h-full w-full">{f!.node(f!.h)}</div>
            </div>
          );
        })}
        <OfficeEmblems weeks={weeks} abilities={progress?.abilities} accent={accent} part="props" />
        {visibleWeeks.map((w) => (
          <Hotspot
            key={w.week}
            week={w}
            status={destinationStatus(w, weeks, progress)}
            flag={weekFlag(w.week, progress)}
            earned={!!progress?.abilities.includes(w.ability)}
            accent={accent}
            focused={focus?.week === w.week}
            dimmed={!!focus && focus.week !== w.week}
            here={upNext === w.week}
            hovered={hover === w.week}
            onHover={(on) => setHover(on ? w.week : null)}
            onClick={() => onFocus(focus?.week === w.week ? null : w.week)}
          />
        ))}
      </div>

      {/* keeps the header and index readable over the scene, more so when zoomed in */}
      <div
        className="pointer-events-none absolute inset-y-0 left-0 w-[640px] transition-opacity duration-700"
        style={{ background: 'linear-gradient(90deg, rgba(10,16,32,0.94) 0%, rgba(10,16,32,0.82) 60%, rgba(10,16,32,0) 100%)', opacity: focus ? 1 : 0.55 }}
      />
      {/* header */}
      <header className="pointer-events-none absolute left-16 top-12">
        <div className="text-[24px] font-semibold uppercase tracking-[0.14em]" style={{ color: accent }}>
          {team.teamName}
        </div>
        <div className="mt-1 text-[54px] font-extrabold leading-none tracking-tight text-ink" data-testid="office-title">
          {team.characterName}'s office
        </div>
      </header>

      <WeekIndex weeks={weeks} team={team} accent={accent} focusWeek={focus?.week ?? null} hoverWeek={hover} onHover={setHover} onFocus={onFocus} />

      {onBack && !focus && (
        <button
          type="button"
          onClick={onBack}
          className="focus-ring absolute bottom-12 left-16 rounded-full bg-white/8 px-6 py-3 text-[22px] font-semibold text-ink-soft hover:bg-white/15 hover:text-ink"
          data-testid="office-back"
        >
          ← Team ring
        </button>
      )}

      {focus && <DestinationCard week={focus} status={destinationStatus(focus, weeks, progress)} accent={accent} team={team} onClose={() => onFocus(null)} />}
    </div>
  );
}

function Hotspot({ week, status, flag, earned, accent, focused, dimmed, here, hovered, onHover, onClick }: { week: WeekInfo; status: DestinationStatus; flag: WeekFlag | null; earned: boolean; accent: string; focused: boolean; dimmed: boolean; here: boolean; hovered: boolean; onHover: (on: boolean) => void; onClick: () => void }) {
  const [cx, cy] = zoneCenter(locationOf(week));
  const p = iso(cx, cy, PIN_Z);
  const completed = status === 'completed';
  const soon = status === 'soon';
  const ring = completed ? accent : soon ? 'rgba(255,255,255,0.35)' : '#ffd27a';
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
      onFocus={() => onHover(true)}
      onBlur={() => onHover(false)}
      className={`focus-ring absolute h-[62px] w-[62px] rounded-full transition-opacity duration-500 ${dimmed ? 'opacity-0' : 'opacity-100'}`}
      style={{ left: p.x - PIN_R, top: p.y - PIN_R, pointerEvents: dimmed ? 'none' : undefined, zIndex: hovered ? 2 : 1 }}
      aria-label={`Week ${week.week}: ${week.skill}, ${week.locationLabel.toLowerCase()}, ${statusLine(status, flag).toLowerCase()}${earned ? `, ${week.ability} ability earned` : ''}`}
      aria-pressed={focused}
      data-testid={`hotspot-${week.week}`}
      data-status={status}
      data-flag={flag?.kind}
      tabIndex={dimmed ? -1 : 0}
    >
      <span className={`relative flex h-[62px] w-[62px] items-center justify-center rounded-full border-[3px] text-[28px] font-extrabold shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition-transform ${focused ? '' : 'float-y'} ${hovered ? 'scale-115' : ''}`} style={{ borderColor: ring, background: completed ? accent : '#0f1830', color: completed ? '#0b1120' : soon ? '#c3cbdc' : '#ffd27a' }}>
        {(here || focused) && !soon && <span className="hotspot-pulse absolute inset-0 rounded-full border-[3px]" style={{ borderColor: ring }} />}
        {completed ? <AbilityGlyph week={week.week} color="#0b1120" size={36} /> : week.week}
        {/* amber marker: an answer to give again, or the lesson set to be retaken */}
        {flag && (
          <span
            className="absolute -right-2 -top-2 flex h-[26px] min-w-[26px] items-center justify-center rounded-full border-2 border-[#0b1120] bg-[#ffd27a] px-1 text-[15px] font-extrabold text-[#0b1120]"
            data-testid={`hotspot-flag-${week.week}`}
            aria-hidden="true"
          >
            {flag.kind === 'redo' ? flag.count : '↺'}
          </span>
        )}
      </span>
      {/* stem down to the zone floor, so the marker reads as belonging to this zone */}
      <span className="pointer-events-none absolute left-1/2 top-[62px] w-[3px] -translate-x-1/2 rounded-full" style={{ height: PIN_Z * UNIT - PIN_R, background: `linear-gradient(${ring}, transparent)` }} />
      <span className="pointer-events-none absolute left-1/2 h-[14px] w-[34px] -translate-x-1/2 rounded-[50%]" style={{ top: PIN_R + PIN_Z * UNIT - 7, background: ring, opacity: 0.45 }} />
      {hovered && !focused && (
        <span className="effect-bubble absolute left-1/2 top-[70px] -translate-x-1/2 whitespace-nowrap rounded-full bg-[#0b1120]/90 px-4 py-1.5 text-[19px] font-semibold text-ink shadow-lg" data-testid="hotspot-label">
          {week.skill}
          {soon && <span className="ml-2 text-[15px] font-semibold uppercase tracking-[0.08em] text-ink-faint">Soon</span>}
        </span>
      )}
    </button>
  );
}

function WeekIndex({ weeks, team, accent, focusWeek, hoverWeek, onHover, onFocus }: { weeks: WeekInfo[]; team: TeamCard; accent: string; focusWeek: number | null; hoverWeek: number | null; onHover: (w: number | null) => void; onFocus: (w: number | null) => void }) {
  return (
    <nav className="absolute left-16 top-[200px] w-[400px]" aria-label="Weekly destinations" data-testid="week-index">
      <ol className="space-y-2">
        {weeks.map((w) => {
          const status = destinationStatus(w, weeks, team.progress);
          const flag = weekFlag(w.week, team.progress);
          const active = focusWeek === w.week;
          return (
            <li key={w.week}>
              <button
                type="button"
                onClick={() => onFocus(active ? null : w.week)}
                onPointerEnter={() => onHover(w.week)}
                onPointerLeave={() => onHover(null)}
                className={`focus-ring flex w-full items-center gap-4 rounded-2xl border px-4 py-2.5 text-left transition-colors ${active ? 'bg-white/12' : hoverWeek === w.week ? 'border-transparent bg-white/8' : 'border-transparent'}`}
                style={{ borderColor: active ? accent : undefined }}
                data-testid={`index-week-${w.week}`}
              >
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[20px] font-bold"
                  style={{
                    background: status === 'completed' ? accent : 'rgba(255,255,255,0.07)',
                    color: status === 'completed' ? '#0b1120' : status === 'soon' ? '#9aa6bd' : '#ffd27a',
                  }}
                >
                  {status === 'completed' ? <AbilityGlyph week={w.week} color="#0b1120" size={24} /> : w.week}
                </span>
                <span className="min-w-0">
                  <span className={`block truncate text-[22px] font-semibold leading-tight ${status === 'soon' ? 'text-ink-soft' : 'text-ink'}`}>{w.skill}</span>
                  <span className={`block text-[16px] ${flag ? 'font-semibold text-[#ffd27a]' : 'text-ink-faint'}`} data-testid={`index-status-${w.week}`}>
                    {statusLine(status, flag)}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** The session the lesson store was last loaded for (see LessonLauncher). */
let loadedForSession: string | null = null;

/** Start, resume or review the week's lesson from its destination card (only for the team in session). */
function LessonLauncher({ week, status, team, accent }: { week: WeekInfo; status: DestinationStatus; team: TeamCard; accent: string }) {
  const setScreen = useStore((s) => s.setScreen);
  const facilitator = useStore((s) => s.mode === 'facilitator' && s.auth?.role !== 'presenter');
  const refreshState = useStore((s) => s.refreshState);
  const attempt = useLesson((s) => s.attempt);
  const runningRaw = useLesson((s) => s.running);
  const loadedTeam = useLesson((s) => s.teamId);
  const step = useLesson((s) => s.progress.step);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const correctionsOnly = useStore((s) => s.state?.session?.purpose === 'corrections');
  const [unlocking, setUnlocking] = useState(false);

  const sessionId = useStore((s) => s.state?.session?.id ?? null);
  useEffect(() => {
    // Read the team's lesson afresh for each session: changes made between sessions (a void in Admin, a
    // retake) must show on the card, not the lesson this window last held.
    if (team.inSession && (loadedTeam !== team.id || loadedForSession !== sessionId)) {
      loadedForSession = sessionId;
      void useLesson.getState().load(team.id);
    }
  }, [team.inSession, team.id, loadedTeam, sessionId]);

  const note = (text: string, testId?: string) => (
    <div className="mt-8 text-[22px] text-ink-soft" data-testid={testId}>
      {text}
    </div>
  );
  const button = (label: string, onClick: () => void, testId: string, secondary = false) => (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={`focus-ring mt-6 flex w-full items-center justify-center gap-3 rounded-full px-8 py-4 text-[26px] font-bold shadow-xl transition-transform hover:scale-[1.01] disabled:opacity-60 ${secondary ? 'border border-white/20 bg-white/8 text-ink' : 'text-[#0b1120]'}`}
      style={secondary ? undefined : { background: accent }}
      data-testid={testId}
    >
      {label} <span aria-hidden="true">→</span>
    </button>
  );
  const start = async (replay: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await useLesson.getState().start(team.id, week.week, replay);
      setScreen('lesson');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The lesson could not be started. Check the connection.');
    } finally {
      setBusy(false);
    }
  };
  const redo = async () => {
    setBusy(true);
    setError(null);
    try {
      await useLesson.getState().openRedo(team.id, week.week);
      setScreen('lesson');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The lesson could not be opened. Check the connection.');
    } finally {
      setBusy(false);
    }
  };
  // The lesson that waited in progress while a voided answer was given again: load it and carry on.
  const resumeRunning = async (attemptId: string) => {
    setBusy(true);
    setError(null);
    try {
      await useLesson.getState().load(team.id, attemptId);
      if (useLesson.getState().attempt?.id !== attemptId) throw new Error('not loaded');
      setScreen('lesson');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The lesson could not be opened. Check the connection.');
    } finally {
      setBusy(false);
    }
  };
  const showSummary = () => {
    useLesson.getState().go('summary');
    setScreen('lesson');
  };
  const errorLine = error && (
    <div className="mt-3 text-center text-[20px] text-[#ffb4aa]" role="alert">
      {error}
    </div>
  );

  if (!team.inSession) {
    return note(status === 'completed' ? `${team.characterName} completed this destination.` : `Start a session for ${team.teamName} to play this lesson.`);
  }
  if (correctionsOnly) return note('Lessons start in a training session.');
  const mine = loadedTeam === team.id ? attempt : null;
  // The lesson that counts and is still in progress, even while another lesson is on screen (a redo).
  const running = loadedTeam === team.id ? runningRaw : null;
  // An unfinished practice run never holds anything back: starting a lesson, answering again or a retake closes it.
  const practice = mine?.status === 'active' && mine.kind === 'replay' ? mine : null;
  const flag = weekFlag(week.week, team.progress);
  const practiceNote = (action: string) =>
    practice && (
      <div className="mt-3 text-center text-[19px] text-ink-faint" data-testid="practice-closes">
        {action} closes the unfinished practice run of Week {practice.week} (practice earns nothing).
      </div>
    );
  if (mine && mine.week === week.week && mine.status === 'active' && (!practice || !flag)) {
    return (
      <>
        {button(practice ? 'Resume practice' : 'Resume lesson', () => setScreen('lesson'), 'resume-lesson')}
        <div className="mt-3 text-center text-[19px] text-ink-faint">Saved at: {stepName(step)}</div>
      </>
    );
  }
  if (mine && mine.week === week.week && mine.status === 'completed' && !mine.approvedAt) {
    return button('Show the lesson summary', showSummary, 'resume-lesson');
  }
  if (running && running.week === week.week && mine?.id !== running.id) {
    return (
      <>
        {button('Resume lesson', () => void resumeRunning(running.id), 'resume-running')}
        <div className="mt-3 text-center text-[19px] text-ink-faint">It waited, saved, while a voided answer was given again.</div>
        {errorLine}
      </>
    );
  }
  // A voided answer can be given again while another lesson waits in progress; anything else waits for it.
  const redoHere = status === 'completed' && flag?.kind === 'redo';
  if (running && !redoHere) return note(`Week ${running.week} is still in progress. Finish it first.`);
  if (mine?.status === 'completed' && !mine.approvedAt) return note(`Week ${mine.week} is being saved. Open its summary first.`, 'awaiting-approval');

  if (status === 'completed') {
    const redoWaiting = flag?.kind === 'redo';
    const redoOpen = !!(mine && mine.week === week.week && mine.status === 'completed' && mine.redo);
    const count = flag?.kind === 'redo' ? flag.count : 0;
    return (
      <>
        {redoWaiting
          ? note(
              count === 1
                ? 'A decision in this lesson was voided. Answer it again to finish the lesson’s score.'
                : `${count} decisions in this lesson were voided. Answer them again to finish the lesson’s score.`,
              'redo-note',
            )
          : note(`${team.characterName} completed this destination.`)}
        {redoWaiting && (redoOpen ? button('Resume: answer it again', () => void redo(), 'resume-redo') : button(count === 1 ? 'Answer the voided decision again' : 'Answer the voided decisions again', () => void redo(), 'redo-lesson'))}
        {redoWaiting && practiceNote('Answering again')}
        {redoWaiting && running && (
          <div className="mt-3 text-center text-[19px] text-ink-faint" data-testid="running-waits">
            Week {running.week} stays in progress, saved where it is: resume it from its card afterwards.
          </div>
        )}
        {!redoWaiting && mine && mine.week === week.week && mine.approvedAt && button('Show the lesson summary', showSummary, 'resume-lesson', true)}
        {/* Practice waits until the lesson's own answers are complete. */}
        {!redoWaiting && button('Replay as practice', () => void start(true), 'replay-lesson', true)}
        {!redoWaiting && practiceNote('Starting a new one')}
        {errorLine}
      </>
    );
  }
  if (status === 'locked') {
    const first = WEEKS.find((w) => w.week < week.week && w.status === 'published' && !team.progress?.completedWeeks.includes(w.week));
    return (
      <>
        {note(`Lessons run in order: Week ${first?.week ?? week.week - 1} comes first.`, 'locked-note')}
        {facilitator && (
          <button
            type="button"
            className="focus-ring mt-4 rounded-full border border-[#ffd27a]/50 px-6 py-2.5 text-[20px] font-semibold text-[#ffd27a] hover:bg-[#ffd27a]/10"
            onClick={() => setUnlocking(true)}
            data-testid="unlock-week"
          >
            Open this week early…
          </button>
        )}
        {unlocking && (
          <ReasonDialog
            title={`Open Week ${week.week} early for ${team.teamName}?`}
            body="The team can play this lesson before the earlier ones. The earlier weeks stay open."
            confirmLabel="Open early"
            placeholder="e.g. Team missed Week 1; catching up later"
            onConfirm={async (reason) => {
              await enqueue('POST', `/api/teams/${team.id}/unlocks`, { week: week.week, reason });
              await refreshState();
            }}
            onClose={() => setUnlocking(false)}
          />
        )}
      </>
    );
  }
  return (
    <>
      {flag?.kind === 'retake' && note(`Set aside to be retaken: play it again from the start. It is scored afresh, and the ${week.ability} emblem comes back, with its pin, when it is completed.`, 'retake-note')}
      {button(status === 'next' ? 'Start lesson' : 'Start this lesson', () => void start(false), 'start-lesson')}
      {practiceNote('Starting')}
      {errorLine}
    </>
  );
}

function DestinationCard({ week, status, accent, team, onClose }: { week: WeekInfo; status: DestinationStatus; accent: string; team: TeamCard; onClose: () => void }) {
  const earned = status === 'completed';
  return (
    <section
      key={week.week}
      className="glass screen-in absolute right-16 top-[150px] w-[620px] rounded-[36px] p-10 shadow-2xl"
      style={{ background: 'rgba(14, 21, 38, 0.86)' }}
      data-testid="destination-card"
      data-week={week.week}
      aria-live="polite"
    >
      <div className="flex items-start justify-between gap-6">
        <div className="text-[20px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
          Week {week.week} · {week.locationLabel}
        </div>
        <button type="button" onClick={onClose} className="focus-ring -mr-3 -mt-3 rounded-full px-3 py-1 text-[30px] leading-none text-ink-faint hover:bg-white/10 hover:text-ink" aria-label="Back to the whole office" data-testid="destination-close">
          ×
        </button>
      </div>
      <h2 className="mt-3 text-[58px] font-extrabold leading-[1.05] tracking-tight text-ink">{week.skill}</h2>
      {week.title && <div className="mt-2 text-[28px] font-semibold" style={{ color: accent }}>“{week.title}”</div>}
      <p className="mt-5 text-[25px] leading-snug text-ink-soft">{week.teaser}</p>

      <div className="mt-8 flex items-center gap-5 rounded-3xl border p-5" style={{ borderColor: earned ? accent : 'rgba(255,255,255,0.12)', background: earned ? `${accent}22` : 'rgba(255,255,255,0.03)' }}>
        <div className="flex h-[76px] w-[76px] shrink-0 items-center justify-center rounded-2xl" style={{ background: earned ? accent : 'rgba(255,255,255,0.06)', border: earned ? undefined : '2px dashed rgba(255,255,255,0.22)' }}>
          <AbilityGlyph week={week.week} color={earned ? '#0b1120' : 'rgba(255,255,255,0.4)'} size={46} />
        </div>
        <div>
          <div className="text-[16px] font-semibold uppercase tracking-[0.12em] text-ink-faint">{earned ? 'Ability earned' : 'Ability to earn'}</div>
          <div className="text-[30px] font-bold text-ink">{week.ability}</div>
          <div className="text-[20px] text-ink-soft">{week.abilityMeaning}</div>
        </div>
      </div>

      {status === 'soon' ? (
        <div className="mt-8 flex items-center gap-4" data-testid="coming-soon">
          <span className="shrink-0 whitespace-nowrap rounded-full border border-white/20 bg-white/8 px-5 py-2 text-[20px] font-bold uppercase tracking-[0.12em] text-ink">Coming soon</span>
          <span className="text-[21px] text-ink-faint">This destination opens later in the programme.</span>
        </div>
      ) : (
        <LessonLauncher week={week} status={status} team={team} accent={accent} />
      )}
    </section>
  );
}
