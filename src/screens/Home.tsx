// Home stage: the rotating team ring plus the selected team's details. No rankings and no
// comparisons; other teams' progress is never shown while a session is running.
import { useCallback } from 'react';
import { Carousel, type CarouselHandle } from '../carousel/Carousel';
import { AbilityGlyph } from '../components/AbilityGlyph';
import { paletteHex, WEEKS } from '../lib/content';
import { useStore } from '../store';
import { flagLines } from '../office/model';
import type { TeamCard } from '../../shared/types';

let carouselHandle: CarouselHandle | null = null;
/** Lets the operator pill and keyboard shortcuts turn the ring. */
export function rotateCarousel(dir: 1 | -1) {
  carouselHandle?.step(dir);
}

export function Home() {
  const state = useStore((s) => s.state)!;
  const selectedTeamId = useStore((s) => s.selectedTeamId);
  const selectTeam = useStore((s) => s.selectTeam);
  const setScreen = useStore((s) => s.setScreen);
  const session = state.session;
  const selected = state.teams.find((t) => t.id === selectedTeamId) ?? state.teams[0];
  const register = useCallback((h: CarouselHandle) => {
    carouselHandle = h;
  }, []);

  const sessionTeam = session ? state.teams.find((t) => t.id === session.teamId) : null;

  return (
    <div className="absolute inset-0">
      <header className="absolute left-16 top-12 flex items-center gap-5">
        <LogoMark />
        <div>
          <h1 className="text-[44px] font-extrabold leading-none tracking-tight text-ink">Soft Skills Academy</h1>
          <div className="mt-2 text-[22px] text-ink-soft">Demo · Eight weeks of practice</div>
        </div>
      </header>

      {sessionTeam && (
        <div
          className="glass absolute right-16 top-14 flex items-center gap-3 rounded-full px-6 py-3 text-[22px]"
          data-testid="session-chip"
        >
          <span className="h-3 w-3 rounded-full" style={{ background: paletteHex(sessionTeam.paletteKey) }} />
          <span className="text-ink-soft">Today's session</span>
          <span className="font-semibold text-ink">{sessionTeam.teamName}</span>
        </div>
      )}

      <Carousel
        teams={state.teams}
        selectedTeamId={selectedTeamId}
        onSelect={selectTeam}
        onOpen={(id) => {
          if (!session || session.teamId === id) setScreen('office');
        }}
        register={register}
        locked={!!session}
        cx={730}
        radius={520}
      />

      <TeamDetails team={selected} sessionRunning={!!session} />
    </div>
  );
}

export function TeamDetails({ team, sessionRunning }: { team: TeamCard; sessionRunning: boolean }) {
  const accent = paletteHex(team.paletteKey);
  const p = team.progress;
  return (
    <aside
      className="glass absolute right-16 top-[180px] w-[480px] rounded-[32px] p-9"
      data-testid="team-details"
      data-team-id={team.id}
      aria-live="polite"
    >
      <div className="text-[22px] font-semibold uppercase tracking-[0.14em]" style={{ color: accent }}>
        {team.teamName}
      </div>
      <div className="mt-1 text-[56px] font-extrabold leading-tight text-ink">{team.characterName}</div>
      <div className="text-[22px] text-ink-faint">
        {team.pronouns.subject}/{team.pronouns.object}
      </div>

      {!p ? (
        <div className="mt-8 rounded-2xl bg-white/5 p-6 text-[24px] text-ink-soft">
          {sessionRunning ? "Not in today's session." : 'Progress is not available.'}
        </div>
      ) : (
        <>
          <div className="mt-7 flex items-baseline justify-between">
            <div className="text-[30px] font-bold text-ink">Level {p.level}</div>
            <div className="text-[22px] text-ink-soft">{p.stageName}</div>
          </div>
          <XpBar xp={p.xp} floor={p.levelFloor} next={p.nextLevelAt} accent={accent} />
          <div className="mt-6 text-[22px] text-ink-soft">
            Lessons completed <span className="font-semibold text-ink">{p.lessonsCompleted} of 8</span>
          </div>
          {p.awaitingApproval.length > 0 && (
            <div className="mt-2 text-[20px] text-[#ffd27a]" data-testid="awaiting-approval-note">
              Week {p.awaitingApproval.join(', ')} growth is added when this team's next session starts
            </div>
          )}

          {flagLines(p).length > 0 && (
            <ul className="mt-2 space-y-1 text-[20px] font-semibold text-[#ffd27a]" data-testid="team-flags">
              {flagLines(p).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}

          <div className="mt-6 text-[18px] font-semibold uppercase tracking-[0.12em] text-ink-faint">Abilities</div>
          <div className="mt-3 grid grid-cols-4 gap-3" data-testid="ability-slots">
            {WEEKS.map((w) => {
              const earned = p.abilities.includes(w.ability);
              return (
                <div
                  key={w.week}
                  className="flex h-[92px] flex-col items-center justify-center rounded-2xl border text-center"
                  style={{
                    borderColor: earned ? accent : 'rgba(255,255,255,0.10)',
                    background: earned ? `${accent}26` : 'rgba(255,255,255,0.03)',
                  }}
                  title={earned ? `${w.ability}: ${w.abilityMeaning}` : `Week ${w.week}: ${w.ability} (not yet earned)`}
                >
                  <AbilityGlyph week={w.week} color={earned ? accent : 'rgba(255,255,255,0.22)'} />
                  <div className={`mt-1 text-[14px] font-semibold leading-tight ${earned ? 'text-ink' : 'text-ink-faint'}`}>
                    {earned ? w.ability : `Week ${w.week}`}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </aside>
  );
}

function XpBar({ xp, floor, next, accent }: { xp: number; floor: number; next: number | null; accent: string }) {
  const pct = next === null ? 100 : Math.max(0, Math.min(100, ((xp - floor) / (next - floor)) * 100));
  return (
    <div className="mt-3" data-testid="xp-bar">
      <div className="h-4 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${pct}%`, background: accent }} />
      </div>
      <div className="mt-2 flex justify-between text-[18px] text-ink-faint">
        <span>{xp} XP</span>
        <span>{next === null ? 'Top level' : `Next level at ${next}`}</span>
      </div>
    </div>
  );
}

export function LogoMark() {
  return (
    <svg width="72" height="72" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#16203a" stroke="rgba(255,255,255,0.15)" />
      <path d="M8 22l8-13 8 13z" fill="#2BB3A8" />
      <path d="M12 22l4-6.5 4 6.5z" fill="#ffd27a" />
    </svg>
  );
}
