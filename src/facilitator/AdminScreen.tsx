// Facilitator Mode → Admin: everything that is not running today's session, in one place, with tabs.
// Teams (identities, looks, add/remove/bring back, start over), History and corrections (any team's
// record; corrections to past lessons in a session opened for corrections), Data and finishing a group
// (with each team's results on screen and its own report and table),
// and Sign-in. Presenters never see it (the server refuses the admin routes anyway). It covers the stage
// in this window only: an open audience window keeps showing the stage.
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { api, ApiError } from '../api/client';
import { enqueue } from '../api/queue';
import { HoldButton } from '../components/HoldButton';
import { paletteHex } from '../lib/content';
import { useIsFacilitator, useStore } from '../store';
import { DataPanel, useExportPrompt } from './DataPanel';
import { HistoryPanel } from './HistoryPanel';
import { IdentityEditor } from './FacilitatorPanel';
import { SignInPanel } from './SignInPanel';
import { TeamResults } from './TeamResults';
import { TeamsPanel } from './TeamsPanel';
import { OrganizationPanel } from './OrganizationPanel';
import { SeatsPanel } from './SeatsPanel';

export type AdminTab = 'teams' | 'history' | 'data' | 'organization' | 'seats' | 'signin';
const TABS: { id: AdminTab; label: string }[] = [
  { id: 'teams', label: 'Teams' },
  { id: 'history', label: 'History & corrections' },
  { id: 'data', label: 'Data & finishing a group' },
  { id: 'organization', label: 'Organization & Academy' },
  { id: 'seats', label: 'Learner seats' },
  { id: 'signin', label: 'Sign-in' },
];

export const useAdmin = create<{ open: boolean; tab: AdminTab; show: (tab?: AdminTab) => void; close: () => void }>((set) => ({
  open: false,
  tab: 'teams',
  show: (tab) => set((s) => ({ open: true, tab: tab ?? s.tab })),
  close: () => set({ open: false }),
}));

export function AdminScreen() {
  const { open, tab, show, close } = useAdmin();
  const isFacilitator = useIsFacilitator();
  const session = useStore((s) => s.state?.session ?? null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // Esc closes Admin, unless a dialog inside it is open (that dialog handles its own Esc).
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  if (!open || !isFacilitator) return null;
  return (
    <section className="absolute inset-0 z-30 flex flex-col bg-night" aria-label="Admin" data-testid="admin-screen">
      <div className="flex items-center gap-2 border-b border-white/10 px-5 py-3">
        <h1 className="mr-4 text-xl font-bold text-ink">Admin</h1>
        <div role="tablist" aria-label="Admin sections" className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`focus-ring rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === t.id ? 'bg-white/15 text-ink' : 'text-ink-soft hover:bg-white/10 hover:text-ink'}`}
              onClick={() => show(t.id)}
              data-testid={`admin-tab-${t.id}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <span className="ml-auto text-sm text-ink-faint">{session ? 'A session is running: changes that cover every team wait until it ends.' : ''}</span>
        <button type="button" className="focus-ring ml-3 rounded-lg px-3 py-1.5 text-sm font-semibold text-ink-soft hover:bg-white/10 hover:text-ink" onClick={close} data-testid="admin-close">
          Close ✕
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-5" role="tabpanel" data-testid={`admin-panel-${tab}`}>
        {tab === 'teams' && (
          <div className="grid max-w-[1200px] grid-cols-1 gap-5 xl:grid-cols-2">
            <TeamsPanel disabled={!!session} />
            <IdentityEditor disabled={!!session} />
          </div>
        )}
        {tab === 'history' && <HistoryTab />}
        {tab === 'data' && (
          <div className="grid max-w-[1500px] grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,640px)_minmax(0,1fr)]">
            <DataPanel />
            <TeamResults />
          </div>
        )}
        {tab === 'organization' && <OrganizationPanel disabled={!!session} />}
        {tab === 'seats' && <SeatsPanel disabled={!!session} />}
        {tab === 'signin' && (
          <div className="max-w-[720px]">
            <SignInPanel />
          </div>
        )}
      </div>
    </section>
  );
}

/** Any team's record. Changes need that team's session: a training session, or one opened here for
 *  corrections only (no lessons run in it, and it is not counted as a training session). */
function HistoryTab() {
  const state = useStore((s) => s.state)!;
  const refreshState = useStore((s) => s.refreshState);
  const selectedTeamId = useStore((s) => s.selectedTeamId);
  const session = state.session;
  const [teamId, setTeamId] = useState(session?.teamId ?? selectedTeamId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (session) setTeamId(session.teamId);
  }, [session]);
  const team = state.teams.find((t) => t.id === teamId) ?? state.teams[0];
  const open = session?.teamId === team.id;

  const openForCorrections = async () => {
    setError(null);
    try {
      await enqueue('POST', '/api/session/start', { id: crypto.randomUUID(), teamId: team.id, purpose: 'corrections' });
      await refreshState();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not open the record for corrections.');
      await refreshState();
    }
  };
  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('POST', '/api/session/end', {});
      useExportPrompt.getState().setOffer(true);
      await refreshState();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not finish. Check the connection.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-[900px] space-y-4">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Team" data-testid="history-team-picker">
        {state.teams.map((t) => {
          const locked = !!session && session.teamId !== t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={t.id === team.id}
              disabled={locked}
              title={locked ? 'Closed while another team is in session' : undefined}
              className={`focus-ring flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${
                t.id === team.id ? 'border-white/40 bg-white/10 text-ink' : 'border-white/10 text-ink-soft hover:bg-white/5'
              } disabled:cursor-not-allowed disabled:opacity-40`}
              onClick={() => setTeamId(t.id)}
              data-testid="history-team"
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: paletteHex(t.paletteKey) }} />
              {t.teamName}
            </button>
          );
        })}
      </div>

      <div className="rounded-2xl border border-white/10 bg-night-2 p-4 text-sm text-ink-soft" data-testid="corrections-access">
        {!session && (
          <>
            <p>
              The record can be read any time. To change it (void a decision, correct a lesson or the team's record), open {team.teamName}'s record for
              corrections. Only this team can be changed until you finish, no lesson runs, and it does not count as a training session.
            </p>
            <HoldButton
              label={`Open ${team.teamName} for corrections`}
              onConfirm={() => void openForCorrections()}
              testId="open-corrections"
              className="mt-3 rounded-xl bg-[#ffd27a] px-4 py-2.5 font-semibold text-[#1a1404]"
            >
              Hold to open {team.teamName} for corrections
            </HoldButton>
          </>
        )}
        {session && open && session.purpose === 'corrections' && (
          <>
            <p className="text-ink" data-testid="corrections-open">
              <b>{team.teamName}'s record is open for corrections.</b> Use <i>Void…</i> on a decision, <i>Correct this lesson…</i> on a completed lesson, or{' '}
              <i>Add a correction…</i> below. Every change needs a reason and is kept in the history.
            </p>
            <HoldButton
              label="Finish corrections"
              onConfirm={() => void finish()}
              disabled={busy}
              testId="finish-corrections"
              className="mt-3 rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 font-semibold text-ink hover:bg-white/15"
            >
              Hold to finish corrections
            </HoldButton>
          </>
        )}
        {session && open && session.purpose === 'training' && <p>{team.teamName} is in today's session, so the record can be changed here now.</p>}
        {session && !open && <p>Another team is in session. End that session to open this team's record.</p>}
        {error && (
          <p className="mt-2 text-[#ffb4aa]" role="alert">
            {error}
          </p>
        )}
      </div>

      <HistoryPanel key={team.id} team={team} canChange={open} alwaysOpen cleanup={session ? undefined : { onDownload: () => useAdmin.getState().show('data') }} />
    </div>
  );
}
