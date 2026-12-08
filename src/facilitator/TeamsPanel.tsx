// Adding, removing and bringing back teams (Facilitator Mode, between sessions only). Up to ten
// teams, each with its own look. A removed team goes under "Removed teams" (off the ring, history kept)
// and can be brought back for 14 days (REMOVED_KEEP_DAYS); after that a team with history stays listed
// without Bring back, and one with no history is deleted by the server.
import { useState } from 'react';
import { api, ApiError } from '../api/client';
import { Button } from '../components/Dialog';
import { HoldButton } from '../components/HoldButton';
import { SoftCharacter } from '../components/SoftCharacter';
import { CONTENT, PALETTE, paletteHex } from '../lib/content';
import { useStore } from '../store';
import { REMOVED_KEEP_DAYS } from '../../shared/constants';

const day = (iso: string) => new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
import { MAX_ACTIVE_TEAMS } from '../../shared/constants';
import type { AppState, TeamIdentity } from '../../shared/types';

const LOOKS = CONTENT.cast.characters;

/** The palette colour that matches a look's accent, if no other team uses it; else the first free one. */
function accentFor(lookId: string, used: string[]): string {
  const hex = LOOKS.find((c) => c.id === lookId)?.accent.toLowerCase();
  const own = PALETTE.find((p) => p.hex.toLowerCase() === hex)?.key;
  if (own && !used.includes(own)) return own;
  return PALETTE.find((p) => !used.includes(p.key))?.key ?? PALETTE[0].key;
}

/** A small head-and-shoulders crop of a drawn look. */
export function LookHead({ id, accent, size = 56 }: { id: string; accent: string; size?: number }) {
  const w = size * 2;
  return (
    <span className="relative block overflow-hidden rounded-full bg-white/5" style={{ width: size, height: size }}>
      <span className="absolute" style={{ left: -size / 2, top: -size * 0.16, width: w, height: (w * 560) / 300 }}>
        <SoftCharacter characterId={id} accent={accent} still className="h-full w-full" />
      </span>
    </span>
  );
}

/** Pick one of the ten looks; looks other active teams have are shown but can't be chosen. */
export function LookPicker({ value, onChange, takenBy, testId }: { value: string; onChange: (id: string) => void; takenBy: Map<string, string>; testId?: string }) {
  return (
    <div className="mt-2 grid grid-cols-5 gap-2" role="radiogroup" aria-label="Character look" data-testid={testId}>
      {LOOKS.map((c) => {
        const owner = takenBy.get(c.id);
        const selected = value === c.id;
        return (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={owner ? `${c.defaultName} look, taken` : `${c.defaultName} look`}
            title={owner ? `${c.defaultName}: used by ${owner}` : c.defaultName}
            disabled={!!owner}
            onClick={() => onChange(c.id)}
            data-look={c.id}
            className={`focus-ring flex flex-col items-center gap-1 rounded-xl border p-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-35 ${
              selected ? 'border-white/60 bg-white/10 text-ink' : 'border-white/10 text-ink-soft hover:bg-white/5'
            }`}
          >
            <LookHead id={c.id} accent={c.accent} size={44} />
            {c.defaultName}
          </button>
        );
      })}
    </div>
  );
}

export function TeamsPanel({ disabled }: { disabled: boolean }) {
  const state = useStore((s) => s.state)!;
  const setState = useStore((s) => s.setState);
  const selectTeam = useStore((s) => s.selectTeam);
  const selectedTeamId = useStore((s) => s.selectedTeamId);
  const teams = state.teams;
  const front = teams.find((t) => t.id === selectedTeamId) ?? teams[0];
  const full = teams.length >= MAX_ACTIVE_TEAMS;
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : 'Not saved. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    run(async () => {
      const name = front.teamName;
      const r = await api<{ state: AppState }>('POST', `/api/teams/${front.id}/remove`, {});
      setState(r.state);
      setMessage(`${name} was removed. It can be brought back from Removed teams for ${REMOVED_KEEP_DAYS} days.`);
    });

  const restart = () =>
    run(async () => {
      const name = front.teamName;
      const r = await api<{ teamId: number; state: AppState }>('POST', `/api/teams/${front.id}/restart`, {});
      setState(r.state);
      selectTeam(r.teamId);
      setMessage(`${name} starts over from zero. Its earlier run is kept under Removed teams.`);
    });

  const restore = (t: TeamIdentity) =>
    run(async () => {
      const r = await api<{ lookChanged: boolean; state: AppState }>('POST', `/api/teams/${t.id}/restore`, {});
      setState(r.state);
      selectTeam(t.id);
      setMessage(r.lookChanged ? `${t.teamName} is back with a new look (its old one is taken). Change it in Team details.` : `${t.teamName} is back.`);
    });

  return (
    <section className="rounded-2xl border border-white/10 bg-night-2 p-5" data-testid="teams-panel">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-bold text-ink">Teams</h2>
        <span className="text-sm text-ink-faint" data-testid="team-count">
          {teams.length} of {MAX_ACTIVE_TEAMS}
        </span>
      </div>
      <p className="mt-1 text-sm text-ink-soft">{disabled ? 'Teams can be added or removed between sessions.' : 'Click a team to bring it to the front of the ring.'}</p>
      <ul className="mt-3 space-y-1.5">
        {teams.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => selectTeam(t.id)}
              data-testid={`team-row-${t.id}`}
              className={`focus-ring flex w-full items-center gap-3 rounded-xl border px-2 py-1.5 text-left disabled:cursor-default ${
                t.id === front.id ? 'border-white/40 bg-white/10' : 'border-white/10 hover:bg-white/5'
              }`}
            >
              <LookHead id={t.characterId} accent={paletteHex(t.paletteKey)} size={36} />
              <span className="font-semibold text-ink">{t.teamName}</span>
              <span className="text-ink-soft">· {t.characterName}</span>
              <span className="ml-auto h-3 w-3 rounded-full" style={{ background: paletteHex(t.paletteKey) }} />
            </button>
          </li>
        ))}
      </ul>

      {!disabled && (
        <>
          <HoldButton
            label={`Remove ${front.teamName}`}
            onConfirm={() => void remove()}
            disabled={busy || teams.length <= 1}
            testId="remove-team"
            className="mt-3 w-full rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-semibold text-ink hover:bg-white/10 disabled:opacity-40"
          >
            Hold to remove {front.teamName}
          </HoldButton>
          <p className="mt-1.5 text-xs text-ink-faint">
            {teams.length <= 1 ? 'The app needs at least one team.' : `It goes under Removed teams and can be brought back for ${REMOVED_KEEP_DAYS} days. After that a team with history stays listed (its results are kept); one with none is deleted.`}
          </p>
          {front.progress && (front.progress.lessonsCompleted > 0 || front.progress.awaitingApproval.length > 0 || front.progress.unlockedWeeks.length > 0 || front.progress.xp > 0) && (
            <>
              <HoldButton
                label={`Start ${front.teamName} over`}
                onConfirm={() => void restart()}
                disabled={busy}
                testId="restart-team"
                className="mt-3 w-full rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-semibold text-ink hover:bg-white/10 disabled:opacity-40"
              >
                Hold to start {front.teamName} over
              </HoldButton>
              <p className="mt-1.5 text-xs text-ink-faint">Same name and look, progress back to zero. The earlier run moves to Removed teams, so it can be brought back.</p>
            </>
          )}
          <AddTeam disabled={busy || full} full={full} onDone={(msg) => setMessage(msg)} />
        </>
      )}

      {message && (
        <p className="mt-3 text-sm text-ink" role="status" data-testid="teams-message">
          {message}
        </p>
      )}

      {state.archivedTeams.length > 0 && (
        <div className="mt-4 border-t border-white/10 pt-3" data-testid="archived-teams">
          <h3 className="text-sm font-bold text-ink">Removed teams</h3>
          <p className="mt-0.5 text-xs text-ink-faint">History kept. Bring a team back within {REMOVED_KEEP_DAYS} days to put it on the ring again.</p>
          <ul className="mt-2 space-y-1.5">
            {state.archivedTeams.map((t) => (
              <li key={t.id} className="flex items-center gap-2.5 rounded-xl border border-white/10 px-2 py-1.5">
                <LookHead id={t.characterId} accent={paletteHex(t.paletteKey)} size={32} />
                <span className="min-w-0 truncate text-ink">
                  {t.teamName} <span className="text-ink-soft">· {t.characterName}</span>
                  {t.archivedAt && (
                    <span className="block text-xs text-ink-faint" data-testid={`removed-when-${t.id}`}>
                      removed {day(t.archivedAt)}
                      {t.restorableUntil ? ` · can come back until ${day(t.restorableUntil)}` : t.hasHistory === false ? '' : ' · results kept (Admin → Data)'}
                    </span>
                  )}
                </span>
                {t.restorableUntil !== null && (
                  <button
                    type="button"
                    onClick={() => void restore(t)}
                    disabled={disabled || busy || full}
                    data-testid={`restore-team-${t.id}`}
                    className="focus-ring ml-auto shrink-0 whitespace-nowrap rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-sm font-semibold text-ink hover:bg-white/15 disabled:opacity-40"
                  >
                    Bring back
                  </button>
                )}
              </li>
            ))}
          </ul>
          {full && !disabled && <p className="mt-1.5 text-xs text-ink-faint">Ten teams are on the ring: remove one first.</p>}
        </div>
      )}
    </section>
  );
}

function AddTeam({ disabled, full, onDone }: { disabled: boolean; full: boolean; onDone: (message: string) => void }) {
  const state = useStore((s) => s.state)!;
  const setState = useStore((s) => s.setState);
  const selectTeam = useStore((s) => s.selectTeam);
  const takenBy = new Map(state.teams.map((t) => [t.characterId, t.teamName]));
  const firstFree = LOOKS.find((c) => !takenBy.has(c.id))?.id ?? LOOKS[0].id;
  const [open, setOpen] = useState(false);
  const [look, setLook] = useState(firstFree);
  const [teamName, setTeamName] = useState('');
  const [characterName, setCharacterName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const lookName = LOOKS.find((c) => c.id === look)?.defaultName ?? '';

  const begin = () => {
    setLook(firstFree);
    setTeamName('');
    setCharacterName('');
    setError(null);
    setOpen(true);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const used = state.teams.map((t) => t.paletteKey);
      const r = await api<{ teamId: number; state: AppState }>('POST', '/api/teams', {
        teamName: teamName.trim(),
        characterName: (characterName.trim() || lookName).slice(0, 30),
        pronouns: { subject: 'they', object: 'them', possessive: 'their' },
        paletteKey: accentFor(look, used),
        characterId: look,
      });
      setState(r.state);
      selectTeam(r.teamId);
      setOpen(false);
      onDone(`${teamName.trim()} was added. Pronouns start as they/them: change them in Team details if needed.`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Not saved. Check the connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const input = 'focus-ring mt-1 w-full rounded-lg border border-white/15 bg-night px-3 py-2 text-ink';

  if (!open) {
    return (
      <div className="mt-3">
        <Button onClick={begin} disabled={disabled} data-testid="add-team">
          Add a team
        </Button>
        {full && <span className="ml-3 text-xs text-ink-faint">Up to ten teams.</span>}
      </div>
    );
  }
  return (
    <div className="mt-4 rounded-xl border border-white/15 bg-white/5 p-4" data-testid="add-team-form">
      <h3 className="font-bold text-ink">New team</h3>
      <div className="mt-2 grid grid-cols-2 gap-3">
        <label className="text-sm text-ink-soft">
          Team name
          <input className={input} maxLength={40} value={teamName} onChange={(e) => setTeamName(e.target.value)} data-testid="new-team-name" />
        </label>
        <label className="text-sm text-ink-soft">
          Character name
          <input className={input} maxLength={30} value={characterName} placeholder={lookName} onChange={(e) => setCharacterName(e.target.value)} data-testid="new-character-name" />
        </label>
      </div>
      <div className="mt-3 text-sm text-ink-soft">Look</div>
      <LookPicker value={look} onChange={setLook} takenBy={takenBy} testId="new-team-look" />
      {error && (
        <p className="mt-3 text-sm text-[#ffb4aa]" role="alert">
          {error}
        </p>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button variant="primary" onClick={() => void save()} disabled={saving || !teamName.trim() || takenBy.has(look)} data-testid="save-new-team">
          Add team
        </Button>
      </div>
    </div>
  );
}
