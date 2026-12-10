// Private facilitator controls: start and end today's session, edit, add and remove teams between
// sessions, sign out. Shown only in Facilitator Mode, never on the presentation stage.
import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import { enqueue } from '../api/queue';
import { Button } from '../components/Dialog';
import { HoldButton } from '../components/HoldButton';
import { SaveIndicator } from '../components/SaveIndicator';
import { CONTENT_VERSION, PALETTE, paletteHex } from '../lib/content';
import { useIsFacilitator, useStore } from '../store';
import type { AppState, TeamCard } from '../../shared/types';
import { LessonPanel } from './LessonPanel';
import { LibraryPanel, ModulePanel } from './ModulePanel';
import { HistoryPanel } from './HistoryPanel';
import { useExportPrompt } from './DataPanel';
import { LookPicker } from './TeamsPanel';
import { useAdmin } from './AdminScreen';

export function FacilitatorPanel() {
  const state = useStore((s) => s.state)!;
  const session = state.session;
  const sessionTeam = session ? state.teams.find((t) => t.id === session.teamId) : null;
  const screen = useStore((s) => s.screen);
  const isFacilitator = useIsFacilitator();

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-5" data-testid="facilitator-panel">
      <section className="rounded-2xl border border-white/10 bg-night-2 p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-ink">Today's session</h2>
          <SaveIndicator />
        </div>
        {session && sessionTeam ? <RunningSession team={sessionTeam} startedAt={session.startedAt} /> : <StartSession teams={state.teams} />}
      </section>

      {screen === 'lesson' && session && <LessonPanel />}
      {screen === 'module' && <ModulePanel />}
      <LibraryPanel />

      <StageNav sessionRunning={!!session} />

      <TeamHistory />

      {isFacilitator ? (
        <AdminCard />
      ) : (
        <p className="rounded-2xl border border-white/10 bg-night-2 p-5 text-sm text-ink-soft" data-testid="presenter-note">
          Signed in as <b className="text-ink">presenter</b>: run sessions and lessons. Team changes, data, bonuses, adjustments, voids and corrections are the facilitator's.
        </p>
      )}

      <section className="rounded-2xl border border-white/10 bg-night-2 p-5 text-sm text-ink-soft">
        <h2 className="text-lg font-bold text-ink">Shortcuts</h2>
        <ul className="mt-2 space-y-1">
          <li>
            <Kbd>←</Kbd> <Kbd>→</Kbd> turn the ring · step through office destinations
          </li>
          <li>
            <Kbd>1</Kbd>–<Kbd>8</Kbd> jump to a week in the office · <Kbd>Esc</Kbd> zoom out, then back to the ring
          </li>
          <li>
            Lesson: <Kbd>1</Kbd>–<Kbd>4</Kbd> select · hold <Kbd>Enter</Kbd> lock in · <Kbd>U</Kbd> undo · hold <Kbd>R</Kbd> reveal · <Kbd>E</Kbd> explore · <Kbd>T</Kbd> timer ·{' '}
            <Kbd>→</Kbd>/<Kbd>N</Kbd> next · <Kbd>←</Kbd>/<Kbd>B</Kbd> back · hold <Kbd>Enter</Kbd> on the Wrap to complete (the growth counts at once)
          </li>
          <li>
            <Kbd>F</Kbd> full screen · <Kbd>H</Kbd> hide or show presentation controls
          </li>
          <li>
            <Kbd>Ctrl/⌘</Kbd>+<Kbd>Shift</Kbd>+<Kbd>F</Kbd> back to Facilitator Mode (asks first)
          </li>
        </ul>
        <div className="mt-4 flex items-center justify-between">
          <span className="text-xs text-ink-faint">Content {CONTENT_VERSION}</span>
          <SignOut />
        </div>
      </section>
    </div>
  );
}

/** History for the session team, or (between sessions) the team selected on the ring. */
function TeamHistory() {
  const state = useStore((s) => s.state)!;
  const selectedTeamId = useStore((s) => s.selectedTeamId);
  const id = state.session?.teamId ?? selectedTeamId;
  const team = state.teams.find((t) => t.id === id) ?? state.teams[0];
  return <HistoryPanel key={team.id} team={team} canChange={!!state.session} />;
}

function StageNav({ sessionRunning }: { sessionRunning: boolean }) {
  const screen = useStore((s) => s.screen);
  const setScreen = useStore((s) => s.setScreen);
  const styleFrame = useStore((s) => s.styleFrame);
  const setStyleFrame = useStore((s) => s.setStyleFrame);
  const state = useStore((s) => s.state)!;
  const selectedTeamId = useStore((s) => s.selectedTeamId);
  const team = state.teams.find((t) => t.id === selectedTeamId) ?? state.teams[0];
  const tab = (active: boolean) =>
    `focus-ring whitespace-nowrap rounded-xl px-1 py-2 text-[13px] font-semibold ${active ? 'bg-white/15 text-ink' : 'text-ink-soft hover:bg-white/8 hover:text-ink'}`;
  return (
    <section className="rounded-2xl border border-white/10 bg-night-2 p-5" data-testid="stage-nav">
      <h2 className="text-lg font-bold text-ink">On stage</h2>
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        <button type="button" className={tab(screen === 'home')} onClick={() => setScreen('home')} data-testid="nav-home">
          Team ring
        </button>
        <button type="button" className={tab(screen === 'academy' || screen === 'school' || screen === 'course' || screen === 'module' || screen === 'library')} onClick={() => setScreen('academy')} title="Schools and courses" data-testid="nav-academy">
          Academy
        </button>
        <button type="button" className={tab(screen === 'office')} onClick={() => setScreen('office')} data-testid="nav-office">
          Office
        </button>
        <button
          type="button"
          className={`${tab(screen === 'styleframe')} disabled:cursor-not-allowed disabled:opacity-40`}
          onClick={() => setScreen('styleframe')}
          disabled={sessionRunning}
          title={sessionRunning ? 'Available between sessions' : 'Gate B style frame'}
          data-testid="nav-styleframe"
        >
          Style frame
        </button>
        <button
          type="button"
          className={`${tab(screen === 'lesson')} disabled:cursor-not-allowed disabled:opacity-40`}
          onClick={() => setScreen('lesson')}
          disabled={!sessionRunning}
          title={sessionRunning ? 'The lesson in progress' : 'Lessons run during a session'}
          data-testid="nav-lesson"
        >
          Lesson
        </button>
      </div>
      {screen === 'office' && <p className="mt-3 text-sm text-ink-soft">Showing {team.teamName}'s office. Click a destination or press 1–8.</p>}
      {(screen === 'academy' || screen === 'school' || screen === 'course') && (
        <p className="mt-3 text-sm text-ink-soft" data-testid="academy-hint">
          The Academy for {team.teamName}: click a school or course, or press its number; Esc goes back. Soft Skills opens the office. On a module course's page, 1–9 play a module in the session and L opens the reference library.
        </p>
      )}
      {screen === 'styleframe' && (
        <div className="mt-3 flex items-center justify-between text-sm text-ink-soft">
          <span>Frame {styleFrame + 1} of 3</span>
          <span className="flex gap-1">
            {[0, 1, 2].map((i) => (
              <button key={i} type="button" className={tab(styleFrame === i)} onClick={() => setStyleFrame(i)} data-testid={`styleframe-${i + 1}`}>
                {i + 1}
              </button>
            ))}
          </span>
        </div>
      )}
    </section>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded-md border border-white/20 bg-white/5 px-1.5 py-0.5 text-xs text-ink">{children}</kbd>;
}

function StartSession({ teams }: { teams: TeamCard[] }) {
  const selectedTeamId = useStore((s) => s.selectedTeamId);
  const refreshState = useStore((s) => s.refreshState);
  const [teamId, setTeamId] = useState(selectedTeamId);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setTeamId(selectedTeamId), [selectedTeamId]);

  const start = async () => {
    setError(null);
    try {
      await enqueue('POST', '/api/session/start', { id: crypto.randomUUID(), teamId });
      await refreshState();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The session could not be started.');
      await refreshState();
    }
  };

  return (
    <div className="mt-3">
      <p className="text-sm text-ink-soft">
        Choose the team in the room. While the session runs, only that team's progress can be opened or changed.
      </p>
      <div className="mt-3 grid grid-cols-1 gap-2" role="radiogroup" aria-label="Team for this session">
        {teams.map((t) => (
          <label
            key={t.id}
            className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 ${
              teamId === t.id ? 'border-white/40 bg-white/10' : 'border-white/10 hover:bg-white/5'
            }`}
          >
            <input type="radio" name="session-team" className="sr-only" checked={teamId === t.id} onChange={() => setTeamId(t.id)} />
            <span className="h-3 w-3 rounded-full" style={{ background: paletteHex(t.paletteKey) }} />
            <span className="font-semibold text-ink">{t.teamName}</span>
            <span className="text-ink-soft">· {t.characterName}</span>
          </label>
        ))}
      </div>
      {error && (
        <p className="mt-3 text-sm text-[#ffb4aa]" role="alert">
          {error}
        </p>
      )}
      <HoldButton
        label="Start session"
        onConfirm={start}
        testId="start-session"
        className="mt-4 w-full rounded-xl bg-[#ffd27a] px-4 py-3 font-semibold text-[#1a1404]"
      >
        Hold to start session
      </HoldButton>
    </div>
  );
}

/** The way into Admin, and the offer to download the day's data after a session ends. */
function AdminCard() {
  const show = useAdmin((s) => s.show);
  const session = useStore((s) => s.state?.session ?? null);
  const { offer } = useExportPrompt();
  return (
    <section className="rounded-2xl border border-white/10 bg-night-2 p-5 text-sm text-ink-soft" data-testid="admin-card">
      <h2 className="text-lg font-bold text-ink">Admin</h2>
      {offer && !session && (
        <div className="mt-3 rounded-xl border border-[#ffd27a]/40 bg-[#ffd27a]/10 p-3 text-ink" data-testid="export-offer">
          Session ended. Download a copy of today's data and keep it somewhere other than GitHub and Neon.
          <button type="button" className="focus-ring mt-2 block rounded-lg bg-[#ffd27a] px-3 py-1.5 font-semibold text-[#1a1404]" onClick={() => show('data')} data-testid="export-offer-open">
            Download today's data ▸
          </button>
        </div>
      )}
      <p className="mt-2">Teams, history and corrections to past lessons, data and backups, finishing a group, sign-in.</p>
      <button type="button" className="focus-ring mt-3 rounded-xl border border-white/15 bg-white/10 px-4 py-2 font-semibold text-ink hover:bg-white/15" onClick={() => show()} data-testid="open-admin">
        Open Admin ▸
      </button>
    </section>
  );
}

function RunningSession({ team, startedAt }: { team: TeamCard; startedAt: string }) {
  const corrections = useStore((s) => s.state?.session?.purpose === 'corrections');
  const refreshState = useStore((s) => s.refreshState);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const end = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('POST', '/api/session/end', {});
      useExportPrompt.getState().setOffer(true);
      await refreshState();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The session could not be ended. Check the connection.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3" data-testid="running-session">
      <div className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/5 px-4 py-3">
        <span className="h-3.5 w-3.5 rounded-full" style={{ background: paletteHex(team.paletteKey) }} />
        <div>
          <div className="font-semibold text-ink">{team.teamName}</div>
          <div className="text-sm text-ink-faint">Started {new Date(startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</div>
        </div>
      </div>
      <p className="mt-3 text-sm text-ink-soft" data-testid="session-purpose">
        {corrections ? 'Open for corrections only (Admin → History & corrections). No lesson runs in it. ' : ''}Other teams' progress stays closed until this session ends.
      </p>
      <HoldButton
        label="End session"
        onConfirm={() => void end()}
        disabled={busy}
        testId="end-session"
        className="mt-4 w-full rounded-xl border border-white/15 bg-white/10 px-4 py-3 font-semibold text-ink hover:bg-white/15"
      >
        {corrections ? 'Hold to finish corrections' : 'Hold to end session'}
      </HoldButton>
      <p className="mt-2 text-xs text-ink-faint">Everything saved so far stays saved.</p>
      {error && (
        <p className="mt-3 text-sm text-[#ffb4aa]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function IdentityEditor({ disabled }: { disabled: boolean }) {
  const state = useStore((s) => s.state)!;
  const setState = useStore((s) => s.setState);
  const selectedTeamId = useStore((s) => s.selectedTeamId);
  const team = state.teams.find((t) => t.id === selectedTeamId) ?? state.teams[0];
  const [draft, setDraft] = useState(() => toDraft(team));
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setDraft(toDraft(team));
    setMessage(null);
    // Reset the form only when the facilitator moves to another team.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team.id]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(team));
  const valid = draft.teamName.trim() && draft.characterName.trim() && draft.subject.trim() && draft.object.trim() && draft.possessive.trim();

  const save = async () => {
    setMessage(null);
    try {
      const next = await enqueue<AppState>('PUT', `/api/teams/${team.id}/identity`, {
        teamName: draft.teamName.trim(),
        characterName: draft.characterName.trim(),
        pronouns: { subject: draft.subject.trim(), object: draft.object.trim(), possessive: draft.possessive.trim() },
        paletteKey: draft.paletteKey,
        characterId: draft.characterId,
        departmentId: draft.departmentId ?? undefined,
      });
      setState(next);
      setMessage('Saved.');
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : 'Not saved.');
    }
  };

  const input = 'focus-ring mt-1 w-full rounded-lg border border-white/15 bg-night px-3 py-2 text-ink disabled:opacity-50';

  return (
    <section className="rounded-2xl border border-white/10 bg-night-2 p-5" data-testid="identity-editor">
      <h2 className="text-lg font-bold text-ink">Team details</h2>
      <p className="mt-1 text-sm text-ink-soft">
        {disabled ? 'Team details can be changed between sessions.' : `Editing the team on the front of the ring (${team.teamName}).`}
      </p>
      <fieldset disabled={disabled} className="mt-3 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm text-ink-soft">
            Team name
            <input className={input} maxLength={40} value={draft.teamName} onChange={(e) => setDraft({ ...draft, teamName: e.target.value })} data-testid="edit-team-name" />
          </label>
          <label className="text-sm text-ink-soft">
            Character name
            <input className={input} maxLength={30} value={draft.characterName} onChange={(e) => setDraft({ ...draft, characterName: e.target.value })} data-testid="edit-character-name" />
          </label>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(['subject', 'object', 'possessive'] as const).map((k) => (
            <label key={k} className="text-sm capitalize text-ink-soft">
              {k}
              <input className={input} maxLength={12} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
            </label>
          ))}
        </div>
        <label className="block text-sm text-ink-soft">
          Home department
          <select
            className={input}
            value={draft.departmentId ?? ''}
            onChange={(e) => setDraft({ ...draft, departmentId: e.target.value || null })}
            data-testid="edit-department"
          >
            {!draft.departmentId && <option value="">None</option>}
            {state.academy.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <div>
          <div className="text-sm text-ink-soft">Look</div>
          <LookPicker
            value={draft.characterId}
            onChange={(characterId) => setDraft({ ...draft, characterId })}
            takenBy={new Map(state.teams.filter((t) => t.id !== team.id).map((t) => [t.characterId, t.teamName]))}
            testId="edit-look"
          />
        </div>
        <div>
          <div className="text-sm text-ink-soft">Accent color</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {PALETTE.map((p) => (
              <button
                key={p.key}
                type="button"
                title={p.label}
                aria-label={p.label}
                aria-pressed={draft.paletteKey === p.key}
                onClick={() => setDraft({ ...draft, paletteKey: p.key })}
                className="focus-ring h-8 w-8 rounded-full border-2"
                style={{ background: p.hex, borderColor: draft.paletteKey === p.key ? '#fff' : 'transparent' }}
              />
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between pt-1">
          <span className="text-sm text-ink-faint" role="status">
            {message}
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setDraft(toDraft(team))} disabled={!dirty}>
              Reset
            </Button>
            <Button variant="primary" onClick={save} disabled={!dirty || !valid} data-testid="save-identity">
              Save
            </Button>
          </div>
        </div>
      </fieldset>
    </section>
  );
}

function toDraft(t: TeamCard) {
  return {
    teamName: t.teamName,
    characterName: t.characterName,
    subject: t.pronouns.subject,
    object: t.pronouns.object,
    possessive: t.pronouns.possessive,
    paletteKey: t.paletteKey,
    characterId: t.characterId,
    departmentId: t.departmentId,
  };
}

function SignOut() {
  const refreshAuth = useStore((s) => s.refreshAuth);
  return (
    <Button
      variant="ghost"
      onClick={async () => {
        await api('POST', '/api/auth/logout', {}).catch(() => undefined);
        await refreshAuth();
      }}
    >
      Sign out
    </Button>
  );
}
